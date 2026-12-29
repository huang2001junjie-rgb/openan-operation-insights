import { Inject, Injectable, Logger } from '@nestjs/common';
import {
  CodeLinesAuthor,
  CodeLinesData,
  CodeLinesFileData,
  CodeLinesOrgLines,
  CodeLinesRepoView,
  CodeLinesTotals,
  Contributor,
  IdentityClaim,
  Organization,
  Person,
} from '../../contract/entities';
import { buildGithubClaimIndex, ORG_UNATTRIBUTED } from '../../common/effective-org';
import { JsonRepository } from '../../repositories/json-repository';
import {
  CODE_LINES_REPOSITORY,
  CONTRIBUTORS_REPOSITORY,
  IDENTITY_CLAIMS_REPOSITORY,
  ORGANIZATIONS_REPOSITORY,
  PERSONS_REPOSITORY,
} from '../../repositories/repository.tokens';
import { CodeLinesPort } from '../ports/code-lines.port';

/**
 * 代码行数静态快照（docs/13-code-lines-metric.md）。
 *
 * 落盘只存「每仓库的计数 + 快照 + blame 作者行数」，本 Provider 负责派生：
 * - 合计 `totals`（非测试 / 测试 / 总行数）；
 * - 每仓库占比 `share = totalLines / totals.totalLines`（0~1）；
 * - **组织归属 `byOrg`**：blame 作者 → GitHub 账号 → 认领边 → 自然人 → `Person.orgId`，
 *   回落顺序与 ADR-0017 的生效归属一致（认领优先 → 账号采集口径 `orgId` → 邮箱域名 → `unattributed`）。
 *   恒等式 `Σ byOrg.lines === totals.totalLines` 由「作者行数合计 ≡ 仓库总行数」（落盘校验器）
 *   与「每个作者必落到唯一组织」共同保证。
 */
@Injectable()
export class JsonCodeLinesProvider implements CodeLinesPort {
  private readonly logger = new Logger(JsonCodeLinesProvider.name);

  constructor(
    @Inject(CODE_LINES_REPOSITORY)
    private readonly repository: JsonRepository<CodeLinesFileData>,
    @Inject(CONTRIBUTORS_REPOSITORY)
    private readonly contributors: JsonRepository<Contributor[]>,
    @Inject(IDENTITY_CLAIMS_REPOSITORY)
    private readonly claims: JsonRepository<IdentityClaim[]>,
    @Inject(PERSONS_REPOSITORY)
    private readonly persons: JsonRepository<Person[]>,
    @Inject(ORGANIZATIONS_REPOSITORY)
    private readonly organizations: JsonRepository<Organization[]>,
  ) {}

  async getCodeLines(): Promise<CodeLinesData> {
    const [envelope, accounts, claims, persons, organizations] = await Promise.all([
      this.repository.read(),
      this.contributors.read(),
      this.claims.read(),
      this.persons.read(),
      this.organizations.read(),
    ]);
    const { snapshotAt, repos } = envelope.data;

    const totals: CodeLinesTotals = {
      nonTestLines: 0,
      testLines: 0,
      totalLines: 0,
    };
    for (const repo of repos) {
      totals.nonTestLines += repo.nonTestLines;
      totals.testLines += repo.testLines;
      totals.totalLines += repo.totalLines;
    }

    const divisor = totals.totalLines;
    const views: CodeLinesRepoView[] = repos
      .map((repo) => ({
        ...repo,
        share: divisor > 0 ? repo.totalLines / divisor : 0,
      }))
      .sort((a, b) => b.totalLines - a.totalLines || a.repoId.localeCompare(b.repoId));

    const byOrg = this.deriveByOrg(repos, accounts.data, claims.data, persons.data, organizations.data);

    return {
      snapshotAt,
      repos: views,
      totals,
      byOrg,
      updatedAt: envelope.updatedAt,
    };
  }

  /** blame 作者 → 组织（ADR-0017 生效归属同构：认领优先 → 采集口径 → 邮箱域名 → unattributed） */
  private deriveByOrg(
    repos: CodeLinesFileData['repos'],
    accounts: Contributor[],
    claims: IdentityClaim[],
    persons: Person[],
    organizations: Organization[],
  ): CodeLinesOrgLines[] {
    const { index: claimIndex, warnings } = buildGithubClaimIndex(claims, persons);
    for (const warning of warnings) this.logger.warn(warning);

    const accountByGithubId = new Map<string, Contributor>();
    const accountByLogin = new Map<string, Contributor>();
    for (const account of accounts) {
      accountByGithubId.set(String(account.githubId).trim(), account);
      accountByLogin.set(account.contributorId.trim().toLowerCase(), account);
    }

    const orgByDomain = new Map<string, string>();
    for (const org of organizations) {
      for (const rawDomain of org.emailDomains ?? []) {
        const domain = rawDomain.trim().toLowerCase();
        if (!domain) continue;
        const existing = orgByDomain.get(domain);
        if (existing && existing !== org.orgId) {
          this.logger.warn(`邮箱域名 ${domain} 同时命中组织 ${existing} / ${org.orgId}，取 ${existing}`);
          continue;
        }
        orgByDomain.set(domain, org.orgId);
      }
    }

    const resolveOrg = (author: CodeLinesAuthor): string => {
      const account =
        (author.githubId !== null ? accountByGithubId.get(String(author.githubId)) : undefined) ??
        (author.login ? accountByLogin.get(author.login.trim().toLowerCase()) : undefined);

      const claimKey = account ? String(account.githubId).trim() : author.githubId !== null ? String(author.githubId) : '';
      if (claimKey) {
        const claimedOrg = claimIndex.orgByKey.get(claimKey);
        if (claimedOrg) return claimedOrg;
      }
      if (account?.orgId) return account.orgId;
      if (author.emailDomain) {
        const byDomain = orgByDomain.get(author.emailDomain.trim().toLowerCase());
        if (byDomain) return byDomain;
      }
      return ORG_UNATTRIBUTED;
    };

    const sums = new Map<string, number>();
    const unattributedDomains = new Map<string, number>();
    for (const repo of repos) {
      for (const author of repo.authors) {
        const orgId = resolveOrg(author);
        sums.set(orgId, (sums.get(orgId) ?? 0) + author.lines);
        if (orgId === ORG_UNATTRIBUTED && author.emailDomain) {
          const domain = author.emailDomain.trim().toLowerCase();
          unattributedDomains.set(domain, (unattributedDomains.get(domain) ?? 0) + author.lines);
        }
      }
    }

    const total = [...sums.values()].reduce((acc, lines) => acc + lines, 0);
    const unattributed = sums.get(ORG_UNATTRIBUTED) ?? 0;
    if (total > 0 && unattributed / total > 0.05) {
      const topDomains = [...unattributedDomains.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 5)
        .map(([domain, lines]) => `${domain}(${lines})`)
        .join('、');
      this.logger.warn(
        `代码行数未归属占比 ${((unattributed / total) * 100).toFixed(1)}%（${unattributed}/${total}）` +
          (topDomains ? `；主要邮箱域名：${topDomains}——补 organizations.emailDomains 或认领边即可归属` : ''),
      );
    }

    return [...sums.entries()]
      .map(([orgId, lines]) => ({ orgId, lines }))
      .sort((a, b) => b.lines - a.lines || a.orgId.localeCompare(b.orgId));
  }
}