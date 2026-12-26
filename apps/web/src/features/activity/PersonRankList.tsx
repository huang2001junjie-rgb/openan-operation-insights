import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { AsyncState } from '@/components/ui/AsyncState';
import { Skeleton } from '@/components/ui/Skeleton';
import { cn } from '@/lib/cn';
import { formatNumber, initialsOf } from '@/lib/format';
import type { Organization, PersonRankItem } from '@/types/contract';
import { ORG_UNATTRIBUTED, UNATTRIBUTED_LABEL } from './org-display';
import { rankEntries } from './ranking';
import { RankPager, useRankPager } from './RankPager';
import { withPersonModeTarget } from './person-mode-link';

/** 自然人圆形头像：avatarUrl 缺失或加载失败时降级为姓名首字母色块 */
function PersonAvatar({ src, name, fallbackId }: { src: string | null; name: string; fallbackId: string }) {
  const [broken, setBroken] = useState(false);
  const url = src?.trim();

  useEffect(() => {
    setBroken(false);
  }, [url]);

  const showImage = Boolean(url) && !broken;

  return (
    <span
      className={cn(
        'flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-full border text-[0.7rem] font-semibold tracking-wide',
        showImage
          ? 'border-ink-950/12 bg-ink-950/[0.05]'
          : 'border-brand-400/25 bg-gradient-to-br from-brand-400/30 to-accent-400/20 text-brand-800',
      )}
      title={name}
    >
      {showImage ? (
        <img
          src={url}
          alt={`${name} 的头像`}
          loading="lazy"
          decoding="async"
          className="h-full w-full object-cover"
          onError={() => setBroken(true)}
        />
      ) : (
        initialsOf(name, fallbackId)
      )}
    </span>
  );
}

export interface PersonRankListProps {
  /** 已按组织范围收窄的自然人矩阵（`/person-rank`） */
  persons?: PersonRankItem[];
  isLoading: boolean;
  isError: boolean;
  error?: unknown;
  onRetry?: () => void;
  /** 取值口径：GitHub 指标读 `github`，Confluence 指标读 `confluence` */
  valueOf: (item: PersonRankItem) => number;
  /** 当前指标键：换指标时回到第 1 页 */
  metricKey: string;
  /** 数值右侧单位 */
  unit: string;
  emptyTitle: string;
  emptyHint: string;
  /** 组织档案：解析组织 logo（缩小版）与展示名 */
  organizations: Organization[];
  /** personId → 该自然人名下账号名（GitHub 用 login、Confluence 用账号展示名）；来自 `/person-candidates` */
  accountNamesByPersonId?: Map<string, string[]>;
}

/**
 * 账号榜的**自然人维度**列表（ADR-0027 后续修订三 / 四）。
 *
 * 信息行**只有四项**、且在一行内：姓名 · 账号名 · 组织 · 组织 logo（缩小版）；其下是进度条。
 * 与账号维度同形态：分页、保留零值、竞争名次、点行跳个人视角看画像。
 * 口径差异（写在卡脚）：**只列已认领自然人**——未认领账号的贡献不归属任何自然人、bot 不计入；
 * 同一自然人名下多个账号**全并求和**（`repos` 取并集）。
 */
export function PersonRankList({
  persons,
  isLoading,
  isError,
  error,
  onRetry,
  valueOf,
  metricKey,
  unit,
  emptyTitle,
  emptyHint,
  organizations,
  accountNamesByPersonId,
}: PersonRankListProps) {
  const [, setSearchParams] = useSearchParams();

  const ranking = useMemo(
    () => rankEntries(persons ?? [], valueOf, (item) => item.personId),
    // `valueOf` 由父组件按 `metricKey` 构造：换指标等价于换 `metricKey`
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [persons, metricKey],
  );

  const logoByOrgId = useMemo(
    () => new Map(organizations.map((org) => [org.orgId, org.logoUrl])),
    [organizations],
  );

  const maxValue = ranking[0]?.value ?? 0;
  const pager = useRankPager(ranking.length, `${metricKey}:${ranking.length}`);
  const visible = pager.slice(ranking);

  return (
    <AsyncState
      isLoading={isLoading}
      isError={isError}
      error={error}
      isEmpty={ranking.length === 0}
      onRetry={onRetry}
      compact
      emptyTitle={emptyTitle}
      emptyHint={emptyHint}
      skeleton={
        <div className="space-y-3.5 pt-1">
          {Array.from({ length: 6 }).map((_, index) => (
            <div key={index} className="flex items-center gap-3">
              <Skeleton className="h-9 w-9 shrink-0 rounded-full" />
              <div className="flex-1 space-y-2">
                <Skeleton className="h-4" style={{ width: `${86 - index * 9}%` }} />
                <Skeleton className="h-1.5 rounded-full" style={{ width: `${68 - index * 9}%` }} />
              </div>
            </div>
          ))}
        </div>
      }
    >
      <ol className="space-y-1.5" aria-label="自然人贡献排行">
        {visible.map(({ item, value, rank, tieCount }) => {
          const isIndependent = item.effectiveOrgId === ORG_UNATTRIBUTED;
          const orgLabel = isIndependent ? UNATTRIBUTED_LABEL : (item.orgName ?? item.effectiveOrgId);
          const logoUrl = isIndependent ? undefined : logoByOrgId.get(item.effectiveOrgId);
          const accountNames = (accountNamesByPersonId?.get(item.personId) ?? []).join('、');
          const ratio = maxValue > 0 ? (value / maxValue) * 100 : 0;
          const isZero = value === 0;

          return (
            <li key={item.personId}>
              <button
                type="button"
                onClick={() =>
                  setSearchParams((prev) =>
                    withPersonModeTarget(prev, { kind: 'person', personId: item.personId }),
                  )
                }
                title={`查看 ${item.displayName} 的自然人画像`}
                className={cn(
                  'group flex w-full items-center gap-3 rounded-xl px-2 py-2 text-left transition-colors duration-200 hover:bg-ink-950/[0.045] motion-reduce:transition-none',
                  isZero && 'opacity-70',
                )}
              >
                <span
                  className={cn(
                    'numeric w-6 shrink-0 text-center text-xs font-semibold',
                    rank === 1
                      ? 'text-brand-700'
                      : rank <= 3
                        ? 'text-brand-600/80'
                        : 'text-slate-500',
                  )}
                  title={tieCount > 1 ? `与 ${tieCount} 人并列第 ${rank}` : `第 ${rank} 名`}
                >
                  {rank}
                </span>

                <PersonAvatar src={item.avatarUrl} name={item.displayName} fallbackId={item.personId} />

                <div className="min-w-0 flex-1">
                  {/* 信息行：姓名 · 账号名 · 组织 logo（缩小版）——只这三类，不换行；组织名不显示，只在 logo 的 title 里 */}
                  <div className="flex min-w-0 items-center gap-2 overflow-hidden whitespace-nowrap">
                    <span className="shrink-0 truncate text-[0.82rem] font-medium text-slate-100">
                      {item.displayName}
                    </span>
                    {accountNames ? (
                      <span
                        className="min-w-0 truncate text-[0.72rem] text-slate-400"
                        title={`名下账号：${accountNames}`}
                      >
                        {accountNames}
                      </span>
                    ) : null}
                    {logoUrl ? (
                      <img
                        src={logoUrl}
                        alt=""
                        aria-hidden="true"
                        title={orgLabel}
                        className="h-4 w-auto max-w-[3.5rem] shrink-0 object-contain"
                        onError={(event) => {
                          event.currentTarget.style.display = 'none';
                        }}
                      />
                    ) : null}
                  </div>

                  <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-ink-950/[0.06]">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-brand-600 to-brand-400 transition-[width] duration-700 ease-out group-hover:from-brand-500 group-hover:to-accent-400 motion-reduce:transition-none"
                      style={{ width: isZero ? '0%' : `${Math.max(ratio, 2)}%` }}
                    />
                  </div>
                </div>

                <div className="shrink-0 text-right">
                  <div
                    className={cn(
                      'numeric text-sm font-semibold',
                      isZero ? 'text-slate-500' : 'text-slate-50',
                    )}
                  >
                    {formatNumber(value)}
                  </div>
                  <div className="text-[0.66rem] text-slate-500">{unit}</div>
                </div>
              </button>
            </li>
          );
        })}
      </ol>

      <RankPager
        page={pager.page}
        pageCount={pager.pageCount}
        total={ranking.length}
        pageSize={pager.pageSize}
        onChange={pager.setPage}
        onPageSizeChange={pager.setPageSize}
      />
    </AsyncState>
  );
}
