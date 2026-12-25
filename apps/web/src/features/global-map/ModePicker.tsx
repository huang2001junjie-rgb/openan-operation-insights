import { useEffect, useRef, useState, type ComponentType, type CSSProperties } from 'react';
import { cn } from '@/lib/cn';
import { IconChevronDown } from '@/components/icons';
import type { MapMode } from './GlobalWorldMap';

export interface ModePickerOption {
  value: MapMode;
  label: string;
  /** 当前视图的条目数 */
  count: number;
  /** 量词（家 / 个 / 场） */
  unit: string;
  /** 视图主色，与地图标点、国家索引色条一致 */
  color: string;
  icon: ComponentType<{ width?: number; height?: number; style?: CSSProperties }>;
}

export interface ModePickerProps {
  options: ModePickerOption[];
  value: MapMode;
  onChange: (value: MapMode) => void;
  className?: string;
}

/**
 * 图版左上角的视图选择器：按钮 = 当前视图（图标 + 名称 + 条目数 + 量词），
 * 点开后下拉三个视图。替代原先页头的分段控件，把切换收进地图图版本身。
 */
export function ModePicker({ options, value, onChange, className }: ModePickerProps) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const active = options.find((option) => option.value === value) ?? options[0];
  const ActiveIcon = active.icon;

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

  return (
    <div ref={containerRef} className={cn('relative', className)}>
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((prev) => !prev)}
        className="flex items-center gap-2.5 rounded-xl px-2 py-1.5 text-left transition-colors hover:bg-ink-950/[0.04]"
      >
        <ActiveIcon width={20} height={20} style={{ color: active.color }} />
        <span className="text-base font-semibold text-slate-100">{active.label}</span>
        <span className="numeric text-sm text-slate-500">
          {active.count} {active.unit}
        </span>
        <IconChevronDown
          width={15}
          height={15}
          className={cn('ml-0.5 text-slate-400 transition-transform duration-200', open && 'rotate-180')}
        />
      </button>

      {open ? (
        <ul
          role="listbox"
          aria-label="地图视图"
          className="animate-fade-in absolute left-0 top-full z-30 mt-1.5 w-56 overflow-hidden rounded-xl border border-ink-600 bg-white py-1 shadow-[0_20px_40px_-24px_rgba(22,35,61,0.28)]"
        >
          {options.map((option) => {
            const OptionIcon = option.icon;
            const selected = option.value === value;
            return (
              <li key={option.value}>
                <button
                  type="button"
                  role="option"
                  aria-selected={selected}
                  onClick={() => {
                    onChange(option.value);
                    setOpen(false);
                  }}
                  className={cn(
                    'flex w-full items-center gap-2.5 px-3 py-2 text-left text-sm transition-colors',
                    selected ? 'bg-ink-950/[0.05] text-slate-50' : 'text-slate-300 hover:bg-ink-950/[0.04]',
                  )}
                >
                  <OptionIcon width={16} height={16} style={{ color: option.color }} />
                  <span className="font-medium">{option.label}</span>
                  <span className="numeric ml-auto text-xs text-slate-500">
                    {option.count} {option.unit}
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