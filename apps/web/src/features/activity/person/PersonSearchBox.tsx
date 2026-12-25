import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { IconConfluence, IconGithub, IconSearch, IconX } from '@/components/icons';
import { usePopoverLayer } from '@/components/ui/usePopoverLayer';
import { cn } from '@/lib/cn';
import { initialsOf } from '@/lib/format';
import type { PersonCandidatesData } from '@/types/contract';
import type { PersonSelection } from './PersonEntityPicker';

/** 一条结果行：自然人，或某个来源下的账号（组织已由左侧筛选器决定，不在这里出现） */
type Row =
  | { kind: 'person'; personId: string; name: string; avatarUrl: string | null; hint?: string }
  | {
      kind: 'account';
      source: 'github' | 'confluence';
      accountKey: string;
      name: string;
      avatarUrl: string | null;
      hint?: string;
    };

interface Group {
  label: string;
  rows: Row[];
}

export interface PersonSearchBoxProps {
  /** 已按左侧组织筛选收窄的候选池（自然人 + 未认领账号）；未选筛选时即全量候选 */
  candidates: PersonCandidatesData | undefined;
  selection: PersonSelection | null;
  onSelectionChange: (next: PersonSelection | null) => void;
  /** 已选实体的展示名（token 文案） */
  selectionName: string | null;
  isLoading: boolean;
  /** 左侧筛选的组织名；null ≡ 全部组织 */
  scopeOrgName: string | null;
  /** 清空左侧筛选（无结果提示里的动作） */
  onClearScope: () => void;
  /** 打开并聚焦输入框的全局快捷键（个人视角用 `/`） */
  hotkey?: string;
}

/**
 * 右侧搜索框：**只在左侧筛选的结果里找**（组织不作为结果出现——那是左边的事）。
 *
 * - 已选的人是框里的 token（带 `×`）；
 * - 输入框为空时按 **Backspace** 逐级回退：先取消已选的人，没有已选的人时再清空左侧组织筛选；
 * - 没有结果时说明**为什么没有**并给出下一步：范围内无匹配 → 提示「清空筛选，在全部组织中搜索」，
 *   范围内本来就没有候选 → 提示清空筛选。
 */
export function PersonSearchBox({
  candidates,
  selection,
  onSelectionChange,
  selectionName,
  isLoading,
  scopeOrgName,
  onClearScope,
  hotkey,
}: PersonSearchBoxProps) {
  const [open, setOpen] = useState(false);
  const [keyword, setKeyword] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const baseId = useId();
  const listId = `${baseId}-listbox`;
  const optionId = (index: number) => `${baseId}-option-${index}`;
  usePopoverLayer(open, containerRef);

  useEffect(() => {
    if (!open) return;

    const onPointerDown = (event: MouseEvent) => {
      if (!containerRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setOpen(false);
      inputRef.current?.blur();
    };

    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  /** 全局快捷键打开并聚焦输入框；输入态不拦截 */
  useEffect(() => {
    if (!hotkey) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== hotkey || event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (target && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))) {
        return;
      }
      event.preventDefault();
      setKeyword('');
      setActiveIndex(0);
      setOpen(true);
      inputRef.current?.focus();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [hotkey]);

  const groups = useMemo<Group[]>(() => {
    const kw = keyword.trim().toLowerCase();
    /** 只匹配名字：组织名不参与匹配（组织由左侧筛选器负责，避免两条「按组织找」的路径） */
    const matches = (name: string | null | undefined) =>
      !kw || Boolean(name?.toLowerCase().includes(kw));

    const personRows: Row[] = (candidates?.persons ?? [])
      .filter((person) => matches(person.displayName))
      .map((person) => {
        const coverage =
          person.github && person.confluence
            ? '双来源'
            : person.confluence
              ? 'Confluence'
              : 'GitHub';
        return {
          kind: 'person' as const,
          personId: person.personId,
          name: person.displayName,
          avatarUrl: person.avatarUrl,
          // 没选筛选时带上组织名帮助区分；选了筛选时组织已由左边给定，不再重复
          hint: scopeOrgName ? coverage : [person.orgName ?? 'individual', coverage].join(' · '),
        };
      });

    const accountRows: Row[] = [
      ...(candidates?.githubAccounts ?? []),
      ...(candidates?.confluenceAccounts ?? []),
    ]
      .filter((account) => matches(account.displayName ?? account.accountKey))
      .map((account) => ({
        kind: 'account' as const,
        source: account.source,
        accountKey: account.accountKey,
        name: account.displayName ?? account.accountKey,
        avatarUrl: account.avatarUrl,
        hint:
          [
            account.isBot ? 'bot' : '',
            account.persons.length === 0 ? '未认领' : account.persons.length > 1 ? '多认领' : '',
          ]
            .filter(Boolean)
            .join(' · ') || undefined,
      }));

    const list: Group[] = [];
    if (personRows.length > 0) list.push({ label: '自然人', rows: personRows });
    if (accountRows.length > 0) {
      list.push({ label: scopeOrgName ? '未认领账号' : '账号', rows: accountRows });
    }
    return list;
  }, [candidates, keyword, scopeOrgName]);

  /** 扁平化带下标，供键盘高亮 / aria-activedescendant 定位（分组只影响渲染层级） */
  const rendered = useMemo(() => {
    let cursor = 0;
    return groups.map((group) => ({
      label: group.label,
      items: group.rows.map((row) => ({ row, index: cursor++ })),
    }));
  }, [groups]);

  const flatCount = rendered.reduce((total, group) => total + group.items.length, 0);
  const highlighted = flatCount === 0 ? -1 : Math.min(activeIndex, flatCount - 1);

  useEffect(() => {
    setActiveIndex(0);
  }, [keyword]);

  useEffect(() => {
    if (!open) return;
    listRef.current
      ?.querySelector<HTMLElement>(`[data-index="${highlighted}"]`)
      ?.scrollIntoView({ block: 'nearest' });
  }, [highlighted, open]);

  const commit = (row: Row) => {
    onSelectionChange(
      row.kind === 'person'
        ? { kind: 'person', personId: row.personId }
        : { kind: 'account', source: row.source, accountKey: row.accountKey },
    );
    setKeyword('');
    setOpen(false);
  };

  const trimmed = keyword.trim();
  const empty = isLoading
    ? { title: '加载候选中…' }
    : trimmed
      ? {
          title: scopeOrgName
            ? `在 ${scopeOrgName} 内没有匹配「${trimmed}」`
            : `没有匹配「${trimmed}」`,
          hint: scopeOrgName ? '试试清空左侧筛选，在全部组织中再搜一次。' : '换个关键词，或确认名字拼写。',
          action: scopeOrgName ? '清空筛选，在全部组织中搜索' : undefined,
        }
      : {
          title: scopeOrgName
            ? `${scopeOrgName} 下没有可搜的自然人或未认领账号`
            : '候选池里没有可搜的条目',
          hint: scopeOrgName
            ? '这个组织还没有已认领且有贡献的自然人，也没有未认领账号。'
            : undefined,
          action: scopeOrgName ? '清空筛选' : undefined,
        };

  return (
    <div ref={containerRef} className="relative">
      {/* 触发器即输入框：token 与输入同处一行，窄屏允许换行 */}
      <div
        onClick={() => inputRef.current?.focus()}
        className={cn(
          'flex min-h-[56px] w-full flex-wrap items-center gap-2 rounded-2xl border bg-ink-900 px-4 py-2 shadow-card transition',
          open ? 'border-brand-400/50' : 'border-ink-600 hover:border-brand-400/40',
        )}
      >
        <IconSearch width={18} height={18} aria-hidden className="shrink-0 text-brand-500" />

        {selection && selectionName ? (
          <span className="inline-flex max-w-full items-center gap-1 rounded-full border border-ink-950/10 bg-ink-950/[0.05] py-1 pl-2.5 pr-1 text-xs text-slate-200">
            <span className="truncate font-medium" title={selectionName}>
              {selectionName}
            </span>
            <button
              type="button"
              aria-label={`清除选择 ${selectionName}`}
              onClick={() => onSelectionChange(null)}
              className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full transition hover:bg-ink-950/10"
            >
              <IconX width={11} height={11} aria-hidden />
            </button>
          </span>
        ) : null}

        <input
          ref={inputRef}
          value={keyword}
          role="combobox"
          aria-label="搜索姓名或账号"
          aria-expanded={open}
          aria-controls={open ? listId : undefined}
          aria-autocomplete="list"
          aria-activedescendant={highlighted >= 0 ? optionId(highlighted) : undefined}
          placeholder={
            isLoading
              ? '加载候选中…'
              : scopeOrgName
                ? `在 ${scopeOrgName} 内搜姓名 / 账号`
                : '搜姓名 / 账号'
          }
          onFocus={() => setOpen(true)}
          onChange={(event) => {
            setKeyword(event.target.value);
            setOpen(true);
          }}
          onKeyDown={(event) => {
            if (event.key === 'ArrowDown') {
              event.preventDefault();
              setOpen(true);
              if (flatCount > 0) setActiveIndex((prev) => Math.min(prev + 1, flatCount - 1));
            } else if (event.key === 'ArrowUp') {
              event.preventDefault();
              if (flatCount > 0) setActiveIndex((prev) => Math.max(prev - 1, 0));
            } else if (event.key === 'Enter') {
              if (!open || highlighted < 0) return;
              event.preventDefault();
              const hit = rendered
                .flatMap((group) => group.items)
                .find((item) => item.index === highlighted);
              if (hit) commit(hit.row);
            } else if (event.key === 'Backspace' && keyword === '') {
              // 逐级回退：先取消已选的人，没有已选的人时再清空左侧组织筛选
              if (selection) {
                event.preventDefault();
                onSelectionChange(null);
              } else if (scopeOrgName) {
                event.preventDefault();
                onClearScope();
              }
            }
          }}
          className="min-w-[8rem] flex-1 bg-transparent text-[0.95rem] text-slate-100 outline-none placeholder:text-slate-500"
        />

        {hotkey && !keyword ? (
          <kbd className="shrink-0 rounded-md border border-ink-600 bg-ink-850 px-1.5 py-0.5 font-sans text-[0.68rem] text-slate-500">
            {hotkey}
          </kbd>
        ) : null}
      </div>

      {open ? (
        <div className="animate-fade-in absolute z-30 mt-2 w-full max-w-[44rem] overflow-hidden rounded-xl border border-ink-950/10 bg-ink-850/95 shadow-[0_24px_48px_-20px_rgba(22,35,61,0.25)] backdrop-blur-xl">
          <div
            ref={listRef}
            id={listId}
            role="listbox"
            aria-label="搜索结果"
            className="max-h-80 overflow-y-auto py-1"
          >
            {flatCount === 0 ? (
              <div className="px-3 py-5 text-center">
                <p className="text-xs text-slate-300">{empty.title}</p>
                {empty.hint ? (
                  <p className="mt-1 text-[0.7rem] leading-relaxed text-slate-500">{empty.hint}</p>
                ) : null}
                {empty.action ? (
                  <button
                    type="button"
                    onClick={() => {
                      onClearScope();
                      inputRef.current?.focus();
                    }}
                    className="mt-2.5 inline-flex items-center rounded-lg border border-ink-950/12 bg-ink-950/[0.04] px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:border-ink-950/25 hover:bg-ink-950/[0.08]"
                  >
                    {empty.action}
                  </button>
                ) : null}
              </div>
            ) : (
              rendered.map((group) => (
                <div key={group.label} role="group" aria-label={group.label}>
                  <div className="px-3 pb-1 pt-2 text-[0.68rem] font-medium text-slate-500">
                    {group.label}
                  </div>
                  {group.items.map(({ row, index }) => (
                    <button
                      key={rowKey(row)}
                      id={optionId(index)}
                      type="button"
                      role="option"
                      aria-selected={isSelected(row, selection)}
                      data-index={index}
                      onMouseEnter={() => setActiveIndex(index)}
                      onClick={() => commit(row)}
                      className={cn(
                        'flex w-full items-center gap-2.5 px-3 py-2 text-left text-xs transition',
                        index === highlighted ? 'bg-ink-950/[0.07]' : 'hover:bg-ink-950/[0.05]',
                      )}
                    >
                      <RowAvatar src={row.avatarUrl} name={row.name} />
                      <span className="min-w-0 flex-1 truncate text-slate-200">{row.name}</span>
                      {row.kind === 'account' ? (
                        <AccountSourceIcon source={row.source} />
                      ) : null}
                      {row.hint ? (
                        <span className="shrink-0 text-[0.68rem] text-slate-500">{row.hint}</span>
                      ) : null}
                    </button>
                  ))}
                </div>
              ))
            )}
          </div>

          {selection ? (
            <div className="border-t border-ink-950/[0.07] p-1.5">
              <button
                type="button"
                onClick={() => {
                  onSelectionChange(null);
                  setKeyword('');
                  setOpen(false);
                }}
                className="rounded-lg px-3 py-1.5 text-left text-xs text-slate-500 transition hover:bg-ink-950/[0.06] hover:text-slate-100"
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

function rowKey(row: Row): string {
  return row.kind === 'person' ? `person:${row.personId}` : `${row.source}:${row.accountKey}`;
}

function isSelected(row: Row, selection: PersonSelection | null): boolean {
  if (!selection) return false;
  if (row.kind === 'person') {
    return selection.kind === 'person' && selection.personId === row.personId;
  }
  return (
    selection.kind === 'account' &&
    selection.source === row.source &&
    selection.accountKey === row.accountKey
  );
}

function AccountSourceIcon({ source }: { source: 'github' | 'confluence' }) {
  const Icon = source === 'github' ? IconGithub : IconConfluence;
  return <Icon width={13} height={13} aria-hidden className="shrink-0 text-slate-400" />;
}

/** 24px 圆形头像：缺失 / 加载失败降级为姓名首字母（与榜单卡同款降级） */
function RowAvatar({ src, name }: { src: string | null; name: string }) {
  const [broken, setBroken] = useState(false);
  const url = src?.trim();

  useEffect(() => {
    setBroken(false);
  }, [url]);

  const showImage = Boolean(url) && !broken;

  return (
    <span
      className={cn(
        'flex h-6 w-6 shrink-0 items-center justify-center overflow-hidden rounded-full border text-[0.6rem] font-semibold',
        showImage
          ? 'border-ink-950/12 bg-ink-950/[0.05]'
          : 'border-brand-400/25 bg-gradient-to-br from-brand-400/30 to-accent-400/20 text-brand-800',
      )}
    >
      {showImage ? (
        <img
          src={url}
          alt=""
          aria-hidden
          loading="lazy"
          decoding="async"
          className="h-full w-full object-cover"
          onError={() => setBroken(true)}
        />
      ) : (
        initialsOf(name, name)
      )}
    </span>
  );
}
