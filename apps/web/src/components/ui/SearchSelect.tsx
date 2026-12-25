import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { cn } from '@/lib/cn';
import { IconChevronDown, IconSearch } from '@/components/icons';
import { usePopoverLayer } from './usePopoverLayer';

export interface SearchSelectOption {
  value: string;
  label: string;
  /** 名称右侧的次要信息（组织名 / 未认领 · bot 等），同时参与搜索匹配 */
  hint?: string;
}

export interface SearchSelectGroup {
  label: string;
  options: SearchSelectOption[];
}

export interface SearchSelectProps {
  groups: SearchSelectGroup[];
  value: string;
  onChange: (value: string) => void;
  /** 未选中时的占位文案 */
  placeholder?: string;
  searchPlaceholder?: string;
  /** 无匹配项时的文案 */
  emptyText?: string;
  /** 提供后在浮层底部显示「清除选择」（当前已选值时） */
  onClear?: () => void;
  disabled?: boolean;
  ariaLabel: string;
  className?: string;
  /**
   * 触发器尺寸：`md` 是既有默认（表单里的下拉）；`lg` 是**主入口**形态——
   * 更高的输入框、左侧放大镜、右侧快捷键提示，用在「搜索优先」的场合。
   */
  size?: 'md' | 'lg';
  /** 打开下拉的全局快捷键（单个字符，如 `/`）；输入框聚焦时不拦截 */
  hotkey?: string;
}

/**
 * 单选可搜索下拉（`<select>` 的搜索替身）：按钮 + 浮层 + 输入即过滤 + 分组列表。
 * 与 `MultiSelect` 同源配色与层级处理，但语义是**单选**——点中即提交并关闭。
 * 键盘：↑ / ↓ 移动高亮，Enter 选中，Esc 关闭（输入框自动聚焦，打开即可打字）。
 */
export function SearchSelect({
  groups,
  value,
  onChange,
  placeholder = '请选择',
  searchPlaceholder = '输入关键字搜索',
  emptyText = '无匹配项',
  onClear,
  disabled = false,
  ariaLabel,
  className,
  size = 'md',
  hotkey,
}: SearchSelectProps) {
  const [open, setOpen] = useState(false);
  const [keyword, setKeyword] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const baseId = useId();
  const listId = `${baseId}-listbox`;
  const optionId = (index: number) => `${baseId}-option-${index}`;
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
    // 空分组一律不渲染（无关键字时也要过滤）：范围内某一来源没有任何候选时，
    // 留一个只有组名的空标题只会让读者去找不存在的条目
    const nonEmpty = groups.filter((group) => group.options.length > 0);
    const kw = keyword.trim().toLowerCase();
    if (!kw) return nonEmpty;
    return nonEmpty
      .map((group) => ({
        label: group.label,
        options: group.options.filter(
          (option) =>
            option.label.toLowerCase().includes(kw) ||
            Boolean(option.hint?.toLowerCase().includes(kw)),
        ),
      }))
      .filter((group) => group.options.length > 0);
  }, [groups, keyword]);

  // 扁平化时带上下标，供键盘高亮 / aria-activedescendant 定位（分组只影响渲染层级）
  const rendered = useMemo(() => {
    let cursor = 0;
    return filtered.map((group) => ({
      label: group.label,
      items: group.options.map((option) => ({ option, index: cursor++ })),
    }));
  }, [filtered]);

  const flatCount = rendered.reduce((total, group) => total + group.items.length, 0);
  const highlighted = flatCount === 0 ? -1 : Math.min(activeIndex, flatCount - 1);

  const selected = useMemo(
    () => groups.flatMap((group) => group.options).find((option) => option.value === value),
    [groups, value],
  );

  useEffect(() => {
    setActiveIndex(0);
  }, [keyword]);

  /** 全局快捷键打开下拉：不在输入态时按 `/` 直接进入搜索（主入口形态用） */
  useEffect(() => {
    if (!hotkey) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== hotkey || event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))
      ) {
        return;
      }
      event.preventDefault();
      setKeyword('');
      setActiveIndex(0);
      setOpen(true);
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [hotkey]);

  useEffect(() => {
    if (!open) return;
    listRef.current
      ?.querySelector<HTMLElement>(`[data-index="${highlighted}"]`)
      ?.scrollIntoView({ block: 'nearest' });
  }, [highlighted, open]);

  const openMenu = () => {
    setKeyword('');
    setActiveIndex(0);
    setOpen(true);
  };

  const commit = (next: string) => {
    onChange(next);
    setKeyword('');
    setOpen(false);
  };

  const highlightedOption = useMemo(() => {
    if (highlighted < 0) return undefined;
    for (const group of rendered) {
      const hit = group.items.find((item) => item.index === highlighted);
      if (hit) return hit.option;
    }
    return undefined;
  }, [highlighted, rendered]);

  return (
    <div ref={containerRef} className={cn('relative', className)}>
      <button
        type="button"
        role="combobox"
        aria-label={ariaLabel}
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-controls={open ? listId : undefined}
        aria-autocomplete="list"
        disabled={disabled}
        onClick={() => (open ? setOpen(false) : openMenu())}
        className={cn(
          'flex w-full items-center gap-2 border text-left transition',
          size === 'lg' ? 'h-[52px] gap-3 rounded-2xl px-4 text-[0.95rem]' : 'h-10 rounded-xl px-3 text-sm',
          selected
            ? 'border-brand-400/40 bg-brand-500/[0.09] text-brand-800'
            : size === 'lg'
              ? 'border-ink-600 bg-ink-900 text-slate-300 shadow-card hover:border-brand-400/50'
              : 'border-ink-950/10 bg-ink-950/[0.04] text-slate-300 hover:border-ink-950/20 hover:bg-ink-950/[0.06]',
          disabled && 'cursor-not-allowed opacity-50',
        )}
      >
        {size === 'lg' ? (
          <IconSearch width={18} height={18} className="shrink-0 text-brand-500" />
        ) : null}
        <span className="truncate">{selected ? selected.label : placeholder}</span>
        {size === 'lg' && hotkey && !selected ? (
          <kbd className="ml-auto shrink-0 rounded-md border border-ink-600 bg-ink-850 px-1.5 py-0.5 font-sans text-[0.68rem] text-slate-500">
            {hotkey}
          </kbd>
        ) : null}
        <IconChevronDown
          width={15}
          height={15}
          className={cn(
            'shrink-0 text-slate-400 transition-transform duration-200',
            // 没有快捷键提示时由箭头自己把右侧撑满（有 kbd 时 kbd 已经 ml-auto）
            !(size === 'lg' && hotkey && !selected) && 'ml-auto',
            open && 'rotate-180',
          )}
        />
      </button>

      {open ? (
        <div
          className={cn(
            'animate-fade-in absolute z-30 mt-2 w-full min-w-[20rem] overflow-hidden rounded-xl border border-ink-950/10 bg-ink-850/95 shadow-[0_24px_48px_-20px_rgba(22,35,61,0.25)] backdrop-blur-xl',
            // 主入口形态的触发器是整行宽，浮层跟着铺满会显得空：限一个读得舒服的宽度
            size === 'lg' && 'max-w-[44rem]',
          )}
        >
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
                onKeyDown={(event) => {
                  if (event.key === 'ArrowDown') {
                    event.preventDefault();
                    if (flatCount > 0) setActiveIndex((prev) => Math.min(prev + 1, flatCount - 1));
                  } else if (event.key === 'ArrowUp') {
                    event.preventDefault();
                    if (flatCount > 0) setActiveIndex((prev) => Math.max(prev - 1, 0));
                  } else if (event.key === 'Enter') {
                    event.preventDefault();
                    if (highlightedOption) commit(highlightedOption.value);
                  }
                }}
                role="combobox"
                aria-label={searchPlaceholder}
                aria-expanded
                aria-controls={listId}
                aria-autocomplete="list"
                aria-activedescendant={highlighted >= 0 ? optionId(highlighted) : undefined}
                placeholder={searchPlaceholder}
                className="h-8 w-full rounded-lg border border-ink-950/10 bg-ink-950/[0.04] pl-8 pr-2 text-xs text-slate-100 placeholder:text-slate-500 focus:border-brand-400/50 focus:outline-none"
              />
            </span>
          </div>

          <div
            ref={listRef}
            id={listId}
            role="listbox"
            aria-label={ariaLabel}
            className="max-h-72 overflow-y-auto py-1"
          >
            {flatCount === 0 ? (
              <p className="px-3 py-4 text-center text-xs text-slate-500">{emptyText}</p>
            ) : (
              rendered.map((group) => (
                <div key={group.label} role="group" aria-label={group.label}>
                  <div className="px-3 pb-1 pt-2 text-[0.62rem] font-semibold uppercase tracking-wider text-slate-500">
                    {group.label}
                  </div>
                  {group.items.map(({ option, index }) => {
                    const isSelected = option.value === value;
                    return (
                      <button
                        key={option.value}
                        id={optionId(index)}
                        type="button"
                        role="option"
                        aria-selected={isSelected}
                        data-index={index}
                        onMouseEnter={() => setActiveIndex(index)}
                        onClick={() => commit(option.value)}
                        className={cn(
                          'flex w-full items-center gap-2.5 px-3 py-2 text-left text-xs transition',
                          index === highlighted ? 'bg-ink-950/[0.07]' : 'hover:bg-ink-950/[0.05]',
                        )}
                      >
                        <span
                          className={cn(
                            'flex h-4 w-4 shrink-0 items-center justify-center rounded-full border transition',
                            isSelected
                              ? 'border-brand-400 bg-brand-500 text-white'
                              : 'border-ink-950/20 bg-ink-950/[0.03]',
                          )}
                        >
                          {isSelected ? (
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
                        {option.hint ? (
                          <span className="shrink-0 text-[0.68rem] text-slate-500">{option.hint}</span>
                        ) : null}
                      </button>
                    );
                  })}
                </div>
              ))
            )}
          </div>

          {onClear && value ? (
            <div className="border-t border-ink-950/[0.07] p-1.5">
              <button
                type="button"
                onClick={() => {
                  onClear();
                  setKeyword('');
                  setOpen(false);
                }}
                className="w-full rounded-lg px-3 py-1.5 text-left text-xs text-slate-500 transition hover:bg-ink-950/[0.06] hover:text-slate-100"
              >
                清除选择
              </button>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}