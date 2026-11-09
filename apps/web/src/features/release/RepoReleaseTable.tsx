import { useMemo, useState } from 'react';
import { Card, CardTitle } from '@/components/ui/Card';
import { AsyncState } from '@/components/ui/AsyncState';
import { SkeletonTable } from '@/components/ui/Skeleton';
import { SearchInput } from '@/components/ui/Field';
import { IconChevronDown, IconFile, IconTag } from '@/components/icons';
import { cn } from '@/lib/cn';
import { formatDateTime, formatNumber } from '@/lib/format';
import type { RepoReleaseRef, RepoReleaseSummary } from '@/types/contract';

type ReleaseSortKey = 'repoId' | 'releaseCount' | 'latestPublishedAt';

const SORTABLE_COLUMNS: Array<{ key: ReleaseSortKey; label: string; align?: 'right' }> = [
  { key: 'repoId', label: '组件' },
  { key: 'releaseCount', label: '发布次数', align: 'right' },
  { key: 'latestPublishedAt', label: '最近发布时间', align: 'right' },
];

/** 取仓库短名（owner/repo → repo），全名保留在 tooltip 与副标题 */
const shortName = (repoId: string) => repoId.split('/')[1] ?? repoId;
const ownerName = (repoId: string) => repoId.split('/')[0] ?? '';

const DAY_MS = 24 * 60 * 60 * 1000;
/** 距今天数（0 表示当天）——与后端 daysUntil 同为整日口径 */
const daysSince = (iso: string) => Math.max(0, Math.floor((Date.now() - Date.parse(iso)) / DAY_MS));

const valueOf = (row: RepoReleaseSummary, key: ReleaseSortKey): number | string => {
  if (key === 'repoId') return row.repoId.toLowerCase();
  if (key === 'releaseCount') return row.releaseCount;
  return Date.parse(row.latest.publishedAt);
};

/** 单条版本历史（ADR-0022）：name（≠tag 时居左）+ tag（code 样式，右侧对齐「最新版本」列）+ 发布时间 + 距今天数（右侧），点击跳 GitHub Release 页 */
function ReleaseHistoryItem({ release }: { release: RepoReleaseRef }) {
  const showName = release.name !== '' && release.name !== release.tag;
  return (
    <li>
      <a
        href={release.url}
        target="_blank"
        rel="noreferrer noopener"
        className="group flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg px-3 py-2 transition hover:bg-ink-950/[0.05]"
      >
        <span className="min-w-0 flex-1">
          {showName ? (
            <span className="block truncate text-sm text-slate-500" title={release.name}>
              {release.name}
            </span>
          ) : null}
        </span>
        <code className="shrink-0 rounded bg-ink-950/[0.06] px-1.5 py-0.5 text-sm text-brand-700">
          {release.tag}
        </code>
        <span className="numeric shrink-0 text-sm text-slate-500">
          {formatDateTime(release.publishedAt)} · {daysSince(release.publishedAt)} 天前
        </span>
      </a>
    </li>
  );
}

function sortReleaseRows(
  rows: RepoReleaseSummary[],
  key: ReleaseSortKey,
  direction: 'asc' | 'desc',
): RepoReleaseSummary[] {
  const factor = direction === 'asc' ? 1 : -1;
  return [...rows].sort((left, right) => {
    const a = valueOf(left, key);
    const b = valueOf(right, key);
    if (a === b) return left.repoId.localeCompare(right.repoId);
    return (typeof a === 'string' ? a.localeCompare(b as string) : (a as number) - (b as number)) * factor;
  });
}

export interface RepoReleaseTableProps {
  /** 仅含「有 Release」的组件（服务端已按最近发布倒序） */
  rows: RepoReleaseSummary[];
  /** 无 Release 的仓库全名（声明行展示口径分母） */
  reposWithoutReleases: string[];
  updatedAt?: string;
  isLoading: boolean;
  isError: boolean;
  error?: unknown;
  onRetry?: () => void;
}

/**
 * 组件发布明细（ADR-0019：github-releases.json 读时派生，不落盘；历史明细 ADR-0022）。
 * 仅列出有 GitHub Release 的组件；无 Release 仓库以表格下方声明行列出。
 * 「最新版本」按 publishedAt 最新取，tag 原样展示；点击组件名跳转该仓库 Releases 页。
 * 点击组件行（任意位置）行内展开/收起该组件全部版本历史（恒按发布时间倒序，最新在前）。
 */
export function RepoReleaseTable({
  rows,
  reposWithoutReleases,
  updatedAt,
  isLoading,
  isError,
  error,
  onRetry,
}: RepoReleaseTableProps) {
  const [sortKey, setSortKey] = useState<ReleaseSortKey>('latestPublishedAt');
  const [direction, setDirection] = useState<'asc' | 'desc'>('desc');
  const [keyword, setKeyword] = useState('');
  /** 行内展开的组件集合（ADR-0022：同屏可对比多组件，支持多展开） */
  const [expandedRepos, setExpandedRepos] = useState<ReadonlySet<string>>(() => new Set());

  const toggleExpanded = (repoId: string) => {
    setExpandedRepos((prev) => {
      const next = new Set(prev);
      if (next.has(repoId)) {
        next.delete(repoId);
      } else {
        next.add(repoId);
      }
      return next;
    });
  };

  const visibleRows = useMemo(() => {
    const kw = keyword.trim().toLowerCase();
    const filtered = kw ? rows.filter((row) => row.repoId.toLowerCase().includes(kw)) : rows;
    return sortReleaseRows(filtered, sortKey, direction);
  }, [rows, keyword, sortKey, direction]);

  const handleSort = (key: ReleaseSortKey) => {
    if (key === sortKey) {
      setDirection((prev) => (prev === 'asc' ? 'desc' : 'asc'));
      return;
    }
    setSortKey(key);
    setDirection(key === 'repoId' ? 'asc' : 'desc');
  };

  const totalReleaseCount = useMemo(
    () => visibleRows.reduce((sum, row) => sum + row.releaseCount, 0),
    [visibleRows],
  );

  return (
    <Card className="reveal" padded={false}>
      <div className="p-5 sm:p-6">
        <CardTitle
          title="组件发布明细"
          size="lg"
          description="仅列出有 GitHub Release 的组件；「最新版本」按发布时间取最新，tag 原样展示；点击任意行展开全部版本历史"
          icon={<IconTag width={16} height={16} />}
          action={
            <SearchInput
              value={keyword}
              onChange={(event) => setKeyword(event.target.value)}
              placeholder="搜索组件"
              className="h-9 w-40 sm:w-56"
            />
          }
        />
      </div>

      <div className="px-5 pb-5 sm:px-6 sm:pb-6">
        <AsyncState
          isLoading={isLoading}
          isError={isError}
          error={error}
          isEmpty={visibleRows.length === 0}
          onRetry={onRetry}
          compact
          emptyTitle={keyword ? '没有匹配的组件' : '暂无有 Release 的组件'}
          emptyHint={keyword ? '试试其他关键词。' : '需先运行一次 collect:github:full 采集 Releases。'}
          skeleton={<SkeletonTable rows={6} />}
        >
          <div className="overflow-x-auto rounded-xl border border-ink-950/[0.07]">
            <table className="data-table release-detail min-w-[820px]">
              <thead>
                <tr>
                  {SORTABLE_COLUMNS.map((column) => {
                    const active = column.key === sortKey;
                    return (
                      <th
                        key={column.key}
                        scope="col"
                        className={cn(column.align === 'right' && 'text-right')}
                      >
                        <button
                          type="button"
                          onClick={() => handleSort(column.key)}
                          className={cn(
                            'inline-flex items-center gap-1.5 transition-colors hover:text-slate-100',
                            column.align === 'right' && 'flex-row-reverse',
                            active && 'text-brand-700',
                          )}
                        >
                          {column.label}
                          <span
                            className={cn(
                              'text-[0.6rem] transition-opacity',
                              active ? 'opacity-100' : 'opacity-30',
                            )}
                          >
                            {active && direction === 'asc' ? '▲' : '▼'}
                          </span>
                        </button>
                      </th>
                    );
                  })}
                  <th className="text-right">最新版本</th>
                  <th className="text-right">距今天数</th>
                </tr>
              </thead>

              <tbody>
                {visibleRows.map((row) => {
                  const latest = row.latest;
                  const expanded = expandedRepos.has(row.repoId);
                  return [
                    <tr
                      key={row.repoId}
                      onClick={() => toggleExpanded(row.repoId)}
                      aria-expanded={expanded}
                      title="点击展开/收起全部版本历史"
                      className="cursor-pointer select-none"
                    >
                      <td>
                        <div className="flex items-center gap-2" title={row.repoId}>
                          <IconChevronDown
                            width={14}
                            height={14}
                            aria-hidden
                            className={cn('shrink-0 text-slate-500 transition-transform', expanded && 'rotate-180')}
                          />
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <a
                                href={`https://github.com/${row.repoId}/releases`}
                                target="_blank"
                                rel="noreferrer noopener"
                                onClick={(event) => event.stopPropagation()}
                                className="truncate font-medium text-slate-100 transition hover:text-brand-600"
                              >
                                {shortName(row.repoId)}
                              </a>
                            </div>
                            <span className="text-sm text-slate-500">{ownerName(row.repoId)}</span>
                          </div>
                        </div>
                      </td>
                      <td className="numeric text-right">{formatNumber(row.releaseCount)}</td>
                      <td className="numeric text-right">{formatDateTime(latest.publishedAt)}</td>
                      <td className="text-right">
                        <code className="rounded bg-ink-950/[0.06] px-1.5 py-0.5 text-sm text-brand-700">
                          {latest.tag}
                        </code>
                      </td>
                      <td className="numeric text-right">{daysSince(latest.publishedAt)} 天</td>
                    </tr>,
                    expanded ? (
                      <tr key={`${row.repoId}::history`} className="bg-ink-800/70">
                        <td colSpan={5} className="px-4 pb-4 pt-2">
                          <div>
                            <p className="mb-1 px-3 text-xs uppercase tracking-wider text-slate-500">
                              {row.repoId} · 全部版本（{row.releases.length} 次）
                            </p>
                            <ul className="divide-y divide-ink-950/[0.05]">
                              {row.releases.map((release) => (
                                <ReleaseHistoryItem key={`${release.tag}::${release.publishedAt}`} release={release} />
                              ))}
                            </ul>
                          </div>
                        </td>
                      </tr>
                    ) : null,
                  ];
                })}
              </tbody>

              <tfoot>
                <tr className="bg-ink-950/[0.02]">
                  <td className="px-4 py-3 text-lg font-semibold uppercase tracking-wider text-slate-400">
                    合计（当前视图）
                  </td>
                  <td className="numeric px-4 py-3 text-right font-semibold text-slate-100">
                    {formatNumber(totalReleaseCount)}
                  </td>
                  <td className="px-4 py-3 text-right text-sm text-slate-500">—</td>
                  <td className="px-4 py-3 text-right text-sm text-slate-500">—</td>
                  <td className="px-4 py-3 text-right text-sm text-slate-500">—</td>
                </tr>
              </tfoot>
            </table>
          </div>

          <p className="mt-3 text-sm leading-6 text-slate-500">
            <IconFile width={13} height={13} className="mr-1.5 inline-block shrink-0 align-[-2px]" />
            仅列出有 GitHub Release 的组件；
            {reposWithoutReleases.length > 0
              ? `其余 ${reposWithoutReleases.length} 个仓库暂无 Release：${reposWithoutReleases.join('、')}。`
              : '采集范围内仓库均有 Release。'}
            {updatedAt ? `数据更新于 ${formatDateTime(updatedAt)}。` : ''}
          </p>
        </AsyncState>
      </div>
    </Card>
  );
}
