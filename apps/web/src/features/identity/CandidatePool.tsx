import { useEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { useSearchParams } from 'react-router-dom';
import { SearchInput } from '@/components/ui/Field';
import { AsyncState } from '@/components/ui/AsyncState';
import { SkeletonList } from '@/components/ui/Skeleton';
import { IconAlert, IconChevronDown, IconInfo, IconUserPlus } from '@/components/icons';
import { cn } from '@/lib/cn';
import type { IdentityCandidate, IdentityCandidatesData, IdentityClaim } from '@/types/contract';
import type { ClaimTarget } from './ClaimRow';
import { ClaimRow } from './ClaimRow';
import { SourceBadge } from './SourceBadge';

type GroupKey = 'github' | 'confluence';

/**
 * 分组顺序固定为 GitHub → Confluence（02 文档 §14.2）。
 * 例会已移出认领范围（2026-12-18）：接口仍返回 `meeting` 字段但恒为空数组，此处不再渲染该分组。
 */
const GROUPS: Array<{ key: GroupKey; emptyLabel: string }> = [
  { key: 'github', emptyLabel: 'GitHub 账户取自贡献者档案，当前为空。' },
  { key: 'confluence', emptyLabel: 'Confluence 账号级数据尚未采集，或全部已认领。' },
];

const GROUP_KEYS = new Set<GroupKey>(GROUPS.map((group) => group.key));

const isGroupKey = (value: string | null): value is GroupKey =>
  value !== null && GROUP_KEYS.has(value as GroupKey);

export interface CandidatePoolProps {
  data?: IdentityCandidatesData;
  isLoading: boolean;
  isError: boolean;
  error?: unknown;
  onRetry: () => void;
  targetPerson: ClaimTarget | null;
  claimsByKey: Map<string, IdentityClaim[]>;
  onClaim: (candidate: IdentityCandidate) => void;
  onUnclaim: (claimId: string) => void;
  isMutating: boolean;
}

/** 可折叠小节标题：chevron + 标题 + 计数（待认领 amber / 已认领中性） */
function SectionToggle({
  label,
  count,
  expanded,
  tone,
  onToggle,
}: {
  label: string;
  count: number;
  expanded: boolean;
  tone: 'pending' | 'claimed';
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={expanded}
      className="flex w-full items-center gap-2 px-3 py-2 text-left"
    >
      <IconChevronDown
        width={13}
        height={13}
        className={cn('shrink-0 transition-transform duration-200', expanded ? '' : '-rotate-90', tone === 'pending' ? 'text-amber-600' : 'text-slate-400')}
      />
      <span
        className={cn(
          'text-[0.7rem] font-semibold uppercase tracking-wider',
          tone === 'pending' ? 'text-amber-700' : 'text-slate-500',
        )}
      >
        {label}
      </span>
      <span
        className={cn(
          'numeric inline-flex min-w-5 justify-center rounded-full px-1.5 py-0.5 text-[0.65rem] font-semibold',
          tone === 'pending'
            ? 'bg-amber-500/15 text-amber-700'
            : 'bg-ink-950/[0.06] text-slate-500',
        )}
      >
        {count}
      </span>
    </button>
  );
}

/**
 * 自然人模式 · 右栏：按来源分组的候选池。
 *
 * v1.45 起每个平台分组内部拆成**两个独立小节**：
 * - **待认领**：默认展开（amber 大框强调），收纳全部未认领账号；
 * - **已认领**：默认收起，点击小节标题展开（标题始终带计数，收起时也知道有多少条）。
 * 搜索关键词非空时两节强制展开，避免命中结果藏在收起的「已认领」里被误判为无匹配。
 */
export function CandidatePool({
  data,
  isLoading,
  isError,
  error,
  onRetry,
  targetPerson,
  claimsByKey,
  onClaim,
  onUnclaim,
  isMutating,
}: CandidatePoolProps) {
  const [keyword, setKeyword] = useState('');
  /** 平台分组整体折叠（默认全部展开） */
  const [collapsed, setCollapsed] = useState<Set<GroupKey>>(new Set());
  /** 待认领小节默认展开，这里记「被用户收起」的分组 */
  const [pendingClosed, setPendingClosed] = useState<Set<GroupKey>>(new Set());
  /** 已认领小节默认收起，这里记「被用户展开」的分组 */
  const [claimedOpen, setClaimedOpen] = useState<Set<GroupKey>>(new Set());

  const [searchParams] = useSearchParams();
  const focusSource = searchParams.get('source');

  const groupRefs = useRef(new Map<GroupKey, HTMLDivElement>());
  const didFocus = useRef(false);

  // 深链预选（02 文档 §14.2）：?source= 命中分组时自动展开并滚动到位，供活跃度页「去账号认领」落地
  useEffect(() => {
    // 等骨架屏退场后再滚动（加载态下分组尚未渲染，ref 为空会滚不到目标）
    if (didFocus.current || isLoading || !isGroupKey(focusSource)) return;
    didFocus.current = true;

    setCollapsed((current) => {
      if (!current.has(focusSource)) return current;
      const next = new Set(current);
      next.delete(focusSource);
      return next;
    });
    setPendingClosed((current) => {
      if (!current.has(focusSource)) return current;
      const next = new Set(current);
      next.delete(focusSource);
      return next;
    });

    const frame = requestAnimationFrame(() => {
      groupRefs.current.get(focusSource)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
    return () => cancelAnimationFrame(frame);
  }, [focusSource, isLoading]);

  const needle = keyword.trim().toLowerCase();
  const searching = needle.length > 0;

  const grouped = useMemo(() => {
    const result = new Map<GroupKey, { claimed: IdentityCandidate[]; pending: IdentityCandidate[] }>();
    for (const group of GROUPS) {
      const list = data?.[group.key] ?? [];
      const filtered = needle
        ? list.filter(
            (item) =>
              item.displayName.toLowerCase().includes(needle) ||
              item.accountKey.toLowerCase().includes(needle) ||
              (item.source === 'github' && item.login.toLowerCase().includes(needle)),
          )
        : list;
      result.set(group.key, {
        claimed: filtered.filter((item) => item.claimedBy.length > 0),
        pending: filtered.filter((item) => item.claimedBy.length === 0),
      });
    }
    return result;
  }, [data, needle]);

  const toggleSet = (
    setter: Dispatch<SetStateAction<Set<GroupKey>>>,
    key: GroupKey,
  ) => {
    setter((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const toggleCollapse = (key: GroupKey) => toggleSet(setCollapsed, key);

  const totalPending = useMemo(
    () => GROUPS.reduce((sum, group) => sum + (grouped.get(group.key)?.pending.length ?? 0), 0),
    [grouped],
  );
  const totalClaimed = useMemo(
    () => GROUPS.reduce((sum, group) => sum + (grouped.get(group.key)?.claimed.length ?? 0), 0),
    [grouped],
  );

  return (
    <section className="glass-card flex min-h-0 flex-col p-4">
      <header className="flex items-center justify-between gap-3">
        <div>
          <h2 className="text-[0.95rem] font-semibold text-slate-50">候选账号池</h2>
          <p className="mt-0.5 text-xs text-slate-500">
            待认领 <span className="numeric text-amber-700">{totalPending}</span> 项 · 已认领{' '}
            <span className="numeric text-slate-300">{totalClaimed}</span> 项 · 派生自既有数据
          </p>
        </div>
        <span
          className={cn(
            'inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs',
            targetPerson
              ? 'border-accent-400/30 bg-accent-500/10 text-accent-600'
              : 'border-ink-950/[0.10] bg-ink-950/[0.03] text-slate-500',
          )}
        >
          <IconUserPlus width={13} height={13} />
          {targetPerson ? `认领目标：${targetPerson.displayName}` : '请先在左侧选择自然人'}
        </span>
      </header>

      <div className="mt-3">
        <SearchInput
          value={keyword}
          placeholder="搜索候选账号或人名"
          aria-label="搜索候选账号"
          onChange={(event) => setKeyword(event.target.value)}
        />
      </div>

      {data && data.warnings.length > 0 ? (
        <div className="mt-3 space-y-1.5 rounded-xl border border-ink-950/[0.07] bg-ink-950/[0.02] px-3 py-2.5">
          {data.warnings.map((warning) => (
            <p key={warning} className="flex items-center gap-2 text-[0.7rem] text-slate-400">
              <IconInfo width={13} height={13} className="shrink-0" />
              {warning}
            </p>
          ))}
        </div>
      ) : null}

      <div className="mt-3 min-h-0 flex-1 space-y-3 overflow-y-auto pr-1">
        <AsyncState
          isLoading={isLoading}
          isError={isError}
          error={error}
          onRetry={onRetry}
          compact
          skeleton={<SkeletonList rows={6} />}
        >
          {GROUPS.map((group) => {
            const bucket = grouped.get(group.key) ?? { claimed: [], pending: [] };
            const groupCollapsed = collapsed.has(group.key);
            const pendingExpanded = searching || !pendingClosed.has(group.key);
            const claimedExpanded = searching || claimedOpen.has(group.key);
            const rowCount = bucket.claimed.length + bucket.pending.length;
            return (
              <div
                key={group.key}
                ref={(node) => {
                  if (node) groupRefs.current.set(group.key, node);
                  else groupRefs.current.delete(group.key);
                }}
                className={cn(
                  'rounded-2xl border bg-ink-950/[0.015] transition-colors',
                  focusSource === group.key ? 'border-brand-400/40 bg-brand-500/[0.04]' : 'border-ink-950/[0.07]',
                )}
              >
                <button
                  type="button"
                  onClick={() => toggleCollapse(group.key)}
                  aria-expanded={!groupCollapsed}
                  className="flex w-full items-center gap-2.5 px-3 py-2.5"
                >
                  <IconChevronDown
                    width={15}
                    height={15}
                    className={cn('text-slate-400 transition-transform duration-200', groupCollapsed && '-rotate-90')}
                  />
                  <SourceBadge source={group.key} />
                  <span className="numeric text-xs text-slate-500">
                    待认领 <span className="text-amber-700">{bucket.pending.length}</span>
                    {bucket.claimed.length > 0 ? ` · 已认领 ${bucket.claimed.length}` : ''}
                  </span>
                </button>

                {!groupCollapsed ? (
                  <div className="space-y-2 px-3 pb-3">
                    {rowCount === 0 ? (
                      <p className="rounded-lg border border-dashed border-ink-950/10 px-3 py-4 text-center text-xs text-slate-500">
                        {needle ? '无匹配候选' : group.emptyLabel}
                      </p>
                    ) : null}

                    {/* 待认领：默认展开（amber 大框保留「待认领」专属语义） */}
                    {bucket.pending.length > 0 ? (
                      <div className="rounded-xl border border-amber-400/30 bg-amber-500/[0.05]">
                        <SectionToggle
                          label="待认领"
                          count={bucket.pending.length}
                          expanded={pendingExpanded}
                          tone="pending"
                          onToggle={() => toggleSet(setPendingClosed, group.key)}
                        />
                        {pendingExpanded ? (
                          <div className="space-y-2 px-2.5 pb-2.5">
                            {bucket.pending.map((candidate) => (
                              <ClaimRow
                                key={candidate.accountKey}
                                candidate={candidate}
                                claims={claimsByKey.get(`${candidate.source}:${candidate.accountKey}`) ?? []}
                                targetPerson={targetPerson}
                                onClaim={onClaim}
                                onUnclaim={onUnclaim}
                                isMutating={isMutating}
                              />
                            ))}
                          </div>
                        ) : null}
                      </div>
                    ) : rowCount > 0 ? (
                      <p className="rounded-lg border border-dashed border-ink-950/10 px-3 py-3 text-center text-xs text-slate-500">
                        {needle ? '无匹配待认领账号' : '该平台暂无待认领账号'}
                      </p>
                    ) : null}

                    {/* 已认领：默认收起，点击小节标题展开 */}
                    {bucket.claimed.length > 0 ? (
                      <div className="rounded-xl border border-ink-950/[0.07] bg-ink-950/[0.02]">
                        <SectionToggle
                          label="已认领"
                          count={bucket.claimed.length}
                          expanded={claimedExpanded}
                          tone="claimed"
                          onToggle={() => toggleSet(setClaimedOpen, group.key)}
                        />
                        {claimedExpanded ? (
                          <div className="space-y-2 px-2.5 pb-2.5">
                            {bucket.claimed.map((candidate) => (
                              <ClaimRow
                                key={candidate.accountKey}
                                candidate={candidate}
                                claims={claimsByKey.get(`${candidate.source}:${candidate.accountKey}`) ?? []}
                                targetPerson={targetPerson}
                                onClaim={onClaim}
                                onUnclaim={onUnclaim}
                                isMutating={isMutating}
                              />
                            ))}
                          </div>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                ) : null}
              </div>
            );
          })}

          {data && data.warnings.some((warning) => warning.includes('不可用')) ? (
            <p className="flex items-center gap-2 text-[0.7rem] text-amber-700/80">
              <IconAlert width={13} height={13} />
              部分来源已降级为空，页面其余内容不受影响。
            </p>
          ) : null}
        </AsyncState>
      </div>
    </section>
  );
}