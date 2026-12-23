import type { Organization, OrganizationContribution, OrganizationWiki } from '@/types/contract';

/** 明细表行：组织档案为底表，GitHub 与 Confluence 两个数据源按 orgId 连接后的结果 */
export interface ActivityRow {
  orgId: string;
  orgName: string;
  logoUrl: string;
  homepageUrl: string;
  pullRequests: number;
  commits: number;
  issues: number;
  linesChanged: number;
  repos: number;
  requirements: number;
  topicShares: number;
  /** 编辑量：Confluence 页面版本作者条数（含创建版本，见 ADR-0011） */
  edits: number;
  updatedAt: string;
}

/**
 * 以组织档案为底表合并贡献数据（ADR-0002）：
 * - 档案中每个组织各占一行，无贡献记录时指标按 0、更新时间为空（表格显示「—」）
 * - 展示字段（名称 / Logo / 官网）以档案为准，贡献记录仅提供指标数值
 * - 档案为空（未加载或加载失败）时退回两源合并的旧行为
 * - 贡献记录中 orgId 不在档案内的行照旧保留，避免数据漂移被静默吞掉
 */
export function mergeActivityRows(
  contributions: OrganizationContribution[],
  wiki: OrganizationWiki[],
  organizations: Organization[] = [],
): ActivityRow[] {
  const rows = new Map<string, ActivityRow>();

  for (const org of organizations) {
    rows.set(org.orgId, {
      orgId: org.orgId,
      orgName: org.name,
      logoUrl: org.logoUrl,
      homepageUrl: org.homepageUrl,
      pullRequests: 0,
      commits: 0,
      issues: 0,
      linesChanged: 0,
      repos: 0,
      requirements: 0,
      topicShares: 0,
      edits: 0,
      updatedAt: '',
    });
  }

  for (const item of contributions) {
    const existing = rows.get(item.orgId);
    if (existing) {
      existing.pullRequests = item.github.pullRequests;
      existing.commits = item.github.commits ?? 0;
      existing.issues = item.github.issues;
      existing.linesChanged = item.github.linesChanged;
      existing.repos = item.github.repos;
      existing.updatedAt = item.updatedAt;
    } else {
      rows.set(item.orgId, {
        orgId: item.orgId,
        orgName: item.orgName,
        logoUrl: item.logoUrl,
        homepageUrl: item.homepageUrl,
        pullRequests: item.github.pullRequests,
        commits: item.github.commits ?? 0,
        issues: item.github.issues,
        linesChanged: item.github.linesChanged,
        repos: item.github.repos,
        requirements: 0,
        topicShares: 0,
        edits: 0,
        updatedAt: item.updatedAt,
      });
    }
  }

  for (const item of wiki) {
    const existing = rows.get(item.orgId);
    if (existing) {
      existing.requirements = item.confluence.requirements;
      existing.topicShares = item.confluence.topicShares;
      existing.edits = item.confluence.edits;
      if (!existing.updatedAt || Date.parse(item.updatedAt) > Date.parse(existing.updatedAt)) {
        existing.updatedAt = item.updatedAt;
      }
    } else {
      // 仅有 Confluence 成果、暂无代码贡献的组织也要出现在表中
      rows.set(item.orgId, {
        orgId: item.orgId,
        orgName: item.orgName,
        logoUrl: item.logoUrl,
        homepageUrl: '',
        pullRequests: 0,
        commits: 0,
        issues: 0,
        linesChanged: 0,
        repos: 0,
        requirements: item.confluence.requirements,
        topicShares: item.confluence.topicShares,
        edits: item.confluence.edits,
        updatedAt: item.updatedAt,
      });
    }
  }

  return [...rows.values()];
}

export type SortKey =
  | 'orgName'
  | 'pullRequests'
  | 'commits'
  | 'issues'
  | 'linesChanged'
  | 'requirements'
  | 'topicShares'
  | 'edits';

/**
 * GitHub 明细表的**并列次序**（点击表头换主键后，其余项按此顺序继续比）：
 * 提交数 → 合并 PR → Issue → 代码行数。默认主键即 `commits`，与页头摘要、贡献分布环形图、
 * 仓库表 / 个人榜的默认排序同口径。
 */
const GITHUB_TIE_BREAK: Array<Exclude<SortKey, 'orgName'>> = [
  'commits',
  'pullRequests',
  'issues',
  'linesChanged',
];

export function sortRows(rows: ActivityRow[], key: SortKey, direction: 'asc' | 'desc'): ActivityRow[] {
  const factor = direction === 'asc' ? 1 : -1;
  const chain = [key, ...GITHUB_TIE_BREAK.filter((item) => item !== key)] as Array<
    Exclude<SortKey, 'orgName'>
  >;

  return [...rows].sort((a, b) => {
    if (key === 'orgName') {
      return a.orgName.localeCompare(b.orgName, 'zh-Hans-CN') * factor;
    }
    for (const metric of chain) {
      const diff = (a[metric] - b[metric]) * factor;
      if (diff !== 0) return diff;
    }
    return a.orgName.localeCompare(b.orgName, 'zh-Hans-CN');
  });
}

/** Confluence 明细表行：组织档案为底表，组织级成果（已按生效归属求和）按 orgId 连接 */
export interface ConfluenceRow {
  orgId: string;
  orgName: string;
  logoUrl: string;
  homepageUrl: string;
  requirements: number;
  topicShares: number;
  /** 编辑量：Confluence 页面版本作者条数（含创建版本，见 ADR-0011） */
  edits: number;
  updatedAt: string;
}

/**
 * Confluence 视图明细表（ADR-0010 / ADR-0002）：以传入的组织档案为**底表**（调用方按 `orgIds`
 * 收窄，缺省为全量档案），再按 `orgId` 覆盖 `wiki` 指标并补齐展示用官网外链。
 * ⚠️ 若调用方误传全量档案，筛选后表格仍会列出全部组织（其余为 0 值行）——底表收窄必须在调用方完成。
 * `wiki` 中不在底表内的 `orgId` 仍保留，避免数据漂移被静默吞掉；档案为空时退回 `wiki` 行。
 */
export function mergeConfluenceRows(
  wiki: OrganizationWiki[] = [],
  organizations: Organization[] = [],
): ConfluenceRow[] {
  const archive = new Map(organizations.map((org) => [org.orgId, org]));
  const rows = new Map<string, ConfluenceRow>();

  for (const org of organizations) {
    rows.set(org.orgId, {
      orgId: org.orgId,
      orgName: org.name,
      logoUrl: org.logoUrl,
      homepageUrl: org.homepageUrl,
      requirements: 0,
      topicShares: 0,
      edits: 0,
      updatedAt: '',
    });
  }

  for (const item of wiki) {
    const org = archive.get(item.orgId);
    rows.set(item.orgId, {
      orgId: item.orgId,
      orgName: org?.name || item.orgName || item.orgId,
      logoUrl: org?.logoUrl ?? item.logoUrl,
      homepageUrl: org?.homepageUrl ?? '',
      requirements: item.confluence.requirements,
      topicShares: item.confluence.topicShares,
      edits: item.confluence.edits,
      updatedAt: item.updatedAt,
    });
  }

  return [...rows.values()];
}

export type ConfluenceSortKey = 'orgName' | 'requirements' | 'topicShares' | 'edits';

/**
 * Confluence 明细表的**并列次序**：编辑量 → 议题分享 → 需求。默认主键即 `edits`
 * （编辑量覆盖面最广，最能代表实际投入；需求 / 议题分享口径更窄，只作次级排序）。
 */
const CONFLUENCE_TIE_BREAK: Array<Exclude<ConfluenceSortKey, 'orgName'>> = [
  'edits',
  'topicShares',
  'requirements',
];

export function sortConfluenceRows(
  rows: ConfluenceRow[],
  key: ConfluenceSortKey,
  direction: 'asc' | 'desc',
): ConfluenceRow[] {
  const factor = direction === 'asc' ? 1 : -1;
  const chain = [key, ...CONFLUENCE_TIE_BREAK.filter((item) => item !== key)] as Array<
    Exclude<ConfluenceSortKey, 'orgName'>
  >;

  return [...rows].sort((a, b) => {
    if (key === 'orgName') {
      return a.orgName.localeCompare(b.orgName, 'zh-Hans-CN') * factor;
    }
    for (const metric of chain) {
      const diff = (a[metric] - b[metric]) * factor;
      if (diff !== 0) return diff;
    }
    return a.orgName.localeCompare(b.orgName, 'zh-Hans-CN');
  });
}
