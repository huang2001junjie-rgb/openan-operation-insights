import { IconChevronDown } from '@/components/icons';
import { cn } from '@/lib/cn';

export interface SectionToggleProps {
  label: string;
  count: number;
  expanded: boolean;
  /** pending = 待处理（amber）；claimed = 已完成（中性） */
  tone: 'pending' | 'claimed';
  onToggle: () => void;
}

/**
 * 可折叠小节标题：chevron + 标题 + 计数（待处理 amber / 已完成中性）。
 *
 * 候选池（自然人 ↔ 账号）与组织收纳（组织 ↔ 开发者）共用同一形态：
 * 「待办小节默认展开并保留 amber 大框，已完成小节默认收起」。
 */
export function SectionToggle({ label, count, expanded, tone, onToggle }: SectionToggleProps) {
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
        className={cn(
          'shrink-0 transition-transform duration-200',
          expanded ? '' : '-rotate-90',
          tone === 'pending' ? 'text-amber-600' : 'text-slate-400',
        )}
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
