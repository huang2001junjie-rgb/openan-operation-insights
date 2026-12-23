import type { ReactNode } from 'react';
import { IconConfluence, IconGithub } from '@/components/icons';
import { cn } from '@/lib/cn';

/** 活跃来源：GitHub 代码协作 / Confluence 成果文档（见 02 文档 §4.1/§4.2） */
export type ActivitySource = 'github' | 'confluence';

/** 视角模式（ADR-0020）：组织（默认）/ 个人 */
export type ActivityMode = 'org' | 'person';

const MODE_OPTIONS: Array<{ value: ActivityMode; label: string }> = [
  { value: 'org', label: '组织视角' },
  { value: 'person', label: '个人视角' },
];

const SOURCE_OPTIONS: Array<{
  value: ActivitySource;
  label: string;
  icon: typeof IconGithub;
}> = [
  { value: 'github', label: 'GitHub 协作', icon: IconGithub },
  { value: 'confluence', label: 'Confluence 成果', icon: IconConfluence },
];

export interface ActivityViewSpineProps {
  mode: ActivityMode;
  onModeChange: (mode: ActivityMode) => void;
  source: ActivitySource;
  onSourceChange: (source: ActivitySource) => void;
  /**
   * 个人视角选中**单个账号**时来源由账号类型决定：chips 展示该来源但不可切
   * （账号下钻只看得到自己那一侧，切来源没有意义）。
   */
  lockedSource?: ActivitySource | null;
  className?: string;
}

/**
 * 视图脊：把「视角 × 来源」两个正交维度放进**一行**，用尺寸与位置编码层级——
 * 左侧视角是大号文字 tab（主），右侧来源是带图标的小 chip（从）。
 *
 * 取代原先上下两条同款 `Segmented`（两者长得一样，读者分不出谁是主谁是从）。
 * 两个维度仍各自写 URL（`?mode=` / `?source=`），由页面负责，本组件只渲染。
 */
export function ActivityViewSpine({
  mode,
  onModeChange,
  source,
  onSourceChange,
  lockedSource = null,
  className,
}: ActivityViewSpineProps) {
  const activeSource = lockedSource ?? source;

  return (
    <div
      className={cn(
        'flex flex-wrap items-end justify-between gap-x-6 gap-y-3 border-b border-ink-950/[0.08]',
        className,
      )}
    >
      <div role="tablist" aria-label="视角" className="flex items-end gap-7">
        {MODE_OPTIONS.map((option) => {
          const active = option.value === mode;
          return (
            <button
              key={option.value}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => onModeChange(option.value)}
              className={cn(
                'relative -mb-px border-b-2 pb-3 font-display text-xl font-semibold tracking-tight transition-colors',
                active
                  ? 'border-brand-500 text-slate-50'
                  : 'border-transparent text-slate-500 hover:text-slate-300',
              )}
            >
              {option.label}
            </button>
          );
        })}
      </div>

      <div className="flex items-center gap-2 pb-2.5">
        <span className="text-xs text-slate-500">来源</span>
        {SOURCE_OPTIONS.map((option) => {
          const Icon = option.icon;
          const active = option.value === activeSource;
          return (
            <button
              key={option.value}
              type="button"
              aria-pressed={active}
              disabled={Boolean(lockedSource)}
              title={
                lockedSource
                  ? '已选中单个账号：来源由账号类型决定，先清除选择才能切换'
                  : undefined
              }
              onClick={() => onSourceChange(option.value)}
              className={cn(
                'inline-flex h-9 items-center gap-2 rounded-full border px-3.5 text-[0.8rem] font-medium transition',
                active
                  ? option.value === 'github'
                    ? 'border-slate-100 bg-slate-100 text-white'
                    : 'border-brand-500 bg-brand-500 text-white'
                  : 'border-ink-950/12 bg-ink-900 text-slate-300 hover:border-ink-950/25 hover:text-slate-100',
                lockedSource && 'cursor-not-allowed opacity-70',
              )}
            >
              <Icon width={15} height={15} />
              {option.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

export interface ActivityViewSummaryProps {
  /** 路径，如「组织视角 · GitHub 协作」 */
  path: string;
  /** 一句话结论，如「5 家组织有提交 · 合计 3,686 次提交」；加载中时留空 */
  headline?: string;
  /** 右侧的时间口径说明（区间 / 全量），口径必须与数字成对读出（ADR-0018） */
  basis?: ReactNode;
  className?: string;
}

/** 视图摘要：脊下的一行，回答「我在看什么、这是什么口径」 */
export function ActivityViewSummary({ path, headline, basis, className }: ActivityViewSummaryProps) {
  return (
    <p className={cn('flex flex-wrap items-baseline gap-x-3 gap-y-1 text-[0.8rem] text-slate-400', className)}>
      <span className="font-semibold text-slate-100">{path}</span>
      {headline ? (
        <>
          <span aria-hidden className="text-slate-600">
            —
          </span>
          <span>{headline}</span>
        </>
      ) : null}
      {basis ? <span className="text-xs text-slate-500 sm:ml-auto">{basis}</span> : null}
    </p>
  );
}
