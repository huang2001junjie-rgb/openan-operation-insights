import { useEffect, useState } from 'react';
import { cn } from '@/lib/cn';

/** 每页条数可选项（ADR-0027 后续修订）：默认 10，运营反馈每页 20 太长 */
export const RANK_PAGE_SIZES = [5, 10, 20] as const;
export const DEFAULT_RANK_PAGE_SIZE = 10;

/**
 * 榜单分页状态：页码 1-based；`resetKey` 变化（换指标 / 换筛选 / 换数据）时回到第 1 页。
 * 每页条数是**卡内瞬时状态**（不进 URL，与页码一致）；改每页条数也回第 1 页——
 * 否则会停在一个在新页长下不存在的页码上。
 */
export function useRankPager(total: number, resetKey: unknown) {
  const [page, setPage] = useState(1);
  const [pageSize, setPageSizeState] = useState<number>(DEFAULT_RANK_PAGE_SIZE);
  const pageCount = Math.max(1, Math.ceil(total / pageSize));

  useEffect(() => {
    setPage(1);
  }, [resetKey]);

  // 数据变少导致当前页越界时夹回末页（不静默显示空页）
  const safePage = Math.min(page, pageCount);
  const start = (safePage - 1) * pageSize;
  return {
    page: safePage,
    pageCount,
    pageSize,
    setPage,
    setPageSize: (next: number) => {
      setPageSizeState(next);
      setPage(1);
    },
    slice: <T,>(items: readonly T[]): T[] => items.slice(start, start + pageSize),
  };
}

export interface RankPagerProps {
  page: number;
  pageCount: number;
  total: number;
  pageSize: number;
  onChange: (page: number) => void;
  onPageSizeChange: (pageSize: number) => void;
  className?: string;
}

/**
 * 榜单卡内分页条（ADR-0027）：只有一页时仍渲染**每页条数**选择器（页码部分隐藏）——
 * 单页时也允许调页长，否则「一共 8 条、每页 20」时用户没法把它调成每页 5 条。
 * 页码与页长都是卡内瞬时状态，不进 URL。
 */
export function RankPager({
  page,
  pageCount,
  total,
  pageSize,
  onChange,
  onPageSizeChange,
  className,
}: RankPagerProps) {
  const start = (page - 1) * pageSize + 1;
  const end = Math.min(total, page * pageSize);

  return (
    <nav
      className={cn('mt-3 flex flex-wrap items-center justify-between gap-2 text-[0.7rem] text-slate-400', className)}
      aria-label="榜单分页"
    >
      <span className="flex items-center gap-2">
        <span className="numeric">
          第 {start}–{end} 条 / 共 {total} 条
        </span>
        <span className="flex items-center gap-1" role="group" aria-label="每页条数">
          <span className="text-slate-500">每页</span>
          {RANK_PAGE_SIZES.map((size) => (
            <button
              key={size}
              type="button"
              aria-pressed={pageSize === size}
              onClick={() => onPageSizeChange(size)}
              className={cn(
                'numeric rounded-md border px-1.5 py-0.5 transition-colors duration-150 motion-reduce:transition-none',
                pageSize === size
                  ? 'border-brand-400/40 bg-brand-500/15 text-brand-700'
                  : 'border-ink-950/10 bg-ink-950/[0.04] text-slate-400 hover:bg-ink-950/[0.08] hover:text-slate-200',
              )}
            >
              {size}
            </button>
          ))}
        </span>
      </span>

      {pageCount > 1 ? (
        <span className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => onChange(page - 1)}
            disabled={page <= 1}
            className="rounded-lg border border-ink-950/10 bg-ink-950/[0.04] px-2 py-1 text-slate-300 transition-colors duration-150 hover:bg-ink-950/[0.08] disabled:cursor-not-allowed disabled:opacity-40 motion-reduce:transition-none"
          >
            上一页
          </button>
          <span className="numeric px-1">
            {page} / {pageCount}
          </span>
          <button
            type="button"
            onClick={() => onChange(page + 1)}
            disabled={page >= pageCount}
            className="rounded-lg border border-ink-950/10 bg-ink-950/[0.04] px-2 py-1 text-slate-300 transition-colors duration-150 hover:bg-ink-950/[0.08] disabled:cursor-not-allowed disabled:opacity-40 motion-reduce:transition-none"
          >
            下一页
          </button>
        </span>
      ) : null}
    </nav>
  );
}
