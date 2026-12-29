export interface ActivityParams {
  orgIds?: string[];
  /** 仓库组合筛选（owner/repo 全名）；缺省/空 ≡ 全选（不过滤） */
  repoIds?: string[];
  from?: string;
  to?: string;
}

export interface IdentityPersonFilters {
  keyword?: string;
  orgId?: string;
}

export const queryKeys = {
  home: ['home', 'summary'] as const,
  organizations: (scope?: string, type?: string, keyword?: string) =>
    ['organizations', { scope: scope ?? 'all', type: type ?? 'all', keyword: keyword ?? '' }] as const,
  contributions: (params: ActivityParams) =>
    ['contributions', { orgIds: params.orgIds ?? [], repoIds: params.repoIds ?? [], from: params.from ?? '', to: params.to ?? '' }] as const,
  contributionSummary: (params: ActivityParams) =>
    ['contributions', 'summary', { orgIds: params.orgIds ?? [], repoIds: params.repoIds ?? [], from: params.from ?? '', to: params.to ?? '' }] as const,
  /** 日粒度序列（首页「今日脉冲」）：日界偏移进 key，否则换日界会命中旧缓存 */
  dailyContributions: (params: { from?: string; to?: string; tzOffsetMinutes?: number }) =>
    ['contributions', 'daily', { from: params.from ?? '', to: params.to ?? '', tz: params.tzOffsetMinutes ?? 0 }] as const,
  wiki: (params: ActivityParams) =>
    ['wiki', { orgIds: params.orgIds ?? [], from: params.from ?? '', to: params.to ?? '' }] as const,
  confluenceAccounts: (params: ActivityParams) =>
    ['confluence-accounts', { orgIds: params.orgIds ?? [], from: params.from ?? '', to: params.to ?? '' }] as const,
  contributorContributions: (params: ActivityParams) =>
    [
      'contributors',
      'contributions',
      { orgIds: params.orgIds ?? [], repoIds: params.repoIds ?? [], from: params.from ?? '', to: params.to ?? '' },
    ] as const,
  /**
   * 仓库维度贡献明细：行指标不随 `repoIds` 变化（选仓库只是挑行，前端客户端过滤），
   * 但**随区间与组织筛选变化**（ADR-0018 决策 6）：否则同页出现「组织表按筛选 / 仓库表全量」
   * 两套口径，选中单个组织时仓库表「合计」仍是全部组织的量，恒等式「仓库级求和 ≡ 组织级」被破坏，
   * 故 `orgIds` / `from` / `to` 都必须进 key。
   */
  repoContributions: (params: Pick<ActivityParams, 'orgIds' | 'from' | 'to'> = {}) =>
    ['repo-contributions', { orgIds: params.orgIds ?? [], from: params.from ?? '', to: params.to ?? '' }] as const,
  /** 版本发布页（ADR-0019）：无参数，汇总口径由服务端派生 */
  repoReleases: ['repo-releases'] as const,
  /** 代码行数静态快照（docs/13）：无参数，占比/合计由服务端派生 */
  codeLines: ['code-lines'] as const,
  summits: (year?: number, includeDetail?: boolean, page?: number, pageSize?: number) =>
    ['summits', { year: year ?? null, includeDetail: includeDetail ?? false, page: page ?? 1, pageSize: pageSize ?? 20 }] as const,
  summitDetail: (id: string) => ['summits', 'detail', id] as const,
  meetings: ['meetings'] as const,

  // 身份匹配控制台：所有写操作统一失效 identity 前缀，保证双模式即时联动
  identityPersons: (filters: IdentityPersonFilters = {}) =>
    ['identity', 'persons', { keyword: filters.keyword ?? '', orgId: filters.orgId ?? '' }] as const,
  identityClaims: ['identity', 'claims'] as const,
  identityCandidates: ['identity', 'candidates'] as const,
  identityRoster: ['identity', 'org-roster'] as const,

  // 个人模式（ADR-0020）：候选池 / 画像 / 两类明细，全部由后端读时派生
  personCandidates: ['person', 'candidates'] as const,
  /** 自然人排行榜（ADR-0025）：GitHub 指标随区间变化，from/to 必须进 key；Confluence 恒全历史 */
  personRank: (params: PersonRankParams = {}) =>
    ['person', 'rank', { from: params.from ?? '', to: params.to ?? '' }] as const,
  personContributions: (params: PersonContributionsParams) =>
    ['person', 'contributions', { personId: params.personId, from: params.from ?? '', to: params.to ?? '' }] as const,
  personGithubEvents: (params: PersonGithubEventsParams) =>
    [
      'person',
      'github-events',
      { personId: params.personId ?? '', account: params.account ?? '', from: params.from ?? '', to: params.to ?? '', limit: params.limit ?? null },
    ] as const,
  personConfluenceRequirements: (params: PersonConfluenceRequirementsParams) =>
    ['person', 'confluence-requirements', { personId: params.personId ?? '', account: params.account ?? '' }] as const,
};

export interface PersonContributionsParams {
  personId: string;
  from?: string;
  to?: string;
}

/** 自然人排行榜参数（ADR-0025）：区间作用于 GitHub 四项，Confluence 三项恒全历史 */
export interface PersonRankParams {
  from?: string;
  to?: string;
}

export interface PersonGithubEventsParams {
  /** personId 与 account 二选一（契约 40001） */
  personId?: string;
  account?: string;
  from?: string;
  to?: string;
  limit?: number;
}

export interface PersonConfluenceRequirementsParams {
  personId?: string;
  account?: string;
}

/** 身份匹配相关查询的统一前缀，用于写操作后失效（保证两模式共享归属即时同步） */
export const IDENTITY_ROOT_KEY = ['identity'] as const;

/** 个人模式查询统一前缀：身份认领/人物档案写操作后同样需失效（画像归属、候选池都读认领边） */
export const PERSON_ROOT_KEY = ['person'] as const;
