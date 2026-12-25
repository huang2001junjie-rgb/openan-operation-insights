import { Inject, Injectable, Logger } from '@nestjs/common';
import {
  Contributor,
  GithubContributionEvent,
  IdentityClaim,
  Person,
} from '../../contract/entities';
import { JsonRepository } from '../../repositories/json-repository';
import {
  CONTRIBUTORS_REPOSITORY,
  GITHUB_EVENTS_REPOSITORY,
  IDENTITY_CLAIMS_REPOSITORY,
  PERSONS_REPOSITORY,
} from '../../repositories/repository.tokens';
import { deriveGithubFromEvents, filterEventsByRange } from '../../common/github-event-derivation';
import { toTimeRangeFilter } from '../../common/time-range';
import {
  DailyContributionBucket,
  DailyContributionPort,
  DailyContributionQuery,
  DailyContributionsData,
} from '../ports/daily-contribution.port';

/**
 * 日粒度贡献 Provider：由 `github-events.json` **读时派生**、不落盘。
 *
 * 与组织级 / 仓库级同源同口径（作者缺失的事件整体跳过、bot 的量计入），
 * 故「所有日期求和 ≡ 同区间组织级合计」；不同之处只有**按日分桶**这一步。
 *
 * `orgIds` 生效时才跑一次 `deriveGithubFromEvents`——只为拿 login → 生效归属的映射，
 * 不复用它的聚合结果（按日分桶必须自己遍历事件，否则拿不到事件级时间戳）。
 */
@Injectable()
export class JsonDailyContributionProvider implements DailyContributionPort {
  private readonly logger = new Logger(JsonDailyContributionProvider.name);

  constructor(
    @Inject(GITHUB_EVENTS_REPOSITORY)
    private readonly eventsRepository: JsonRepository<GithubContributionEvent[]>,
    @Inject(CONTRIBUTORS_REPOSITORY)
    private readonly accountsRepository: JsonRepository<Contributor[]>,
    @Inject(IDENTITY_CLAIMS_REPOSITORY)
    private readonly claimsRepository: JsonRepository<IdentityClaim[]>,
    @Inject(PERSONS_REPOSITORY)
    private readonly personsRepository: JsonRepository<Person[]>,
  ) {}

  async getDailyContributions(query: DailyContributionQuery): Promise<DailyContributionsData> {
    const [eventsEnvelope, accountsEnvelope, claimsEnvelope, personsEnvelope] = await Promise.all([
      this.eventsRepository.read(),
      this.accountsRepository.read(),
      this.claimsRepository.read(),
      this.personsRepository.read(),
    ]);

    const rangeEvents = filterEventsByRange(
      eventsEnvelope.data,
      toTimeRangeFilter(query.from, query.to),
    );

    const orgWhitelist = query.orgIds?.length ? new Set(query.orgIds) : null;
    const repoWhitelist = query.repoIds?.length ? new Set(query.repoIds) : null;

    /** login（小写）→ 生效归属；仅在按组织收窄时才需要派生 */
    let orgByLogin: Map<string, string> | null = null;
    if (orgWhitelist) {
      const derivation = deriveGithubFromEvents({
        events: rangeEvents,
        accounts: accountsEnvelope.data,
        claims: claimsEnvelope.data,
        persons: personsEnvelope.data,
        repoFilter: null,
      });
      for (const warning of derivation.warnings) this.logger.warn(warning);
      orgByLogin = new Map(
        [...derivation.viewByLogin.entries()].map(([login, view]) => [login, view.effectiveOrgId]),
      );
    }

    const offsetMs = (query.tzOffsetMinutes ?? 0) * 60_000;
    const buckets = new Map<string, DailyContributionBucket>();
    const totals = { pullRequests: 0, commits: 0, issues: 0, linesChanged: 0 };

    for (const event of rangeEvents) {
      // 人物口径：作者缺失（已注销账号等）的事件整体跳过，与组织级聚合一致
      const rawLogin = event.author?.login.trim();
      if (!event.author || !rawLogin) continue;
      const login = rawLogin.toLowerCase();

      if (repoWhitelist && !repoWhitelist.has(event.repository)) continue;
      if (orgWhitelist && !orgWhitelist.has(orgByLogin?.get(login) ?? '__unattributed__')) continue;

      const ms = Date.parse(event.timestamp);
      // 事件时间戳按契约必填；NaN 兜底只防脏数据把分桶写成 "NaN"
      if (Number.isNaN(ms)) continue;
      const date = new Date(ms + offsetMs).toISOString().slice(0, 10);

      const bucket = buckets.get(date) ?? {
        date,
        pullRequests: 0,
        commits: 0,
        issues: 0,
        linesChanged: 0,
      };
      if (event.kind === 'pullRequest') {
        bucket.pullRequests += 1;
        bucket.commits += event.commitCount;
        bucket.linesChanged += event.linesChanged;
      } else {
        bucket.issues += 1;
      }
      buckets.set(date, bucket);

      totals.pullRequests += event.kind === 'pullRequest' ? 1 : 0;
      totals.commits += event.kind === 'pullRequest' ? event.commitCount : 0;
      totals.linesChanged += event.kind === 'pullRequest' ? event.linesChanged : 0;
      totals.issues += event.kind === 'pullRequest' ? 0 : 1;
    }

    const days = [...buckets.values()].sort((a, b) => a.date.localeCompare(b.date));

    return { days, totals, updatedAt: eventsEnvelope.updatedAt };
  }
}
