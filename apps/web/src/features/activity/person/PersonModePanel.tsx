import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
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
import type { Organization } from '@/types/contract';
import { ActivityViewSummary, type ActivitySource } from '../ActivityViewSpine';
import { PersonConfluenceRequirementsCard } from './PersonConfluenceRequirementsCard';
import { PersonEntityPicker, selectionOf, type PersonSelection } from './PersonEntityPicker';
import { PersonGithubEventsCard } from './PersonGithubEventsCard';
import { PersonProfileCard } from './PersonProfileCard';
import { PersonRankCard } from './PersonRankCard';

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
    return { from: `${today.getFullYear()}-01-01`, to: toLocalDateInput(today) };
  }
  return {
    from: toLocalDateInput(new Date(today.getTime() - 89 * MS_PER_DAY)),
    to: toLocalDateInput(today),
  };
}

/** GitHub 事件明细默认取数上限：与后端上限 1000 留出余量，截断时卡片会显式提示 */
const EVENTS_LIMIT = 500;

/** 打开候选下拉的快捷键（搜索是个人视角的主入口） */
const SEARCH_HOTKEY = '/';

/**
 * 个人模式（ADR-0020）：自然人/账号维度下钻。
 * 全部数字由后端读时派生，前端只做选择与展示；选择状态编码进 URL（person / account+acctSrc），可深链分享。
 * 时间区间沿用组织模式的半开口径（[from, to)），但**只作用于 GitHub 侧**：画像的 GitHub 指标、事件明细、
 * 排行榜的 GitHub 四项；Confluence 事实没有可切片的时间维度。
 *
 * 布局是**搜索优先**：候选下拉是主入口（顶栏第一行、按 `/` 直达），排行榜降为右栏——
 * 榜单是发现入口，不是「先看 20 行才知道能搜人」的前置关卡。
 * 来源由视图脊的 chip 决定（`source`）：榜单指标组与下方明细卡随之切换；选中单个账号时来源被账号类型锁定。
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

  /** 点击排行榜条目：选中该自然人并滚动到画像卡位置 */
  const selectFromRank = (personId: string) => {
    if (selection?.kind === 'person' && selection.personId === personId) {
      // 重复点击已选中的条目：状态不变，直接滚动
      scrollToProfile();
      return;
    }
    applySelection({ kind: 'person', personId });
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

  const activePreset = RANGE_PRESETS.find((preset) => {
    const expected = presetRange(preset.key);
    return expected.from === range.from && expected.to === range.to;
  })?.key;

  const candidates = candidatesQuery.data;
  const poolLine = candidates
    ? `候选 ${candidates.persons.length + candidates.githubAccounts.length + candidates.confluenceAccounts.length} 条：自然人 ${candidates.persons.length} · GitHub 账号 ${candidates.githubAccounts.length} · Confluence 账号 ${candidates.confluenceAccounts.length}（含未认领 / 多认领 / bot）`
    : '候选池加载中…';

  /** 摘要行的一句话结论：只统计**已认领自然人**（榜单口径），与组织视角的合计不可直接横向比 */
  const headline = useMemo(() => {
    if (rankQuery.isLoading || !rankQuery.data) return undefined;
    const rank = rankQuery.data.rank;
    if (isGithubSource) {
      const active = rank.filter((item) => item.github.commits > 0);
      const total = rank.reduce((sum, item) => sum + item.github.commits, 0);
      return `${active.length} 位自然人有提交 · 合计 ${formatNumber(total)} 次提交（仅已认领自然人）`;
    }
    const active = rank.filter((item) => item.confluence.edits > 0);
    const total = rank.reduce((sum, item) => sum + item.confluence.edits, 0);
    return `${active.length} 位自然人有成果 · 合计 ${formatNumber(total)} 次编辑（仅已认领自然人）`;
  }, [rankQuery.data, rankQuery.isLoading, isGithubSource]);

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
        搜索优先：候选下拉是个人视角的主入口。
        ⚠️ 这一行**不能**加 `.reveal`、也不能包进 `Card`——两者都会给浮层造出层叠上下文
        （见 v1.60 选择器弹层被遮挡的修复），下拉会被下面的卡片盖住。
      */}
      <div className="relative">
        <PersonEntityPicker
          candidates={candidates}
          selection={selection}
          onChange={applySelection}
          isLoading={candidatesQuery.isLoading}
          size="lg"
          hotkey={SEARCH_HOTKEY}
        />
      </div>

      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
        <p className="text-xs text-slate-500">{poolLine}</p>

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
        口径：区间沿用半开 [from, to)，仅作用于 GitHub 侧（事件明细、画像与排行榜的 GitHub 指标）；画像的 Confluence 指标与需求事实恒全历史（无可切片时间维度）。选中单个账号时来源由账号类型锁定。
      </p>

      <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-12">
        <div className="space-y-4 xl:col-span-8">
          {!selection ? (
            <Card className="reveal">
              <EmptyState
                title="先选一个自然人或账号"
                hint="在上方搜索姓名 / 账号 / 组织，或从右侧榜单点选。自然人展示跨来源统一画像与当前来源的明细；单个账号直接跳到对应来源的明细。"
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
            />
          ) : null}
        </div>

        {/* 榜单右栏：常驻（发现入口不依赖选择），宽屏吸顶；榜单本身在卡内滚动 */}
        <aside className="xl:col-span-4 xl:sticky xl:top-20">
          <PersonRankCard
            data={rankQuery.data}
            isLoading={rankQuery.isLoading}
            isError={rankQuery.isError}
            error={rankQuery.error}
            onRetry={() => void rankQuery.refetch()}
            selectedPersonId={selection?.kind === 'person' ? selection.personId : null}
            onSelect={selectFromRank}
            source={activeSource}
            dense
          />
        </aside>
      </div>
    </div>
  );
}
