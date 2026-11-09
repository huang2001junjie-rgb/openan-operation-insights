import { useEffect, useMemo, useRef, useState } from 'react';
import { IconChevronDown, IconSearch } from '@/components/icons';
import { cn } from '@/lib/cn';
import type { PersonCandidatesData } from '@/types/contract';

/** 面板选中的实体：自然人优先；或某一来源下的具体账号（深链可编码进 URL） */
export type PersonSelection =
  | { kind: 'person'; personId: string }
  | { kind: 'account'; source: 'github' | 'confluence'; accountKey: string };

export function encodeSelection(selection: PersonSelection): string {
  return selection.kind === 'person'
    ? `person:${selection.personId}`
    : `${selection.source}:${selection.accountKey}`;
}

export function selectionOf(params: URLSearchParams): PersonSelection | null {
  const personId = params.get('person');
  if (personId) return { kind: 'person', personId };
  const account = params.get('account');
  if (account) {
    const source = params.get('acctSrc') === 'confluence' ? 'confluence' : 'github';
    return { kind: 'account', source, accountKey: account };
  }
  return null;
}

interface PickerOption {
  value: string;
  group: 'person' | 'github' | 'confluence';
  /** 主文案（展示名），参与搜索 */
  primary: string;
  /** 辅助徽标（归属 / 未认领 / 多认领 / bot / 双来源） */
  badges: string[];
  /** 搜索键：主文案 + 账号键（小写） */
  haystack: string;
}

function decodeOption(value: string): PersonSelection | null {
  const sep = value.indexOf(':');
  const head = value.slice(0, sep);
  const key = value.slice(sep + 1);
  if (head === 'person') return { kind: 'person', personId: key };
  if (head === 'github' || head === 'confluence') {
    return { kind: 'account', source: head, accountKey: key };
  }
  return null;
}

/** 当前选中项的展示文案（关闭态输入框只读显示）；候选未加载完成时为 null */
function selectionLabel(
  candidates: PersonCandidatesData | undefined,
  selection: PersonSelection,
): string {
  if (selection.kind === 'person') {
    const person = candidates?.persons.find((item) => item.personId === selection.personId);
    return person ? person.displayName : selection.personId;
  }
  const list =
    selection.source === 'github'
      ? candidates?.githubAccounts
      : candidates?.confluenceAccounts;
  const account = list?.find((item) => item.accountKey === selection.accountKey);
  return account ? (account.displayName ?? selection.accountKey) : selection.accountKey;
}

const GROUP_LABELS: Record<PickerOption['group'], string> = {
  person: '自然人',
  github: 'GitHub 账号（未认领/多认领）',
  confluence: 'Confluence 账号（未认领/多认领）',
};

const GROUP_ORDER: Array<PickerOption['group']> = ['person', 'github', 'confluence'];

/** 输入框与原生 Select 同款控件样式（`CONTROL_CLASSES` 同源语义，保持视觉一致） */
const CONTROL_CLASSES =
  'h-10 w-full rounded-xl border border-ink-950/10 bg-ink-950/[0.04] px-3 text-sm text-slate-100 transition ' +
  'placeholder:text-slate-500 hover:border-ink-950/20 hover:bg-ink-950/[0.06] focus:border-brand-400/60 focus:bg-ink-950/[0.07] ' +
  'focus:outline-none focus:ring-2 focus:ring-brand-500/25 disabled:cursor-not-allowed disabled:opacity-50';

/**
 * 个人模式实体选择器（ADR-0023）：原生 `<select>` 升级为**可搜索 combobox**。
 * 候选池与分组语义不变（自然人 / GitHub 账号 / Confluence 账号），URL 编码（person:/github:/confluence:）不变；
 * 搜索为纯前端过滤（按展示名 + 账号键子串匹配），无新增依赖。键盘：↑↓ 移动、Enter 选中、Esc 关闭。
 */
export function PersonEntityPicker({
  candidates,
  selection,
  onChange,
  isLoading,
}: {
  candidates: PersonCandidatesData | undefined;
  selection: PersonSelection | null;
  onChange: (selection: PersonSelection | null) => void;
  isLoading: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const rootRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listId = 'person-entity-listbox';

  const options = useMemo<PickerOption[]>(() => {
    const keyword = query.trim().toLowerCase();
    const match = (option: PickerOption) => !keyword || option.haystack.includes(keyword);
    return [
      ...(candidates?.persons ?? []).map(
        (person): PickerOption => ({
          value: `person:${person.personId}`,
          group: 'person',
          primary: person.displayName,
          badges: [
            ...(person.orgName ? [person.orgName] : []),
            person.github && person.confluence
              ? '双来源'
              : person.confluence
                ? 'Confluence'
                : '',
          ].filter(Boolean),
          haystack: `${person.displayName} ${person.personId}`.toLowerCase(),
        }),
      ),
      ...(candidates?.githubAccounts ?? []).map(
        (account): PickerOption => ({
          value: `github:${account.accountKey}`,
          group: 'github',
          primary: account.displayName ?? account.accountKey,
          badges: [
            account.isBot ? 'bot' : '',
            account.persons.length === 0
              ? '未认领'
              : account.persons.length > 1
                ? '多认领'
                : '',
          ].filter(Boolean),
          haystack: `${account.displayName ?? ''} ${account.accountKey}`.toLowerCase(),
        }),
      ),
      ...(candidates?.confluenceAccounts ?? []).map(
        (account): PickerOption => ({
          value: `confluence:${account.accountKey}`,
          group: 'confluence',
          primary: account.displayName ?? account.accountKey,
          badges: [
            account.persons.length === 0
              ? '未认领'
              : account.persons.length > 1
                ? '多认领'
                : '',
          ].filter(Boolean),
          haystack: `${account.displayName ?? ''} ${account.accountKey}`.toLowerCase(),
        }),
      ),
    ].filter(match);
  }, [candidates, query]);

  // 打开弹层时聚焦输入框；候选变化时收敛活动项，避免越界
  useEffect(() => {
    if (open) inputRef.current?.focus();
  }, [open]);

  useEffect(() => {
    setActiveIndex((index) => Math.min(index, Math.max(options.length - 1, 0)));
  }, [options.length]);

  // 点击弹层外关闭（自绘下拉的标准交互）
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpen(false);
        setQuery('');
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, [open]);

  const commit = (value: string) => {
    const next = decodeOption(value);
    if (next) onChange(next);
    setOpen(false);
    setQuery('');
  };

  const clearSelection = () => {
    onChange(null);
    setOpen(false);
    setQuery('');
  };

  const onKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (!open && (event.key === 'ArrowDown' || event.key === 'Enter')) {
      setOpen(true);
      return;
    }
    if (event.key === 'Escape') {
      setOpen(false);
      setQuery('');
      return;
    }
    if (options.length === 0) return;
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActiveIndex((index) => (index + 1) % options.length);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActiveIndex((index) => (index - 1 + options.length) % options.length);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      commit(options[activeIndex]?.value ?? '');
    }
  };

  const selectedValue = selection ? encodeSelection(selection) : '';
  const selectedText = selection ? selectionLabel(candidates, selection) : '';

  // 弹层按分组渲染：GROUP_ORDER 固定三段，组内无匹配则整组隐藏
  const groups = GROUP_ORDER.map((group) => ({
    group,
    options: options.filter((option) => option.group === group),
  })).filter(({ options: groupOptions }) => groupOptions.length > 0);

  return (
    <div ref={rootRef} className="relative min-w-0 flex-1">
      <span className="relative block">
        <input
          ref={inputRef}
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-label="搜索并选择自然人或账号"
          className={cn(CONTROL_CLASSES, 'pr-16 pl-9 cursor-pointer')}
          value={open ? query : selectedText}
          placeholder={isLoading ? '加载候选中…' : '搜索并选择自然人或账号…'}
          disabled={isLoading}
          onFocus={() => setOpen(true)}
          onChange={(event) => {
            setQuery(event.target.value);
            setOpen(true);
            setActiveIndex(0);
          }}
          onKeyDown={onKeyDown}
        />
        <IconSearch
          width={15}
          height={15}
          className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-500"
        />
        {selectedValue && !open ? (
          <button
            type="button"
            aria-label="清除选择"
            className="absolute right-8 top-1/2 -translate-y-1/2 text-slate-500 transition hover:text-slate-200"
            onClick={clearSelection}
          >
            ×
          </button>
        ) : null}
        <IconChevronDown
          width={15}
          height={15}
          className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-slate-400"
        />
      </span>

      {open ? (
        <div
          id={listId}
          role="listbox"
          aria-label="自然人或账号候选"
          className="absolute z-30 mt-2 max-h-80 w-full overflow-y-auto rounded-xl border border-ink-950/12 bg-white p-1.5 shadow-[0_18px_44px_-18px_rgba(15,23,42,0.45)]"
        >
          {groups.length === 0 ? (
            <p className="px-3 py-4 text-center text-xs text-slate-500">无匹配候选</p>
          ) : (
            groups.map(({ group, options: groupOptions }) => {
              const flatOffset = options.findIndex((option) => option.group === group);
              return (
                <div key={group}>
                  <p className="px-3 pb-1 pt-2 text-[0.66rem] font-semibold uppercase tracking-wider text-slate-400">
                    {GROUP_LABELS[group]}
                  </p>
                  {groupOptions.map((option, groupIndex) => {
                    const index = flatOffset + groupIndex;
                    const active = index === activeIndex;
                    return (
                      <button
                        key={option.value}
                        type="button"
                        role="option"
                        aria-selected={option.value === selectedValue}
                        onMouseEnter={() => setActiveIndex(index)}
                        onClick={() => commit(option.value)}
                        className={cn(
                          'flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-[0.82rem] transition-colors',
                          active ? 'bg-brand-500/10 text-slate-900' : 'text-slate-700',
                        )}
                      >
                        <span className="min-w-0 flex-1 truncate">{option.primary}</span>
                        {option.badges.map((badge) => (
                          <span
                            key={badge}
                            className="shrink-0 rounded-full border border-ink-950/10 bg-ink-950/[0.04] px-1.5 py-px text-[0.66rem] text-slate-500"
                          >
                            {badge}
                          </span>
                        ))}
                      </button>
                    );
                  })}
                </div>
              );
            })
          )}
        </div>
      ) : null}
    </div>
  );
}
