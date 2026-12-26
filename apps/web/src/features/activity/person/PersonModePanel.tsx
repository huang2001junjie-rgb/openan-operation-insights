import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { EmptyState } from '@/components/ui/States';
import { Card } from '@/components/ui/Card';
import { DateInput, Field } from '@/components/ui/Field';
import { formatNumber, rangeEndInstant, rangeStartInstant, toLocalDateInput } from '@/lib/format';
import {
  usePersonCandidates,
  usePersonConfluenceRequirements,
  usePersonContributions,
  usePersonGithubEvents,
  usePersonRank,
} from '@/hooks/usePerson';
import type { Organization, PersonCandidatesData } from '@/types/contract';
import { ActivityViewSummary, type ActivitySource } from '../ActivityViewSpine';
import { rankEntries, rankPositionOf } from '../ranking';
import { PersonConfluenceRequirementsCard } from './PersonConfluenceRequirementsCard';
import { selectionOf, type PersonSelection } from './PersonEntityPicker';
import { PersonGithubEventsCard } from './PersonGithubEventsCard';
import { PersonProfileCard, type ProfileRanks } from './PersonProfileCard';
import {
  PersonRankCard,
  personRankValueOf,
  type PersonRankMetricKey,
} from './PersonRankCard';
import { OrgFilterSelect } from './OrgFilterSelect';
import { PersonSearchBox } from './PersonSearchBox';

const MS_PER_DAY = 86_400_000;

const RANGE_PRESETS = [
  { key: 'all', label: '全部时间' },
  { key: 'year', label: '本年' },
  { key: 'recent90', label: '近 90 天' },
] as const;

type PresetKey = (typeof RANGE_PRESETS)[number]['key'];

function presetRange(key: PresetKey): { from: string; to: string } {
  if (key === 'all') return { from: '', to: '' };
  const today = new Date();
  if (key === 'year') {
    return { from: `${today.getFullYear()}-01-01`, to: `${today.getFullYear()}-12-31` };
  }
  return {
    from: toLocalDateInput(new Date(today.getTime() - 89 * MS_PER_DAY)),
    to: toLocalDateInput(today),
  };
}

/** GitHub 事件明细默认取数上限：与后端上限 1000 留出余量，截断时卡片会显式提示 */
const EVENTS_LIMIT = 500;

/** 打开搜索框并聚焦输入框的快捷键（搜索是个人视角的主入口） */
const SEARCH_HOTKEY = '/';

/**
 * 个人模式（ADR-0020）：自然人/账号维度下钻。
 * 全部数字由后端读时派生，前端只做选择与展示；选择状态编码进 URL（person / account+acctSrc），可深链分享。
 * 时间区间沿用组织模式的半开口径（[from, to)），但**只作用于 GitHub 侧**：画像的 GitHub 指标、事件明细、
 * 排行榜的 GitHub 四项；Confluence 事实没有可切片的时间维度。
 *
 * 入口是**一对并排的框**：左边是组织筛选（`OrgFilterSelect`，决定「在谁里面找」），右边是搜索
 * （`PersonSearchBox`，只在筛选结果里找；无结果时提示清空左侧筛选再搜）。范围与选择互不覆盖（ADR-0026）。
 * 排行榜常驻右栏，是发现入口，不是「先看 20 行才知道能搜人」的前置关卡。
 * 来源由视图脊的 chip 决定（`source`）：榜单指标组与下方明细卡随之切换；选中单个账号时来源被账号类型锁定。
 *
 * **组织范围**（URL `?org=`，与组织视角共用同一个参数）是**纯前端过滤**
 * （`person-candidates` / `person-rank` 已带生效归属），不新增请求、不改变任何时间口径；
 * 范围内账号只列**未认领**的（已认领账号的信息在自然人画像里）。
 */
export function PersonModePanel({
  organizations = [],
  source,
}: {
  organizations?: Organization[];
  /** 当前来源由页面持有（写 URL `?source=`）；本面板只读它来决定渲染哪一侧 */
  source: ActivitySource;
}) {
  const [searchParams, setSearchParams] = useSearchParams();
  const selection = selectionOf(searchParams);
  const [range, setRange] = useState<{ from: string; to: string }>({ from: '', to: '' });

  const fromIso = range.from ? rangeStartInstant(range.from) : undefined;
  const toIso = range.to ? rangeEndInstant(range.to) : undefined;

  const personId = selection?.kind === 'person' ? selection.personId : '';
  const accountKey = selection?.kind === 'account' ? selection.accountKey : '';
  const accountSource = selection?.kind === 'account' ? selection.source : null;

  /** 账号下钻时来源被账号类型锁定（页面据此把 chip 置灰），否则跟随视图脊 */
  const activeSource: ActivitySource = accountSource ?? source;
  const isGithubSource = activeSource === 'github';

  const candidatesQuery = usePersonCandidates();
  const rankQuery = usePersonRank({ from: fromIso, to: toIso });
  /** 画像卡锚点：点击排行榜条目后滚动到这里 */
  const profileAnchorRef = useRef<HTMLDivElement>(null);
  const contributionsQuery = usePersonContributions(
    { personId, from: fromIso, to: toIso },
    selection?.kind === 'person',
  );
  /** 明细按来源分流：只请求当前来源那一侧，切来源时另一侧由缓存兜底、不再白发请求 */
  const showGithubEvents = Boolean(selection) && isGithubSource;
  const showConfluenceFacts = Boolean(selection) && !isGithubSource;
  const githubEventsQuery = usePersonGithubEvents(
    {
      ...(selection?.kind === 'person' ? { personId } : { account: accountKey }),
      from: fromIso,
      to: toIso,
      limit: EVENTS_LIMIT,
    },
    showGithubEvents,
  );
  const requirementsQuery = usePersonConfluenceRequirements(
    selection?.kind === 'person' ? { personId } : { account: accountKey },
    showConfluenceFacts,
  );

  const scrollToProfile = () => {
    profileAnchorRef.current?.scrollIntoView({
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches
        ? 'auto'
        : 'smooth',
      block: 'start',
    });
  };

  /** 排行榜点击后待执行的画像定位（由 useEffect 在渲染提交后消费，不依赖 rAF——后台标签页 rAF 会被节流） */
  const [pendingProfileScroll, setPendingProfileScroll] = useState(false);
  useEffect(() => {
    if (!pendingProfileScroll) return;
    if (selection?.kind === 'person') {
      scrollToProfile();
      setPendingProfileScroll(false);
    }
  }, [pendingProfileScroll, selection]);

  /** 点击榜单条目：选中该自然人并滚动到画像卡位置 */
  const selectFromRank = (nextPersonId: string) => {
    if (selection?.kind === 'person' && selection.personId === nextPersonId) {
      // 重复点击已选中的条目：状态不变，直接滚动
      scrollToProfile();
      return;
    }
    applySelection({ kind: 'person', personId: nextPersonId });
    setPendingProfileScroll(true);
  };

  const applySelection = (next: PersonSelection | null) => {
    setSearchParams((prev) => {
      const params = new URLSearchParams(prev);
      params.set('mode', 'person');
      params.delete('person');
      params.delete('account');
      params.delete('acctSrc');
      if (!next) return params;
      if (next.kind === 'person') {
        params.set('person', next.personId);
      } else {
        params.set('account', next.accountKey);
        params.set('acctSrc', next.source);
      }
      return params;
    });
  };

  /** ── 组织范围（ADR-0026）：只读 URL 的 `org`，与组织视角同一个参数、跨视角保留 ── */
  const scopeOrgId = searchParams.get('org');
  const scopeOrgName = useMemo(() => {
    if (!scopeOrgId) return null;
    return organizations.find((org) => org.orgId === scopeOrgId)?.name ?? scopeOrgId;
  }, [organizations, scopeOrgId]);

  const handleOrgChange = (nextOrgId: string | null) => {
    setSearchParams(
      (prev) => {
        const params = new URLSearchParams(prev);
        if (nextOrgId) params.set('org', nextOrgId);
        else params.delete('org');
        return params;
      },
      { replace: true },
    );
  };

  const candidates = candidatesQuery.data;

  /**
   * 范围内的候选池：自然人按生效归属收窄；账号**只留未认领且生效归属 = 该组织**的——
   * 已认领账号的信息已经在自然人画像的「名下账号分解」里，重复列会让同一个人出现两次，
   * 而多认领账号的归属由其自然人决定，列在账号级会与自然人级互相矛盾。
   * 未选组织时原样返回（三组候选保持现状）。
   */
  const scopedCandidates = useMemo<PersonCandidatesData | undefined>(() => {
    if (!candidates) return undefined;
    if (!scopeOrgId) return candidates;
    const inScope = <T extends { effectiveOrgId: string }>(item: T) =>
      item.effectiveOrgId === scopeOrgId;
    return {
      ...candidates,
      persons: candidates.persons.filter(inScope),
      githubAccounts: candidates.githubAccounts.filter(
        (account) => account.persons.length === 0 && inScope(account),
      ),
      confluenceAccounts: candidates.confluenceAccounts.filter(
        (account) => account.persons.length === 0 && inScope(account),
      ),
    };
  }, [candidates, scopeOrgId]);

  /** 每个组织的人数与未认领账号数（候选 / 榜单口径）：搜索框的组织结果行用它，全量一次算好 */
  const orgCounts = useMemo(() => {
    if (!candidates) return null;
    const counts = new Map<string, { persons: number; unclaimed: number }>();
    const bucket = (orgId: string) => {
      const hit = counts.get(orgId);
      if (hit) return hit;
      const fresh = { persons: 0, unclaimed: 0 };
      counts.set(orgId, fresh);
      return fresh;
    };
    for (const person of candidates.persons) bucket(person.effectiveOrgId).persons += 1;
    for (const account of [...candidates.githubAccounts, ...candidates.confluenceAccounts]) {
      if (account.persons.length === 0) bucket(account.effectiveOrgId).unclaimed += 1;
    }
    return counts;
  }, [candidates]);

  /** 范围内既没有自然人也没有未认领账号：空态要说原因（归属关系缺失），不是「暂无数据」 */
  const isScopeEmpty =
    Boolean(scopeOrgId) &&
    scopedCandidates !== undefined &&
    scopedCandidates.persons.length === 0 &&
    scopedCandidates.githubAccounts.length === 0 &&
    scopedCandidates.confluenceAccounts.length === 0;

  /** 已选实体的展示名（搜索框里的 token 文案） */
  const selectionName = useMemo(() => {
    if (!selection || !candidates) return null;
    if (selection.kind === 'person') {
      return (
        candidates.persons.find((item) => item.personId === selection.personId)?.displayName ??
        selection.personId
      );
    }
    const list =
      selection.source === 'github' ? candidates.githubAccounts : candidates.confluenceAccounts;
    return (
      list.find((item) => item.accountKey === selection.accountKey)?.displayName ??
      selection.accountKey
    );
  }, [selection, candidates]);

  /** 选中的账号是否**尚未被任何自然人认领**：是则给「去认领」入口（跳身份控制台并预选来源分组） */
  const selectionIsUnclaimedAccount = useMemo(() => {
    if (selection?.kind !== 'account' || !candidates) return false;
    const list =
      selection.source === 'github' ? candidates.githubAccounts : candidates.confluenceAccounts;
    const account = list.find((item) => item.accountKey === selection.accountKey);
    return account ? account.persons.length === 0 : false;
  }, [selection, candidates]);

  const claimAction =
    selection?.kind === 'account' && selectionIsUnclaimedAccount ? (
      <Link
        to={selection.source === 'confluence' ? '/admin/identity?source=confluence' : '/admin/identity'}
        className="inline-flex items-center rounded-lg border border-ink-950/12 bg-ink-950/[0.04] px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:border-ink-950/25 hover:bg-ink-950/[0.08]"
      >
        去认领
      </Link>
    ) : undefined;

  /** 范围内的榜单矩阵：按生效归属收窄（Top20 截断在卡内按 `topN` 决定，范围内不截断） */
  const scopedRank = useMemo(() => {
    const data = rankQuery.data;
    if (!data || !scopeOrgId) return data;
    return { ...data, rank: data.rank.filter((item) => item.effectiveOrgId === scopeOrgId) };
  }, [rankQuery.data, scopeOrgId]);

  /**
   * 画像各指标的「名次 / 总人数」（ADR-0027）：与右栏榜单**同一个排名函数**（`rankEntries`），
   * 故「榜上第 N」与「卡片排名 N / M」永远对得上；分母 = 范围内全体有贡献的已认领自然人（含零值）。
   * 指标不在矩阵里（如选中的是单个账号）时不给名次。
   */
  const profileRanks = useMemo<ProfileRanks | undefined>(() => {
    if (selection?.kind !== 'person' || !scopedRank) return undefined;
    const selectedPersonId = selection.personId;
    const items = scopedRank.rank;
    const positionOf = (metric: PersonRankMetricKey) =>
      rankPositionOf(
        rankEntries(
          items,
          (item) => personRankValueOf(item, metric),
          (item) => item.personId,
        ),
        (item) => item.personId,
        selectedPersonId,
      );
    return {
      pullRequests: positionOf('pullRequests'),
      commits: positionOf('commits'),
      issues: positionOf('issues'),
      linesChanged: positionOf('linesChanged'),
      repos: positionOf('repos'),
      requirements: positionOf('requirements'),
      topicShares: positionOf('topicShares'),
      edits: positionOf('edits'),
    };
  }, [scopedRank, selection]);

  const activePreset = RANGE_PRESETS.find((preset) => {
    const expected = presetRange(preset.key);
    return expected.from === range.from && expected.to === range.to;
  })?.key;

  /** 摘要行的一句话结论：只统计**已认领自然人**（榜单口径），与组织视角的合计不可直接横向比 */
  const headline = useMemo(() => {
    if (rankQuery.isLoading || !scopedRank) return undefined;
    const rank = scopedRank.rank;
    const scopeNote = scopeOrgName ? ` · ${scopeOrgName}` : '';
    if (isGithubSource) {
      const active = rank.filter((item) => item.github.commits > 0);
      const total = rank.reduce((sum, item) => sum + item.github.commits, 0);
      return `${active.length} 位自然人有提交 · 合计 ${formatNumber(total)} 次提交（仅已认领自然人${scopeNote}）`;
    }
    const active = rank.filter((item) => item.confluence.edits > 0);
    const total = rank.reduce((sum, item) => sum + item.confluence.edits, 0);
    return `${active.length} 位自然人有成果 · 合计 ${formatNumber(total)} 次编辑（仅已认领自然人${scopeNote}）`;
  }, [scopedRank, rankQuery.isLoading, isGithubSource, scopeOrgName]);

  const basis = isGithubSource
    ? range.from || range.to
      ? `区间：${range.from || '不限'} → ${range.to || '不限'}（半开，仅 GitHub 侧）`
      : '区间：全部时间（全量口径）'
    : '区间：恒为全历史（Confluence 侧无时间维度）';

  const githubEventsTitle =
    selection?.kind === 'account' ? `GitHub 账号 · ${selection.accountKey}` : 'GitHub 事件明细';
  const requirementsTitle =
    selection?.kind === 'account' ? `Confluence 账号 · ${selection.accountKey}` : 'Confluence 需求事实';

  return (
    <div className="space-y-4">
      <ActivityViewSummary
        path={`个人视角 · ${isGithubSource ? 'GitHub 协作' : 'Confluence 成果'}`}
        headline={headline}
        basis={basis}
      />

      {/*
        入口是一对并排的框：左边决定「在谁里面找」（组织筛选），右边只负责「找谁」（搜索）。
        ⚠️ 这一行**不能**加 `.reveal`、也不能包进 `Card`——两者都会给浮层造出层叠上下文
        （见 v1.60 选择器弹层被遮挡的修复），下拉会被下面的卡片盖住。
      */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-start">
        <OrgFilterSelect
          className="lg:w-72 lg:shrink-0"
          organizations={organizations}
          orgCounts={orgCounts}
          value={scopeOrgId}
          onChange={handleOrgChange}
        />
        <div className="min-w-0 flex-1">
          <PersonSearchBox
            candidates={scopedCandidates}
            selection={selection}
            onSelectionChange={applySelection}
            selectionName={selectionName}
            isLoading={candidatesQuery.isLoading}
            scopeOrgName={scopeOrgName}
            onClearScope={() => handleOrgChange(null)}
            hotkey={SEARCH_HOTKEY}
          />
        </div>
      </div>

      <div className="flex flex-wrap items-end justify-end gap-x-6 gap-y-3">
        <div className="flex flex-wrap items-end gap-3">
          <Field label="区间起点" className="w-40">
            <DateInput
              aria-label="区间起点"
              value={range.from}
              max={range.to || undefined}
              onChange={(event) => setRange((prev) => ({ ...prev, from: event.target.value }))}
            />
          </Field>
          <Field label="区间终点" className="w-40">
            <DateInput
              aria-label="区间终点"
              value={range.to}
              min={range.from || undefined}
              onChange={(event) => setRange((prev) => ({ ...prev, to: event.target.value }))}
            />
          </Field>

          <div className="flex items-center gap-1.5 pb-0.5">
            {RANGE_PRESETS.map((preset) => (
              <button
                key={preset.key}
                type="button"
                onClick={() => setRange(presetRange(preset.key))}
                aria-pressed={activePreset === preset.key}
                className={
                  activePreset === preset.key
                    ? 'inline-flex h-10 items-center rounded-xl border border-brand-400/40 bg-brand-500/15 px-3 text-xs font-medium text-brand-700 transition'
                    : 'inline-flex h-10 items-center rounded-xl border border-ink-950/12 bg-ink-950/[0.04] px-3 text-xs text-slate-300 transition hover:border-ink-950/25 hover:bg-ink-950/[0.08]'
                }
              >
                {preset.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      <p className="text-[0.7rem] leading-relaxed text-slate-500">
        口径：区间沿用半开 [from, to)，仅作用于 GitHub 侧（事件明细、画像与排行榜的 GitHub 指标）；画像的 Confluence 指标与需求事实恒全历史（无可切片时间维度）。选中单个账号时来源由账号类型锁定。组织范围只收窄候选与榜单，不改变任何时间口径。
      </p>

      <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-12">
        <div className="space-y-4 xl:col-span-8">
          {isScopeEmpty ? (
            <Card className="reveal">
              <EmptyState
                title={`${scopeOrgName} 下没有已认领且有贡献的自然人，也没有未认领账号`}
                hint="把自然人归属到该组织，或在身份控制台认领账号后，这里会列出他们。"
                action={
                  <Link
                    to="/admin/identity"
                    className="inline-flex items-center rounded-lg border border-ink-950/12 bg-ink-950/[0.04] px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:border-ink-950/25 hover:bg-ink-950/[0.08]"
                  >
                    去身份控制台
                  </Link>
                }
              />
            </Card>
          ) : null}

          {!isScopeEmpty && !selection ? (
            <Card className="reveal">
              <EmptyState
                title="先选一个自然人或账号"
                hint="先用左边的组织筛选缩小范围，再在上方搜姓名 / 账号；也可以从右侧榜单点选。自然人展示跨来源统一画像与当前来源的明细；单个账号直接跳到对应来源的明细。"
              />
            </Card>
          ) : null}

          {selection?.kind === 'person' ? (
            <div ref={profileAnchorRef}>
              <PersonProfileCard
                data={contributionsQuery.data}
                isLoading={contributionsQuery.isLoading}
                isError={contributionsQuery.isError}
                error={contributionsQuery.error}
                onRetry={() => void contributionsQuery.refetch()}
                organizations={organizations}
                ranks={profileRanks}
              />
            </div>
          ) : null}

          {showGithubEvents ? (
            <PersonGithubEventsCard
              title={githubEventsTitle}
              data={githubEventsQuery.data}
              isLoading={githubEventsQuery.isLoading}
              isError={githubEventsQuery.isError}
              error={githubEventsQuery.error}
              onRetry={() => void githubEventsQuery.refetch()}
              showSummary={selection?.kind === 'account'}
              titleAction={claimAction}
            />
          ) : null}

          {showConfluenceFacts ? (
            <PersonConfluenceRequirementsCard
              title={requirementsTitle}
              data={requirementsQuery.data}
              isLoading={requirementsQuery.isLoading}
              isError={requirementsQuery.isError}
              error={requirementsQuery.error}
              onRetry={() => void requirementsQuery.refetch()}
              showSummary={selection?.kind === 'account'}
              titleAction={claimAction}
            />
          ) : null}
        </div>

        {/* 榜单右栏：常驻（发现入口不依赖选择），宽屏吸顶；榜单本身在卡内滚动 */}
        <aside className="xl:col-span-4 xl:sticky xl:top-20">
          <PersonRankCard
            data={scopedRank}
            isLoading={rankQuery.isLoading}
            isError={rankQuery.isError}
            error={rankQuery.error}
            onRetry={() => void rankQuery.refetch()}
            selectedPersonId={selection?.kind === 'person' ? selection.personId : null}
            onSelect={selectFromRank}
            source={activeSource}
            dense
            topN={scopeOrgId ? null : undefined}
            scopeLabel={scopeOrgName}
            emptyTitle={
              isScopeEmpty ? `${scopeOrgName} 下没有已认领且有贡献的自然人` : undefined
            }
            emptyHint={
              isScopeEmpty ? '把自然人归属到该组织，或认领账号后，榜单会列出他们。' : undefined
            }
          />
        </aside>
      </div>
    </div>
  );
}
