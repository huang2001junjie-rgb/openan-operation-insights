import type {
  OrganizationContribution,
  OrganizationWiki,
  PersonContributionsData,
} from '@/types/contract';
import type { AnnualOrgSource, AnnualPersonSource } from './letter';

/**
 * 来源级采集状态：来自 `GET /api/home/summary` 的 `githubUpdatedAt` / `confluenceUpdatedAt`。
 * `false` = 该来源的数据文件尚未生成（首次采集前），信里写「待采集」而**不是 0**——
 * 「没采到」与「采到了但是 0」是两件事，写成 0 会让收信人拿一个假数字去报绩效。
 */
export interface AnnualFreshness {
  githubCollected: boolean;
  confluenceCollected: boolean;
}

export interface AnnualOrgRaw {
  contributions: OrganizationContribution[];
  wiki: OrganizationWiki[];
  /** orgId → 年度参与仓库清单（按生效归属收窄的 `repo-contributions` 行） */
  reposByOrg: Map<string, string[]>;
}

export function toOrgSource(
  orgId: string,
  orgName: string,
  raw: AnnualOrgRaw,
  freshness: AnnualFreshness,
): AnnualOrgSource {
  const contribution = raw.contributions.find((row) => row.orgId === orgId);
  const wiki = raw.wiki.find((row) => row.orgId === orgId);
  const github = freshness.githubCollected && contribution ? contribution.github : null;
  return {
    kind: 'org',
    orgId,
    orgName,
    github,
    // 仓库清单只在 GitHub 侧可读时给出；未采集时不列（避免把空清单读成「没参与仓库」）
    repos: github ? (raw.reposByOrg.get(orgId) ?? []) : [],
    confluence: freshness.confluenceCollected && wiki ? wiki.confluence : null,
  };
}

export function toPersonSource(
  data: PersonContributionsData,
  freshness: AnnualFreshness,
): AnnualPersonSource {
  return {
    kind: 'person',
    personId: data.person.personId,
    displayName: data.person.displayName,
    orgName: data.orgName,
    github: freshness.githubCollected
      ? { metrics: data.github.metrics, repoIds: data.github.repoIds }
      : null,
    confluence: freshness.confluenceCollected ? data.confluence.metrics : null,
    accounts: data.accounts.map((account) => ({
      source: account.source,
      accountKey: account.accountKey,
    })),
  };
}
