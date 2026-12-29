import { Global, Logger, Module, OnApplicationBootstrap, Inject } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { join } from 'node:path';
import {
  CodeLinesFileData,
  ConfluenceAccount,
  ConfluenceRequirementEvent,
  Contributor,
  GithubContributionEvent,
  GithubReleasesFileData,
  HomeFileData,
  IdentityClaim,
  MeetingAttendanceMatrix,
  Person,
  SummitDetail,
  Organization,
  OrganizationContribution,
  OrganizationWiki,
} from '../contract/entities';
import { JsonRepository } from './json-repository';
import {
  CONFLUENCE_ACCOUNTS_REPOSITORY,
  CONFLUENCE_REQUIREMENTS_REPOSITORY,
  CONTRIBUTIONS_REPOSITORY,
  CONTRIBUTORS_REPOSITORY,
  GITHUB_EVENTS_REPOSITORY,
  GITHUB_RELEASES_REPOSITORY,
  CODE_LINES_REPOSITORY,
  HOME_REPOSITORY,
  IDENTITY_CLAIMS_REPOSITORY,
  WIKI_REPOSITORY,
  MEETINGS_REPOSITORY,
  PERSONS_REPOSITORY,
  SUMMITS_REPOSITORY,
  ORGANIZATIONS_REPOSITORY,
} from './repository.tokens';
import {
  isConfluenceAccountArray,
  isConfluenceRequirementEventArray,
  isContributionArray,
  isContributorArray,
  isCodeLinesFileData,
  isGithubContributionEventArray,
  isGithubReleasesFileData,
  isHomeFileData,
  isIdentityClaimArray,
  isWikiArray,
  isMeetingAttendanceMatrix,
  isPersonArray,
  isSummitDetailArray,
  isOrganizationArray,
} from './validators';

type RepositoryFactory<T> = (
  config: ConfigService,
) => JsonRepository<T>;

function makeRepository<T>(
  fileName: string,
  isValidData: (value: unknown) => value is T,
  /**
   * 数据结构版本：字段增删/改名即为不兼容变更，必须提升。
   * 与 envelope 里的 schemaVersion 不一致会直接读失败（fail-fast，不静默错读）。
   */
  schemaVersion = 1,
): RepositoryFactory<T> {
  return (config: ConfigService) =>
    new JsonRepository<T>(join(config.getOrThrow<string>('dataDir'), fileName), {
      fileName,
      schemaVersion,
      isValidData,
    });
}

const repositoryProviders = [
  {
    provide: HOME_REPOSITORY,
    // schemaVersion 2（ADR-0017）：移除 externalDeveloperCount，独立开发者人数改为读时派生
    useFactory: makeRepository<HomeFileData>('home.json', isHomeFileData, 2),
    inject: [ConfigService],
  },
  {
    provide: ORGANIZATIONS_REPOSITORY,
    useFactory: makeRepository<Organization[]>('organizations.json', isOrganizationArray),
    inject: [ConfigService],
  },
  {
    provide: CONTRIBUTIONS_REPOSITORY,
    useFactory: makeRepository<OrganizationContribution[]>(
      'github-organizations.json',
      isContributionArray,
    ),
    inject: [ConfigService],
  },
  {
    provide: WIKI_REPOSITORY,
    // v2：ConfluenceMetrics 的 bestPractices 更名为 topicShares（口径重定，见 ADR-0009）
    // v3：新增 edits（页面版本作者计数，见 ADR-0011）
    useFactory: makeRepository<OrganizationWiki[]>(
      'confluence-organizations.json',
      isWikiArray,
      3,
    ),
    inject: [ConfigService],
  },
  {
    provide: CONFLUENCE_ACCOUNTS_REPOSITORY,
    // v3：新增 orgSource（采集口径归属来源，ADR-0010）
    // v4：confluence 新增 edits（页面版本作者计数，见 ADR-0011）
    useFactory: makeRepository<ConfluenceAccount[]>(
      'confluence-accounts.json',
      isConfluenceAccountArray,
      4,
    ),
    inject: [ConfigService],
  },
  {
    provide: CONFLUENCE_REQUIREMENTS_REPOSITORY,
    // 需求级 Confluence 事实（ADR-0021）：个人模式需求明细下钻的原子事实。
    // 与 github-events 同为「首次采集前可能缺失」的文件（本期新建，重跑 collect:wiki 后落盘），
    // 自检按「待采集」降级 WARN；读侧接口在缺失时返回空清单 + updatedAt=null（待采集空态），不报错。
    // v1：{ accountId, requirementTitle, pageId, pageTitle, release, rowIndex }，幂等键 = pageId+rowIndex+accountId
    useFactory: makeRepository<ConfluenceRequirementEvent[]>(
      'confluence-requirements.json',
      isConfluenceRequirementEventArray,
    ),
    inject: [ConfigService],
  },
  {
    provide: CONTRIBUTORS_REPOSITORY,
    // v3：纯自动采集产物（ADR-0023）——删除人工字段 joinedAt / description，档案字段改采集覆盖；
    // v2 新增 github.repoIds（ADR-0017 决策 15）；存量 v2 数据用 scripts/bump-github-accounts-schema.mjs 迁移
    useFactory: makeRepository<Contributor[]>('github-accounts.json', isContributorArray, 3),
    inject: [ConfigService],
  },
  {
    provide: GITHUB_EVENTS_REPOSITORY,
    // GitHub 侧唯一原子事实（事件级明细）：组织/账号/仓库级数字全部读时派生；
    // github-accounts.json 自此降级为账号档案（姓名/头像/githubId/采集口径 orgId），
    // github-organizations.json 维持基线快照（漂移告警/审计）
    // v2：timestamp 由 `string | null` 收紧为**必填**（ADR-0018 决策 4）——它是区间口径唯一的
    // 切片依据，缺时间的事件在采集期即被拒绝不落盘；存量数据零 null，曾由一次性脚本
    // 抬升信封版本（无需重跑采集），该脚本已于 2026-12-21 执行完毕并从仓库移除
    useFactory: makeRepository<GithubContributionEvent[]>(
      'github-events.json',
      isGithubContributionEventArray,
      2,
    ),
    inject: [ConfigService],
  },
  {
    provide: GITHUB_RELEASES_REPOSITORY,
    // GitHub Release 原子事实（ADR-0019）：版本发布页全部数字的读时派生来源；
    // 与 github-events.json 同为首次采集前可能缺失的文件，自检按「待采集」降级 WARN
    useFactory: makeRepository<GithubReleasesFileData>(
      'github-releases.json',
      isGithubReleasesFileData,
    ),
    inject: [ConfigService],
  },
  {
    provide: CODE_LINES_REPOSITORY,
    // 代码行数静态快照（docs/13）：由 collect:code-lines 落盘；
    // v2：新增每仓库 `authors[]`（git blame 归属），旧 v1 文件结构不兼容
    useFactory: makeRepository<CodeLinesFileData>(
      'code-lines.json',
      isCodeLinesFileData,
      2,
    ),
    inject: [ConfigService],
  },
  {
    provide: SUMMITS_REPOSITORY,
    useFactory: makeRepository<SummitDetail[]>('summits.json', isSummitDetailArray),
    inject: [ConfigService],
  },
  {
    provide: MEETINGS_REPOSITORY,
    useFactory: makeRepository<MeetingAttendanceMatrix>(
      'meetings.json',
      isMeetingAttendanceMatrix,
    ),
    inject: [ConfigService],
  },
  {
    provide: PERSONS_REPOSITORY,
    useFactory: makeRepository<Person[]>('persons.json', isPersonArray),
    inject: [ConfigService],
  },
  {
    provide: IDENTITY_CLAIMS_REPOSITORY,
    useFactory: makeRepository<IdentityClaim[]>(
      'identity-claims.json',
      isIdentityClaimArray,
    ),
    inject: [ConfigService],
  },
];

/**
 * 启动期数据自检：校验十个业务 JSON 文件的结构合法性。
 * 校验失败不阻断启动（降级只读），由具体接口返回 50001。
 */
export class DataBootstrapService implements OnApplicationBootstrap {
  private readonly logger = new Logger(DataBootstrapService.name);

  constructor(
    @Inject(HOME_REPOSITORY) private readonly home: JsonRepository<HomeFileData>,
    @Inject(ORGANIZATIONS_REPOSITORY) private readonly organizations: JsonRepository<Organization[]>,
    @Inject(CONTRIBUTIONS_REPOSITORY)
    private readonly contributions: JsonRepository<OrganizationContribution[]>,
    @Inject(WIKI_REPOSITORY) private readonly wiki: JsonRepository<OrganizationWiki[]>,
    @Inject(CONFLUENCE_ACCOUNTS_REPOSITORY)
    private readonly confluenceAccounts: JsonRepository<ConfluenceAccount[]>,
    @Inject(CONFLUENCE_REQUIREMENTS_REPOSITORY)
    private readonly confluenceRequirements: JsonRepository<ConfluenceRequirementEvent[]>,
    @Inject(CONTRIBUTORS_REPOSITORY) private readonly contributors: JsonRepository<Contributor[]>,
    @Inject(GITHUB_EVENTS_REPOSITORY)
    private readonly githubEvents: JsonRepository<GithubContributionEvent[]>,
    @Inject(GITHUB_RELEASES_REPOSITORY)
    private readonly githubReleases: JsonRepository<GithubReleasesFileData>,
    @Inject(CODE_LINES_REPOSITORY)
    private readonly codeLines: JsonRepository<CodeLinesFileData>,
    @Inject(SUMMITS_REPOSITORY) private readonly summits: JsonRepository<SummitDetail[]>,
    @Inject(MEETINGS_REPOSITORY)
    private readonly meetings: JsonRepository<MeetingAttendanceMatrix>,
    @Inject(PERSONS_REPOSITORY) private readonly persons: JsonRepository<Person[]>,
    @Inject(IDENTITY_CLAIMS_REPOSITORY)
    private readonly identityClaims: JsonRepository<IdentityClaim[]>,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    const repositories = [
      this.home,
      this.organizations,
      this.contributions,
      this.wiki,
      this.confluenceAccounts,
      // confluence-requirements.json 首次上线前可能缺失（需重跑一次 collect:wiki）：
      // 自检只 WARN 不阻断启动，个人模式需求明细接口在缺失时返回空清单（待采集空态）
      this.confluenceRequirements,
      this.contributors,
      // github-events.json / github-releases.json 首次上线前可能缺失（需跑一次 collect:github:full）：
      // 自检只 WARN 不阻断启动，GitHub 侧接口在缺失时返回 50001（宁可暴露，不静默为 0）
      this.githubEvents,
      this.githubReleases,
      this.codeLines,
      this.summits,
      this.meetings,
      this.persons,
      this.identityClaims,
    ] as const;

    // github-events.json / github-releases.json 在跑过首次 collect:github:full 之前**必然**缺失，
    // confluence-requirements.json 在重跑 collect:wiki（需求级事实层上线后）之前可能缺失，
    // 均属预期状态而非故障：降为 WARN 并给出下一步动作，避免每次启动 / 每次采集都打一条刺眼的 ERROR
    const pendingCollect = new Map<string, string>([
      [
        this.githubEvents.label,
        'GitHub 侧接口将返回 50001：请先运行 npm run collect:github:full -w @openan/api 采集一次',
      ],
      [
        this.githubReleases.label,
        'GitHub 侧接口将返回 50001：请先运行 npm run collect:github:full -w @openan/api 采集一次',
      ],
      [
        this.codeLines.label,
        '代码行数接口将返回 50001：请先运行 npm run collect:code-lines -w @openan/api 采集一次',
      ],
      [
        this.confluenceRequirements.label,
        '个人模式需求明细接口将返回空清单（待采集空态）：请重跑 npm run collect:wiki -w @openan/api 采集一次',
      ],
    ]);

    const results = await Promise.all(
      repositories.map(async (repo) => {
        try {
          await repo.read();
          return { label: repo.label, ok: true };
        } catch (error) {
          const message = (error as Error).message;
          const pendingHint = pendingCollect.get(repo.label);
          if (pendingHint && message.includes('数据文件缺失')) {
            this.logger.warn(`${repo.label} 尚未生成（${pendingHint}）`);
          } else {
            this.logger.error(`启动自检失败：${repo.label} → ${message}`);
          }
          return { label: repo.label, ok: false };
        }
      }),
    );

    const failed = results.filter((item) => !item.ok).map((item) => item.label);
    if (failed.length > 0) {
      this.logger.warn(`数据自检未通过（降级只读）：${failed.join(', ')}`);
    } else {
      this.logger.log(`数据自检通过：${results.map((item) => item.label).join(', ')}`);
    }
  }
}

@Global()
@Module({
  providers: [...repositoryProviders, DataBootstrapService],
  exports: [
    HOME_REPOSITORY,
    ORGANIZATIONS_REPOSITORY,
    CONTRIBUTIONS_REPOSITORY,
    WIKI_REPOSITORY,
    CONFLUENCE_ACCOUNTS_REPOSITORY,
    CONFLUENCE_REQUIREMENTS_REPOSITORY,
    CONTRIBUTORS_REPOSITORY,
    GITHUB_EVENTS_REPOSITORY,
    GITHUB_RELEASES_REPOSITORY,
    CODE_LINES_REPOSITORY,
    SUMMITS_REPOSITORY,
    MEETINGS_REPOSITORY,
    PERSONS_REPOSITORY,
    IDENTITY_CLAIMS_REPOSITORY,
  ],
})
export class RepositoriesModule {}
