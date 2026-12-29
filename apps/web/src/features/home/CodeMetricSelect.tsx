import { useEffect, useRef, useState } from 'react';
import { IconCheck, IconChevronDown } from '@/components/icons';
import { usePopoverLayer } from '@/components/ui/usePopoverLayer';
import { cn } from '@/lib/cn';

/** 「代码」这一格的可选口径：提交数（commit）与代码变更量（新增 + 删除行数） */
export type CodeMetric = 'commits' | 'lines';

export const CODE_METRICS: Array<{ value: CodeMetric; label: string; unit: string; hint: string }> = [
  {
    value: 'commits',
    label: '提交数',
    unit: '次提交',
    hint: '已合并 PR 内的提交总数（github.commits）',
  },
  {
    value: 'lines',
    label: '代码变更量',
    unit: '行',
    hint: '已合并 PR 的新增 + 删除行数之和（累计流水，非代码存量；github.linesChanged）',
  },
];

export function codeMetricOf(value: CodeMetric) {
  return CODE_METRICS.find((metric) => metric.value === value) ?? CODE_METRICS[0];
}

/**
 * 口径下拉（只有两项，故不做搜索 / 多选）：
 * 触发器本身就是这一格的标签——「标签」与「口径」是同一件事，分成两行写反而要多读一次。
 * 选项里带单位与口径说明，避免用户切完不知道数字换了什么。
 */
export function CodeMetricSelect({
  value,
  onChange,
}: {
  value: CodeMetric;
  onChange: (value: CodeMetric) => void;
}) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  usePopoverLayer(open, containerRef);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      if (!containerRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const current = codeMetricOf(value);

  return (
    <div ref={containerRef} className="relative inline-block">
      {/* 触发器要看起来像控件：有边框、有底色，用户才知道这里能点（纯文本 + 箭头太容易被当成标签） */}
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`代码口径：${current.label}（点击切换提交数 / 代码变更量）`}
        title="点击切换口径：提交数 / 代码变更量"
        onClick={() => setOpen((prev) => !prev)}
        className={cn(
          'inline-flex items-center gap-1.5 rounded-lg border bg-white px-2.5 py-1 text-xs font-medium shadow-[0_1px_2px_rgba(22,35,61,0.06)] transition-colors sm:text-sm',
          'border-ink-950/20 text-slate-400',
          'hover:border-brand-400/70 hover:bg-brand-50 hover:text-brand-600',
          open && 'border-brand-500/70 bg-brand-50 text-brand-700',
        )}
      >
        {current.label}
        <IconChevronDown
          width={13}
          height={13}
          className={cn('shrink-0 transition-transform duration-150', open && 'rotate-180')}
        />
      </button>

      {open ? (
        <ul
          role="listbox"
          aria-label="代码口径"
          className="animate-fade-in absolute left-0 z-30 mt-1.5 w-56 overflow-hidden rounded-xl border border-ink-950/10 bg-ink-850/95 p-1 shadow-[0_24px_48px_-20px_rgba(22,35,61,0.25)] backdrop-blur-xl"
        >
          {CODE_METRICS.map((metric) => {
            const selected = metric.value === value;
            return (
              <li key={metric.value}>
                <button
                  type="button"
                  role="option"
                  aria-selected={selected}
                  onClick={() => {
                    onChange(metric.value);
                    setOpen(false);
                  }}
                  className="flex w-full items-start gap-2 rounded-lg px-2.5 py-2 text-left transition hover:bg-ink-950/[0.05]"
                >
                  <IconCheck
                    width={13}
                    height={13}
                    className={cn('mt-0.5 shrink-0', selected ? 'text-brand-600' : 'text-transparent')}
                  />
                  <span className="min-w-0">
                    <span className="block text-xs font-medium text-slate-200">
                      {metric.label}
                      <span className="ml-1 font-normal text-slate-500">{metric.unit}</span>
                    </span>
                    <span className="mt-0.5 block text-[0.68rem] leading-snug text-slate-500">
                      {metric.hint}
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      ) : null}
    </div>
  );
}
