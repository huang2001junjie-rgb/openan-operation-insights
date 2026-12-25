import { useEffect, useMemo, useRef, useState } from 'react';
import { IconCheck, IconChevronDown, IconFilter, IconSearch, IconX } from '@/components/icons';
import { OptionLogo } from '@/components/ui/MultiSelect';
import { usePopoverLayer } from '@/components/ui/usePopoverLayer';
import { cn } from '@/lib/cn';
import type { Organization } from '@/types/contract';

export interface OrgFilterSelectProps {
  /** 组织档案展示视图（伪组织已显示为 individual） */
  organizations: Organization[];
  /** 每个组织的人数与未认领账号数（候选 / 榜单口径）；候选未到位时传 null */
  orgCounts: Map<string, { persons: number; unclaimed: number }> | null;
  /** 当前筛选组织（URL `?org=`）；null ≡ 全部组织 */
  value: string | null;
  onChange: (orgId: string | null) => void;
  className?: string;
}

/**
 * 左侧的组织筛选器：单选、可搜索、带人数。
 *
 * 与右侧搜索框**并排成一对**：左边决定「在谁里面找」，右边只负责「找谁」。
 * 触发器只放组织名、不放 logo——多数组织 logo 本身是字标（ZTE / AIS / GSMA…），
 * logo + 名称并排会被读成重复；logo 留在列表里做识别用。
 */
export function OrgFilterSelect({
  organizations,
  orgCounts,
  value,
  onChange,
  className,
}: OrgFilterSelectProps) {
  const [open, setOpen] = useState(false);
  const [keyword, setKeyword] = useState('');
  const containerRef = useRef<HTMLDivElement | null>(null);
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

  const selected = organizations.find((org) => org.orgId === value) ?? null;
  const selectedCounts = value ? (orgCounts?.get(value) ?? null) : null;

  const filtered = useMemo(() => {
    const kw = keyword.trim().toLowerCase();
    if (!kw) return organizations;
    return organizations.filter((org) => org.name.toLowerCase().includes(kw));
  }, [organizations, keyword]);

  const commit = (nextOrgId: string | null) => {
    onChange(nextOrgId);
    setKeyword('');
    setOpen(false);
  };

  return (
    <div ref={containerRef} className={cn('relative', className)}>
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((prev) => !prev)}
        className={cn(
          'flex h-14 w-full items-center gap-2 rounded-2xl border bg-ink-900 px-4 text-left shadow-card transition',
          open ? 'border-brand-400/50' : 'border-ink-600 hover:border-brand-400/40',
        )}
      >
        <IconFilter width={16} height={16} aria-hidden className="shrink-0 text-slate-400" />
        <span className="shrink-0 text-xs text-slate-500">组织</span>
        <span
          className={cn(
            'min-w-0 flex-1 truncate text-[0.95rem]',
            selected ? 'font-medium text-slate-100' : 'text-slate-300',
          )}
          title={selected?.name}
        >
          {selected?.name ?? '全部组织'}
        </span>
        {selected && selectedCounts ? (
          <span className="shrink-0 text-[0.68rem] text-slate-500">
            <span className="numeric">{selectedCounts.persons}</span> 人
            {selectedCounts.unclaimed > 0 ? (
              <>
                {' · '}
                <span className="numeric">{selectedCounts.unclaimed}</span> 未认领
              </>
            ) : null}
          </span>
        ) : null}
        {selected ? (
          <span
            role="button"
            tabIndex={0}
            aria-label={`清除组织筛选 ${selected.name}`}
            onClick={(event) => {
              event.stopPropagation();
              onChange(null);
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.stopPropagation();
                onChange(null);
              }
            }}
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-slate-400 transition hover:bg-ink-950/10 hover:text-slate-100"
          >
            <IconX width={15} height={15} aria-hidden />
          </span>
        ) : null}
        <IconChevronDown
          width={15}
          height={15}
          aria-hidden
          className={cn('shrink-0 text-slate-400 transition-transform duration-200', open && 'rotate-180')}
        />
      </button>

      {open ? (
        <div className="animate-fade-in absolute left-0 z-30 mt-2 w-full min-w-[17rem] overflow-hidden rounded-xl border border-ink-950/10 bg-ink-850/95 shadow-[0_24px_48px_-20px_rgba(22,35,61,0.25)] backdrop-blur-xl">
          <div className="border-b border-ink-950/[0.07] p-2">
            <span className="relative block">
              <IconSearch
                width={14}
                height={14}
                aria-hidden
                className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-500"
              />
              <input
                autoFocus
                value={keyword}
                onChange={(event) => setKeyword(event.target.value)}
                placeholder="搜索组织"
                aria-label="搜索组织"
                className="h-8 w-full rounded-lg border border-ink-950/10 bg-ink-950/[0.04] pl-8 pr-2 text-xs text-slate-100 placeholder:text-slate-500 focus:border-brand-400/50 focus:outline-none"
              />
            </span>
          </div>

          <ul role="listbox" aria-label="组织" className="max-h-72 overflow-y-auto py-1">
            {filtered.length === 0 ? (
              <li className="px-3 py-4 text-center text-xs text-slate-500">无匹配项</li>
            ) : (
              filtered.map((org) => {
                const isSelected = org.orgId === value;
                const counts = orgCounts?.get(org.orgId) ?? null;
                return (
                  <li key={org.orgId}>
                    <button
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      onClick={() => commit(org.orgId)}
                      className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs transition hover:bg-ink-950/[0.05]"
                    >
                      <OptionLogo
                        option={{ value: org.orgId, label: org.name, iconUrl: org.logoUrl }}
                      />
                      <span className="min-w-0 flex-1 truncate text-slate-200">{org.name}</span>
                      {counts ? (
                        <span className="shrink-0 text-[0.68rem] text-slate-500">
                          <span className="numeric">{counts.persons}</span> 人
                          {counts.unclaimed > 0 ? (
                            <>
                              {' · '}
                              <span className="numeric">{counts.unclaimed}</span> 个未认领账号
                            </>
                          ) : null}
                        </span>
                      ) : null}
                      {isSelected ? (
                        <IconCheck
                          width={13}
                          height={13}
                          aria-hidden
                          className="shrink-0 text-brand-600"
                        />
                      ) : null}
                    </button>
                  </li>
                );
              })
            )}
          </ul>

          {value ? (
            <div className="border-t border-ink-950/[0.07] p-1.5">
              <button
                type="button"
                onClick={() => commit(null)}
                className="w-full rounded-lg px-3 py-1.5 text-left text-xs text-slate-500 transition hover:bg-ink-950/[0.06] hover:text-slate-100"
              >
                全部组织
              </button>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
