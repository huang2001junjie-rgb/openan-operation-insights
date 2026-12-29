import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { PageHeading } from '@/components/layout/PageHeading';
import { Badge } from '@/components/ui/Badge';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Field';
import { IconArrowRight, IconFile } from '@/components/icons';
import { AnnualLetterDialog } from '@/features/activity/annual/AnnualLetterDialog';
import { PersonModePanel } from '@/features/activity/person/PersonModePanel';
import { selectionOf } from '@/features/activity/person/PersonEntityPicker';
import { ActivityFilters, type ActivityFilterState } from '@/features/activity/ActivityFilters';
import {
  ActivityViewSpine,
  ActivityViewSummary,
  type ActivityMode,
  type ActivitySource,
} from '@/features/activity/ActivityViewSpine';
import { ActivityTable } from '@/features/activity/ActivityTable';
import { RepoContributionTable } from '@/features/activity/RepoContributionTable';
import { ConfluenceAccountRankCard } from '@/features/activity/ConfluenceAccountRankCard';
import { ConfluenceCompositionCard } from '@/features/activity/ConfluenceCompositionCard';
import { ConfluenceDetailTable } from '@/features/activity/ConfluenceDetailTable';
import { ContributionCompositionCard } from '@/features/activity/ContributionCompositionCard';
import { ContributorRankCard } from '@/features/activity/ContributorRankCard';
import { MetricPicker } from '@/features/activity/MetricPicker';
import {
  CONFLUENCE_METRICS,
  GITHUB_METRICS,
  type ConfluenceMetricKey,
  type GithubMetricKey,
} from '@/features/activity/metrics';
import { mergeActivityRows, mergeConfluenceRows } from '@/features/activity/merge';
import {
  ORG_UNATTRIBUTED,
  UNATTRIBUTED_LABEL,
  toDisplayOrgNamedList,
  toDisplayOrganizations,
} from '@/features/activity/org-display';
import {
  useConfluenceAccounts,
  useContributions,
  useContributionSummary,
  useContributorContributions,
  useWiki,
  useOrganizationOptions,
  useRepoContributions,
} from '@/hooks/useActivity';
import { formatDateTime, formatNumber, rangeEndInstant, rangeStartInstant } from '@/lib/format';

/**
 * 默认**不带区间** ≡ 全量口径（All-time），ADR-0018 决策 2。
 *
 * 刻意不写死年份：区间真正生效后，`from: '2026-01-01'` 这类默认值就是一颗定时炸弹——
 * 跨年那天默认视图会变成全 0 的空榜单，而徽章（只在手改后出现）与 URL（不含 from/to）
 * 都无法解释原因。「看某段时间」因此是一次**显式动作**（预设按钮或手填），
 * 默认视图的数字与激活区间筛选之前完全一致。
 */
const DEFAULT_FILTERS: ActivityFilterState = {
  orgIds: [],
  repoIds: [],
  from: '',
  to: '',
};

const RANGE_HINT =
  'GitHub 侧按事件时间戳（PR=mergedAt、Issue=createdAt）过滤，半开区间 from ≤ 时间 < to、日界按北京时间切；不选区间即全量累计。Confluence 侧落盘的是账号级累计计数、无时间维度明细，恒为全历史——表内标「全历史」的列即此口径。';
const CONFLUENCE_RANGE_HINT =
  'Confluence 侧落盘的是账号级累计计数（需求数 / 专题分享数 / 页面编辑数），没有可切片的时间维度，故本视图恒为全历史累计、不提供区间筛选；补上 Confluence 事件级事实后再开放（见「已知问题」）。';

/** Confluence 视图未认领提示：链到身份控制台并预选 Confluence 候选分组（见 02 §4.2） */
function ConfluenceClaimNotice({ count }: { count: number }) {
  return (
    <Card className="reveal flex flex-wrap items-center justify-between gap-3 border-amber-400/20 bg-amber-500/[0.05]">
      <p className="text-xs leading-relaxed text-amber-700/85">
        有 <span className="numeric font-semibold text-amber-700">{count}</span> 个 Confluence
        账号尚未归属组织，默认归入「{UNATTRIBUTED_LABEL}」；认领后归属即时生效。
      </p>
      <Link
        to="/admin/identity?source=confluence"
        className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-amber-400/30 bg-amber-500/10 px-3 py-1.5 text-xs font-medium text-amber-700 transition hover:border-amber-300/50 hover:bg-amber-500/20"
      >
        去账号认领
        <IconArrowRight width={14} height={14} />
      </Link>
    </Card>
  );
}

export function ActivityPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  /** 贡献感谢信生成（ADR-0028）：只生成草稿，口径独立于本页筛选器 */
  const [isLetterOpen, setLetterOpen] = useState(false);

  /**
   * 深链选中组织 / 仓库（首页组织卡片「贡献明细」→ `/activity?org=<orgId>`、
   * 首页组件版图 → `/activity?repo=<repoId>`）：
   * URL 是筛选的**入口**，页面内改筛选时同步回写，单选时写参数、多选 / 清空时删掉，
   * 于是「分享链接 = 复现当前视图」，也不会出现 URL 说 A、筛选器说 B 的错位。
   */
  const orgParam = searchParams.get('org');
  const repoParam = searchParams.get('repo');
  const [filters, setFilters] = useState<ActivityFilterState>(() => ({
    ...DEFAULT_FILTERS,
    orgIds: orgParam ? [orgParam] : [],
    repoIds: repoParam ? [repoParam] : [],
  }));
  const [isFiltersDirty, setFiltersDirty] = useState(() => Boolean(orgParam || repoParam));

  /** 深链进入或 URL 里的 `org` 变化时应用到组织筛选（幂等：已选中则不动，不与用户操作打架） */
  useEffect(() => {
    if (!orgParam) return;
    setFilters((prev) => (prev.orgIds.includes(orgParam) ? prev : { ...prev, orgIds: [orgParam] }));
    setFiltersDirty(true);
  }, [orgParam]);

  /** 同上，作用于仓库筛选 */
  useEffect(() => {
    if (!repoParam) return;
    setFilters((prev) => (prev.repoIds.includes(repoParam) ? prev : { ...prev, repoIds: [repoParam] }));
    setFiltersDirty(true);
  }, [repoParam]);

  /** 单选筛选项回写 URL：单选写参数、多选 / 清空删掉（多选无法用一个参数表达，不做编码） */
  const syncSingleParam = (key: 'org' | 'repo', values: string[]) => {
    const current = searchParams.get(key);
    const next = values.length === 1 ? values[0] : null;
    if (next === current) return;
    const params = new URLSearchParams(searchParams);
    if (next) params.set(key, next);
    else params.delete(key);
    setSearchParams(params, { replace: true });
  };

  /**
   * 「组织贡献分布 + 个人贡献排行」**共用**的指标口径：每个来源一个选择器（`MetricPicker`），
   * 两个区块必须看同一个指标——各选各的会出现「环图说提交、榜单说 Issue」的错位。
   */
  const [githubMetric, setGithubMetric] = useState<GithubMetricKey>('commits');
  const [confluenceMetric, setConfluenceMetric] = useState<ConfluenceMetricKey>('requirements');

  const source: ActivitySource =
    searchParams.get('source') === 'confluence' ? 'confluence' : 'github';
  const isGithub = source === 'github';

  /** 视角模式（ADR-0020）：组织（默认）/ 个人。个人模式下组织视图的查询全部停发。 */
  const mode: ActivityMode = searchParams.get('mode') === 'person' ? 'person' : 'org';
  const isOrgMode = mode === 'org';

  /** 个人视角选中单个账号时，来源由账号类型锁定（视图脊的 chip 展示但不可切） */
  const selection = selectionOf(searchParams);
  const lockedSource: ActivitySource | null =
    mode === 'person' && selection?.kind === 'account' ? selection.source : null;

  const handleModeChange = (next: ActivityMode) => {
    const params = new URLSearchParams(searchParams);
    if (next === 'org') {
      params.delete('mode');
      params.delete('person');
      params.delete('account');
      params.delete('acctSrc');
    } else {
      params.set('mode', 'person');
    }
    setSearchParams(params, { replace: true });
  };

  const handleSourceChange = (next: ActivitySource) => {
    const params = new URLSearchParams(searchParams);
    if (next === 'github') params.delete('source');
    else params.set('source', next);
    // replace 语义：来源切换不污染浏览器历史，筛选条件保留在 query 中
    setSearchParams(params, { replace: true });
  };

  /**
   * 区间参数（仅 GitHub 侧使用）：日期 → 时刻的翻译在这里完成，
   * 下界含开始日零点、上界含结束日**次日**零点（半开区间，日界按 Asia/Shanghai，ADR-0018 决策 3）。
   */
  const rangeParams = useMemo(
    () => ({
      from: rangeStartInstant(filters.from),
      to: rangeEndInstant(filters.to),
    }),
    [filters.from, filters.to],
  );

  /** Confluence 侧恒为全量口径：区间既不过滤，也不该进它的请求与 query key（否则改区间会白白 refetch） */
  const params = useMemo(
    () => ({ orgIds: filters.orgIds.length > 0 ? filters.orgIds : undefined }),
    [filters.orgIds],
  );

  /** GitHub 侧额外带区间与仓库筛选；Confluence 无仓库概念，wiki / confluence-accounts 不透传这两个参数 */
  const githubParams = useMemo(
    () => ({
      ...params,
      ...rangeParams,
      repoIds: filters.repoIds.length > 0 ? filters.repoIds : undefined,
    }),
    [params, rangeParams, filters.repoIds],
  );

  /** 区间是否真的生效：仅 GitHub 视图、且用户选了区间（用于给 Confluence 列打「全历史」标记） */
  const isRangeActive = isGithub && Boolean(filters.from || filters.to);

  const contributions = useContributions(githubParams, isGithub && isOrgMode);
  const summary = useContributionSummary(githubParams, isGithub && isOrgMode);
  const contributorContributions = useContributorContributions(githubParams, isGithub && isOrgMode);
  const confluenceAccounts = useConfluenceAccounts(params, !isGithub && isOrgMode);
  /**
   * 组织级成果**只在 Confluence 视图请求**：GitHub 视图的组织明细表不混排 Confluence 列
   * （两侧口径不同：Confluence 无仓库 / 时间维度、恒全历史），故该视图不白发这个请求。
   */
  const wiki = useWiki(params, isOrgMode && !isGithub);
  const organizationOptions = useOrganizationOptions();
  /**
   * 仓库维度明细：**随组织筛选与区间变化**（与组织级 / 账号级同口径，恒等式「仓库级求和 ≡ 组织级」
   * 才成立），但**不随 repoIds 变化**（选仓库 = 客户端挑行）。它同时提供筛选候选，故候选会随
   * 组织 / 区间收缩。不传 `repoIds`：后端只接受 orgIds / 区间。
   */
  const repoParams = useMemo(
    () => ({ orgIds: params.orgIds, from: rangeParams.from, to: rangeParams.to }),
    [params.orgIds, rangeParams.from, rangeParams.to],
  );
  const repoContributions = useRepoContributions(repoParams, isGithub && isOrgMode);

  /**
   * 伪组织展示名替换（本页统一）：用 individual 代替「独立开发者」（见 org-display）。
   * 组织档案、GitHub 贡献、Confluence 成果三处数据源的名称都换成展示视图，
   * 下游（筛选下拉 / 环形图 / 明细表 / 排行卡）拿到的即最终展示名。
   */
  const organizations = useMemo(
    () => toDisplayOrganizations(organizationOptions.data ?? []),
    [organizationOptions.data],
  );
  const contributionsData = useMemo(
    () => toDisplayOrgNamedList(contributions.data ?? []),
    [contributions.data],
  );
  const wikiData = useMemo(() => toDisplayOrgNamedList(wiki.data ?? []), [wiki.data]);

  /** 明细表底表：全量组织档案，随 orgIds 筛选收窄（ADR-0002） */
  const organizationRows = useMemo(() => {
    const selected = params.orgIds;
    return selected ? organizations.filter((org) => selected.includes(org.orgId)) : organizations;
  }, [organizations, params.orgIds]);

  /**
   * GitHub 明细表底表：组织档案 + GitHub 贡献，**不合并 Confluence 成果**
   * （GitHub 视图不展示 Confluence 列，见 `ActivityTable` 列定义）。
   */
  const githubRows = useMemo(
    () => mergeActivityRows(contributionsData, [], organizationRows),
    [contributionsData, organizationRows],
  );

  /**
   * Confluence 明细表：与 GitHub 明细表同一底表（随 orgIds 收窄）。⚠️ 只筛 `wikiData` 不够——
   * `mergeConfluenceRows` 会为底表未命中的组织补 0 值行，若传全量档案，选中单个组织后表里仍列
   * 全部组织（合计虽正确，但「当前视图」看起来仍像全组织）；故底表必须传 `organizationRows`。
   */
  const confluenceRows = useMemo(
    () => mergeConfluenceRows(wikiData, organizationRows),
    [wikiData, organizationRows],
  );

  /**
   * 仓库筛选候选 = 当前组织 / 区间内实际出现过的仓库；短名展示，hint 为 owner（可被搜索命中）。
   *
   * 已勾选但当前筛选内无活动的仓库**保留为候选**并标注（ADR-0018 决策 6）：否则该筛选条件会从
   * 下拉与 chip 里双双消失，用户既看不出「我选过它」，也无从取消勾选（只剩「重置」一条路）。
   */
  const repoOptions = useMemo(() => {
    const inRange = (repoContributions.data ?? []).map((row) => ({
      value: row.repoId,
      label: row.repoId.split('/')[1] ?? row.repoId,
      hint: row.repoId.split('/')[0] ?? '',
    }));
    const known = new Set(inRange.map((option) => option.value));
    const stale = filters.repoIds
      .filter((repoId) => !known.has(repoId))
      .map((repoId) => ({
        value: repoId,
        label: repoId.split('/')[1] ?? repoId,
        hint: `${repoId.split('/')[0] ?? ''} · 当前筛选内无活动`,
      }));
    return [...inRange, ...stale];
  }, [repoContributions.data, filters.repoIds]);

  /** 已勾选但在当前组织 / 区间内无活动的仓库（筛选卡里显式提示，不静默吞掉筛选条件） */
  const staleRepoIds = useMemo(() => {
    // 组织筛选与区间筛选都可能让已选仓库从数据里消失，两者都要给出提示
    if (!isRangeActive && filters.orgIds.length === 0) return [];
    const known = new Set((repoContributions.data ?? []).map((row) => row.repoId));
    return filters.repoIds.filter((repoId) => !known.has(repoId));
  }, [repoContributions.data, filters.repoIds, isRangeActive, filters.orgIds]);

  /** 仓库明细行：全量数据按 repoIds 客户端挑行（空选 ≡ 全选） */
  const repoRows = useMemo(() => {
    const rows = repoContributions.data ?? [];
    return filters.repoIds.length > 0
      ? rows.filter((row) => filters.repoIds.includes(row.repoId))
      : rows;
  }, [repoContributions.data, filters.repoIds]);

  const confluenceUpdatedAt = useMemo(() => {
    return wikiData.reduce<string | undefined>(
      (latest, item) => (!latest || Date.parse(item.updatedAt) > Date.parse(latest) ? item.updatedAt : latest),
      undefined,
    );
  }, [wikiData]);

  /** 未认领账号数：生效归属仍为伪组织 `unattributed` 的账号（三态提示依据 02 §4.2） */
  const unattributedCount = useMemo(
    () => (confluenceAccounts.data ?? []).filter((item) => item.effectiveOrgId === ORG_UNATTRIBUTED).length,
    [confluenceAccounts.data],
  );

  const isFetching = isGithub
    ? contributions.isFetching ||
      summary.isFetching ||
      contributorContributions.isFetching ||
      repoContributions.isFetching ||
      organizationOptions.isFetching
    : wiki.isFetching || confluenceAccounts.isFetching || organizationOptions.isFetching;

  const isLoading = isGithub
    ? contributions.isLoading || organizationOptions.isLoading
    : wiki.isLoading || organizationOptions.isLoading;

  const handleChange = (next: ActivityFilterState) => {
    setFilters(next);
    setFiltersDirty(true);
    syncSingleParam('org', next.orgIds);
    syncSingleParam('repo', next.repoIds);
  };

  const handleReset = () => {
    setFilters(DEFAULT_FILTERS);
    setFiltersDirty(false);
    syncSingleParam('org', []);
    syncSingleParam('repo', []);
  };

  const updatedAt = isGithub ? summary.data?.updatedAt : confluenceUpdatedAt;

  /**
   * 视图摘要的一句话结论（组织视角）：与下方明细表 / 环形图同源，
   * 只在数据到位后给出，加载中留空而不是显示「0 家组织」。
   */
  const orgHeadline = useMemo(() => {
    if (!isOrgMode || isLoading) return undefined;
    // 出错时不给「0 家组织」这种看着像真值的结论（错误态由区块自己呈现）
    if (isGithub) {
      if (contributions.isError) return undefined;
      const active = contributionsData.filter((row) => row.github.commits > 0);
      const total = contributionsData.reduce((sum, row) => sum + row.github.commits, 0);
      return `${active.length} 家组织有提交 · 合计 ${formatNumber(total)} 次提交`;
    }
    if (wiki.isError) return undefined;
    const active = wikiData.filter(
      (row) => row.confluence.edits > 0 || row.confluence.requirements > 0 || row.confluence.topicShares > 0,
    );
    const total = wikiData.reduce((sum, row) => sum + row.confluence.edits, 0);
    return `${active.length} 家组织有成果 · 合计 ${formatNumber(total)} 次编辑`;
  }, [
    isOrgMode,
    isGithub,
    isLoading,
    contributions.isError,
    wiki.isError,
    contributionsData,
    wikiData,
  ]);

  /** 摘要行右侧的时间口径：口径必须与数字成对读出（ADR-0018） */
  const orgBasis = !isGithub
    ? '区间：恒为全历史（Confluence 侧无时间维度）'
    : isRangeActive
      ? `区间：${filters.from || '不限'} → ${filters.to || '不限'}（半开，仅 GitHub 侧）`
      : '区间：全部时间（全量口径）';

  return (
    <div className="space-y-6">
      <PageHeading
        eyebrow="Community Activity"
        title="社区活跃度"
        description="以组织为单位聚合 GitHub 代码协作与 Confluence 成果文档，衡量各方的共建投入。"
        meta={
          <>
            {updatedAt ? (
              <span className="text-xs text-slate-500">数据更新于 {formatDateTime(updatedAt)}</span>
            ) : null}
            {isFiltersDirty && isOrgMode ? <Badge tone="amber">已应用筛选</Badge> : null}
          </>
        }
        actions={
          <Button variant="primary" className="h-9 px-3.5 text-xs" onClick={() => setLetterOpen(true)}>
            <IconFile width={14} height={14} />
            贡献感谢信生成
          </Button>
        }
      />

      {isLetterOpen ? (
        <AnnualLetterDialog
          organizations={organizations}
          defaultTarget={mode === 'person' ? 'person' : 'org'}
          presetOrgIds={filters.orgIds}
          onClose={() => setLetterOpen(false)}
        />
      ) : null}

      {/* 视图脊：视角 × 来源 两个维度同一行、尺寸分级（原先是上下两条同款 Segmented + 页头徽标三处重复） */}
      <ActivityViewSpine
        mode={mode}
        onModeChange={handleModeChange}
        source={source}
        onSourceChange={handleSourceChange}
        lockedSource={lockedSource}
      />

      {mode === 'person' ? (
        /* 个人视角的摘要行由面板自己渲染（数据源是自然人榜单，与组织视角不同源） */
        <PersonModePanel organizations={organizations} source={source} />
      ) : (
        <>
          <ActivityViewSummary
            path={isGithub ? '组织视角 · GitHub 协作' : '组织视角 · Confluence 成果'}
            headline={orgHeadline}
            basis={orgBasis}
          />

          <ActivityFilters
        organizations={organizations}
        repoOptions={isGithub ? repoOptions : undefined}
        value={filters}
        onChange={handleChange}
        onReset={handleReset}
        rangeHint={isGithub ? RANGE_HINT : CONFLUENCE_RANGE_HINT}
        rangeDisabled={!isGithub}
        staleRepoIds={staleRepoIds}
        isFetching={isFetching}
      />

      {isGithub ? (
        <>
          <MetricPicker
            options={GITHUB_METRICS}
            value={githubMetric}
            onChange={setGithubMetric}
          />

          <div className="grid grid-cols-1 gap-4 xl:grid-cols-5">
            <div className="xl:col-span-2">
              <ContributionCompositionCard
                contributions={contributionsData}
                metric={githubMetric}
                isLoading={contributions.isLoading}
                isError={contributions.isError}
                error={contributions.error}
                onRetry={() => void contributions.refetch()}
              />
            </div>
            <div className="xl:col-span-3">
              <ContributorRankCard
                contributors={contributorContributions.data}
                organizations={organizations}
                metric={githubMetric}
                isLoading={contributorContributions.isLoading}
                isError={contributorContributions.isError}
                error={contributorContributions.error}
                onRetry={() => void contributorContributions.refetch()}
                updatedAt={summary.data?.updatedAt}
                orgIds={params.orgIds}
                range={rangeParams}
                repoFiltered={Boolean(githubParams.repoIds)}
              />
            </div>
          </div>

          <ActivityTable
            rows={githubRows}
            isLoading={isLoading}
            isError={contributions.isError}
            error={contributions.error}
            onRetry={() => void contributions.refetch()}
          />

          <RepoContributionTable
            rows={repoRows}
            isLoading={repoContributions.isLoading}
            isError={repoContributions.isError}
            error={repoContributions.error}
            onRetry={() => void repoContributions.refetch()}
          />
        </>
      ) : (
        <>
          {!confluenceAccounts.isLoading && !confluenceAccounts.isError && unattributedCount > 0 ? (
            <ConfluenceClaimNotice count={unattributedCount} />
          ) : null}

          <MetricPicker
            options={CONFLUENCE_METRICS}
            value={confluenceMetric}
            onChange={setConfluenceMetric}
          />

          <div className="grid grid-cols-1 gap-4 xl:grid-cols-5">
            <div className="xl:col-span-2">
              <ConfluenceCompositionCard
                wiki={wikiData}
                metric={confluenceMetric}
                isLoading={wiki.isLoading}
                isError={wiki.isError}
                error={wiki.error}
                onRetry={() => void wiki.refetch()}
              />
            </div>
            <div className="xl:col-span-3">
              <ConfluenceAccountRankCard
                accounts={confluenceAccounts.data}
                organizations={organizations}
                metric={confluenceMetric}
                isLoading={confluenceAccounts.isLoading}
                isError={confluenceAccounts.isError}
                error={confluenceAccounts.error}
                onRetry={() => void confluenceAccounts.refetch()}
                updatedAt={confluenceUpdatedAt}
                orgIds={params.orgIds}
              />
            </div>
          </div>

          <ConfluenceDetailTable
            rows={confluenceRows}
            isLoading={isLoading}
            isError={wiki.isError}
            error={wiki.error}
            onRetry={() => void wiki.refetch()}
          />
        </>
      )}
        </>
      )}
    </div>
  );
}
