import { useEffect, useMemo, useRef, useState } from 'react';
import { cn } from '@/lib/cn';
import { IconChevronDown, IconSearch } from '@/components/icons';
import { initialsOf } from '@/lib/format';
import { usePopoverLayer } from './usePopoverLayer';

export interface MultiSelectOption {
  value: string;
  label: string;
  hint?: string;
  /**
   * 名称右侧的图标（组织 logo）：高度与文字行高一致（`h-4`），按原始宽高比缩放，
   * 故横版字标不会被压扁。加载失败 / 缺省时有首字母降级，保证各行文字仍然对齐。
   */
  iconUrl?: string;
}

export interface MultiSelectProps {
  options: MultiSelectOption[];
  value: string[];
  onChange: (value: string[]) => void;
  placeholder?: string;
  searchable?: boolean;
  /** 搜索框占位文案（默认「搜索组织」） */
  searchPlaceholder?: string;
  /** 提供后在下拉底部显示「全选」按钮（勾选全部选项） */
  onSelectAll?: () => void;
  className?: string;
}

/** 轻量多选下拉：按钮 + 浮层 + 搜索 + 复选框列表（无第三方依赖） */
export function MultiSelect({
  options,
  value,
  onChange,
  placeholder = '全部',
  searchable = true,
  searchPlaceholder = '搜索组织',
  onSelectAll,
  className,
}: MultiSelectProps) {
  const [open, setOpen] = useState(false);
  const [keyword, setKeyword] = useState('');
  const containerRef = useRef<HTMLDivElement | null>(null);
  usePopoverLayer(open, containerRef);

  useEffect(() => {
    if (!open) return;

    const onPointerDown = (event: MouseEvent) => {
      if (!containerRef.current?.contains(event.target as Node)) {
        setOpen(false);
      }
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

  const filtered = useMemo(() => {
    const kw = keyword.trim().toLowerCase();
    if (!kw) return options;
    return options.filter(
      (option) =>
        option.label.toLowerCase().includes(kw) ||
        Boolean(option.hint?.toLowerCase().includes(kw)),
    );
  }, [options, keyword]);

  const toggle = (optionValue: string) => {
    onChange(
      value.includes(optionValue)
        ? value.filter((item) => item !== optionValue)
        : [...value, optionValue],
    );
  };

  const selectedOption = value.length === 1 ? options.find((o) => o.value === value[0]) : undefined;
  const buttonLabel =
    value.length === 0 ? placeholder : value.length === 1 ? (selectedOption?.label ?? '1 项') : `已选 ${value.length} 项`;

  return (
    <div ref={containerRef} className={cn('relative', className)}>
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        aria-haspopup="listbox"
        className={cn(
          'flex h-10 w-full items-center justify-between gap-2 rounded-xl border px-3 text-sm transition',
          value.length > 0
            ? 'border-brand-400/40 bg-brand-500/[0.09] text-brand-800'
            : 'border-ink-950/10 bg-ink-950/[0.04] text-slate-300 hover:border-ink-950/20 hover:bg-ink-950/[0.06]',
        )}
      >
        <span className="flex min-w-0 items-center gap-2">
          <span className="truncate">{buttonLabel}</span>
          {selectedOption?.iconUrl ? <OptionLogo option={selectedOption} /> : null}
        </span>
        <span className="flex shrink-0 items-center gap-1.5">
          {value.length > 0 ? (
            <span
              role="button"
              tabIndex={0}
              onClick={(event) => {
                event.stopPropagation();
                onChange([]);
              }}
              onKeyDown={(event) => {
                if (event.key === 'Enter' || event.key === ' ') {
                  event.stopPropagation();
                  onChange([]);
                }
              }}
              className="rounded-md px-1 text-[0.68rem] text-slate-400 transition hover:bg-ink-950/10 hover:text-slate-100"
            >
              清除
            </span>
          ) : null}
          <IconChevronDown
            width={15}
            height={15}
            className={cn('text-slate-400 transition-transform duration-200', open && 'rotate-180')}
          />
        </span>
      </button>

      {open ? (
        <div
          role="listbox"
          className="animate-fade-in absolute z-30 mt-2 w-full min-w-[15rem] overflow-hidden rounded-xl border border-ink-950/10 bg-ink-850/95 shadow-[0_24px_48px_-20px_rgba(22,35,61,0.25)] backdrop-blur-xl"
        >
          {searchable ? (
            <div className="border-b border-ink-950/[0.07] p-2">
              <span className="relative block">
                <IconSearch
                  width={14}
                  height={14}
                  className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-500"
                />
                <input
                  autoFocus
                  value={keyword}
                  onChange={(event) => setKeyword(event.target.value)}
                  placeholder={searchPlaceholder}
                  className="h-8 w-full rounded-lg border border-ink-950/10 bg-ink-950/[0.04] pl-8 pr-2 text-xs text-slate-100 placeholder:text-slate-500 focus:border-brand-400/50 focus:outline-none"
                />
              </span>
            </div>
          ) : null}

          <ul className="max-h-64 overflow-y-auto py-1">
            {filtered.length === 0 ? (
              <li className="px-3 py-4 text-center text-xs text-slate-500">无匹配项</li>
            ) : (
              filtered.map((option) => {
                const checked = value.includes(option.value);
                return (
                  <li key={option.value}>
                    <button
                      type="button"
                      role="option"
                      aria-selected={checked}
                      onClick={() => toggle(option.value)}
                      className="flex w-full items-center gap-2.5 px-3 py-2 text-left text-xs transition hover:bg-ink-950/[0.05]"
                    >
                      <span
                        className={cn(
                          'flex h-4 w-4 shrink-0 items-center justify-center rounded border transition',
                          checked
                            ? 'border-brand-400 bg-brand-500 text-white'
                            : 'border-ink-950/20 bg-ink-950/[0.03]',
                        )}
                      >
                        {checked ? (
                          <svg viewBox="0 0 24 24" width={11} height={11} aria-hidden>
                            <path
                              d="m5 12.8 4.2 4.2L19 7.4"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth={3}
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            />
                          </svg>
                        ) : null}
                      </span>
                      <span className="min-w-0 flex-1 truncate text-slate-200">{option.label}</span>
                      {option.iconUrl ? <OptionLogo option={option} /> : null}
                      {option.hint ? (
                        <span className="shrink-0 text-[0.68rem] text-slate-500">{option.hint}</span>
                      ) : null}
                    </button>
                  </li>
                );
              })
            )}
          </ul>

          {onSelectAll ? (
            <div className="border-t border-ink-950/[0.07] p-1.5">
              <button
                type="button"
                onClick={onSelectAll}
                className="w-full rounded-lg px-3 py-1.5 text-left text-xs text-brand-600 transition hover:bg-ink-950/[0.06]"
              >
                全选
              </button>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

/**
 * 选项行内的组织 logo：高度钉死为文字行高（`h-4`），宽度按原始比例自适应并设上限，
 * 避免横版字标被压扁或挤占名称。图片缺失 / 加载失败时降级首字母小色块。
 */
export function OptionLogo({ option }: { option: MultiSelectOption }) {
  const [broken, setBroken] = useState(false);
  const url = option.iconUrl?.trim();

  useEffect(() => {
    setBroken(false);
  }, [url]);

  if (!url) return null;

  if (broken) {
    return (
      <span
        aria-hidden
        className="flex h-4 w-4 shrink-0 items-center justify-center rounded-[4px] bg-gradient-to-br from-brand-400/25 to-accent-400/20 text-[0.5rem] font-semibold leading-none text-brand-800"
      >
        {initialsOf(option.label, option.value)}
      </span>
    );
  }

  return (
    <img
      src={url}
      alt=""
      aria-hidden
      loading="lazy"
      decoding="async"
      className="h-4 w-auto max-w-[3rem] shrink-0 object-contain"
      onError={() => setBroken(true)}
    />
  );
}
