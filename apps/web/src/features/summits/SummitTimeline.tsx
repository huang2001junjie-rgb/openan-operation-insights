import type { CSSProperties } from 'react';
import { cn } from '@/lib/cn';
import { SummitNodeCard, type SummitVariant } from './SummitNodeCard';
import { showDaySpan, showMonthLabel, todayLabel } from './summit-display';
import type { SummitDetail } from '@/types/contract';

/**
 * 参展时间轴：所有展会按会期从早到晚排在一条轨道上。
 *
 * - 左栏是日期（年月 + 日跨度），轨道在日期与卡片之间；
 * - 已过去的展会节点是实心灰点，「今天」单独一个标记，未开始的展会节点是空心点，
 *   下一场是带脉冲的品牌色实心点——轨道本身就在说「时间走到哪了」；
 * - 点卡片就地展开详情（`SummitNodeCard` 负责），这里只管顺序与轨道。
 */

export interface SummitTimelineProps {
  /** 已按 startDate 升序排列 */
  summits: SummitDetail[];
  /** 已展开的展会 id；可以同时展开多场 */
  expandedIds: string[];
  onToggle: (id: string) => void;
  className?: string;
}

type Row =
  | { kind: 'summit'; summit: SummitDetail; variant: SummitVariant }
  | { kind: 'today' };

function buildRows(summits: SummitDetail[]): Row[] {
  const past = summits.filter((summit) => !summit.isUpcoming);
  const upcoming = summits.filter((summit) => summit.isUpcoming);
  const rows: Row[] = past.map((summit) => ({ kind: 'summit', summit, variant: 'past' }));
  rows.push({ kind: 'today' });
  upcoming.forEach((summit, index) => {
    rows.push({ kind: 'summit', summit, variant: index === 0 ? 'next' : 'future' });
  });
  return rows;
}

// 轨道画在卡片左边的空隙正中（移动端 12px / 桌面 16px），节点圆心与轨道对齐。
// 注意：页面底色是 ink-950（#eef1f6），轨道不能用 ink-950 叠透明度——那等于看不见。
const RAIL_CLASS = 'absolute w-px bg-slate-400/40';
const RAIL_LEFT = '-left-3 sm:-left-4';
const DOT_LEFT = {
  /** 6px 圆点（今天） */
  xs: '-left-[calc(0.75rem+3px)] sm:-left-[calc(1rem+3px)]',
  /** 10px 圆点（已参展 / 更远的未来） */
  md: '-left-[calc(0.75rem+5px)] sm:-left-[calc(1rem+5px)]',
  /** 12px 圆点（下一场） */
  lg: '-left-[calc(0.75rem+6px)] sm:-left-[calc(1rem+6px)]',
};

function Dot({ variant, active }: { variant: SummitVariant; active: boolean }) {
  // 节点圆心统一落在行内 32px 处，与轨道末段（h-8）严丝合缝
  const ring = active ? 'scale-125' : '';

  if (variant === 'next') {
    // 外层给固定尺寸，两个子元素都 inset-0 绝对定位——否则脉冲环会落在行框顶部、比实心点高 8px，
    // 看上去就是「两个圆点错位重合」
    return (
      <span className={cn('absolute top-[26px] h-3 w-3', DOT_LEFT.lg, ring)}>
        {/* 脉冲用空心环：实心圆叠在实心点上会被读成「两个圆点重合」 */}
        <span
          aria-hidden
          className="absolute inset-0 animate-pulse-ring rounded-full border border-brand-400/70"
        />
        <span aria-hidden className="absolute inset-0 rounded-full bg-brand-500 ring-4 ring-brand-500/15" />
      </span>
    );
  }

  return (
    <span
      aria-hidden
      className={cn(
        'absolute top-[27px] h-2.5 w-2.5 rounded-full transition-transform duration-300',
        DOT_LEFT.md,
        ring,
        variant === 'past' ? 'bg-slate-400' : 'border-2 border-brand-400 bg-ink-950',
      )}
    />
  );
}

export function SummitTimeline({ summits, expandedIds, onToggle, className }: SummitTimelineProps) {
  const rows = buildRows(summits);

  return (
    <ol className={cn('relative', className)}>
      {rows.map((row, index) => {
        const isLast = index === rows.length - 1;

        if (row.kind === 'today') {
          return (
            <li
              key="today"
              className="relative pl-6 sm:grid sm:grid-cols-[6.5rem_1fr] sm:gap-x-8 sm:pl-0"
            >
              <div className="hidden pt-1 text-right sm:block">
                <span className="numeric text-xs text-slate-500">{todayLabel()}</span>
              </div>
              <div className="relative py-3">
                <span aria-hidden className={cn(RAIL_CLASS, RAIL_LEFT, 'top-0 bottom-0')} />
                <span
                  aria-hidden
                  className={cn(
                    'absolute top-1/2 h-1.5 w-1.5 -translate-y-1/2 rounded-full bg-brand-500',
                    DOT_LEFT.xs,
                  )}
                />
                <span className="text-xs font-medium text-brand-600">今天</span>
              </div>
            </li>
          );
        }

        const { summit, variant } = row;
        const active = expandedIds.includes(summit.id);

        return (
          <li
            key={summit.id}
            style={{ '--d': `${index * 60}ms` } as CSSProperties}
            className="reveal relative pb-8 pl-6 last:pb-0 sm:grid sm:grid-cols-[6.5rem_1fr] sm:gap-x-8 sm:pl-0"
          >
            <div className="hidden pt-6 text-right sm:block">
              <p className="numeric text-sm font-semibold text-slate-100">
                {showMonthLabel(summit.startDate)}
              </p>
              <p className="numeric mt-0.5 text-xs text-slate-500">
                {showDaySpan(summit.startDate, summit.endDate)}
              </p>
            </div>

            <div className="relative">
              {/* 轨道：最后一行只画到自己的节点，不往下延伸 */}
              <span
                aria-hidden
                className={cn(RAIL_CLASS, RAIL_LEFT, isLast ? 'top-0 h-8' : 'top-0 bottom-0')}
              />
              <Dot variant={variant} active={active} />
              <SummitNodeCard
                summit={summit}
                variant={variant}
                expanded={active}
                onToggle={() => onToggle(summit.id)}
              />
            </div>
          </li>
        );
      })}
    </ol>
  );
}
