import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { IconArrowRight, IconSearch, IconX } from '@/components/icons';
import { PersonAvatar } from '@/features/identity/PersonAvatar';
import { formatNumber } from '@/lib/format';
import type { PersonListItem } from '@/types/contract';

/** 名单超过该人数时显示搜索框（华为等组织有几十位自然人，纯滚动找人不现实） */
const SEARCH_THRESHOLD = 6;

export interface OrgMembersDrawerProps {
  open: boolean;
  /** 组织展示名；抽屉标题用 */
  orgName: string;
  /** 归属该组织的全部自然人（`Person.orgId === orgId`），已按展示名升序 */
  members: PersonListItem[];
  onClose: () => void;
}

/**
 * 组织「投入人数」抽屉（只读）：
 * - 列出归属该组织的全部**自然人**（不是平台账号——同一自然人可名下多个 GitHub / Confluence 账号）；
 * - 每行可跳到活跃度页个人视角看跨来源画像（`/activity?mode=person&person=<personId>`）；
 * - 首页只读，不提供改名 / 调整归属 / 解除认领（那些写操作只在身份匹配控制台）。
 */
export function OrgMembersDrawer({ open, orgName, members, onClose }: OrgMembersDrawerProps) {
  const [keyword, setKeyword] = useState('');
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    setKeyword('');
    closeRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const filtered = useMemo(() => {
    const kw = keyword.trim().toLowerCase();
    if (!kw) return members;
    return members.filter((person) =>
      `${person.displayName} ${person.personId}`.toLowerCase().includes(kw),
    );
  }, [members, keyword]);

  if (!open) return null;

  const showSearch = members.length > SEARCH_THRESHOLD;

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div
        className="absolute inset-0 bg-ink-950/70 backdrop-blur-sm animate-fade-in"
        onClick={onClose}
        aria-hidden
      />
      <aside
        role="dialog"
        aria-modal="true"
        aria-label={`${orgName} 投入人员`}
        className="glass-card relative flex h-full w-full max-w-md flex-col overflow-hidden rounded-l-2xl rounded-r-none animate-fade-in"
      >
        <header className="flex items-start gap-3 border-b border-ink-950/[0.07] p-5">
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-base font-semibold text-slate-50">{orgName}</h2>
            <p className="mt-1 text-xs text-slate-500">
              投入人数 <span className="numeric font-semibold text-slate-300">{formatNumber(members.length)}</span> 人
              <span className="ml-1.5">· 归属该组织的自然人</span>
            </p>
          </div>
          <button
            ref={closeRef}
            type="button"
            aria-label="关闭"
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 transition hover:bg-ink-950/[0.06] hover:text-slate-50"
          >
            <IconX width={16} height={16} />
          </button>
        </header>

        {showSearch ? (
          <div className="border-b border-ink-950/[0.07] px-5 py-3">
            <span className="relative block">
              <IconSearch
                width={14}
                height={14}
                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-500"
              />
              <input
                autoFocus
                value={keyword}
                onChange={(event) => setKeyword(event.target.value)}
                placeholder="搜索姓名"
                aria-label="搜索姓名"
                className="h-9 w-full rounded-xl border border-ink-950/10 bg-ink-950/[0.04] pl-9 pr-3 text-sm text-slate-100 placeholder:text-slate-500 focus:border-brand-400/50 focus:outline-none"
              />
            </span>
          </div>
        ) : null}

        <div className="min-h-0 flex-1 overflow-y-auto p-5">
          {filtered.length === 0 ? (
            <p className="rounded-xl border border-dashed border-ink-950/10 px-3 py-8 text-center text-xs text-slate-500">
              {members.length === 0
                ? '该组织还没有归属的自然人。在身份匹配控制台把自然人归属到该组织后，这里会列出全部人员。'
                : '没有匹配该姓名的自然人。'}
            </p>
          ) : (
            <ul className="space-y-2">
              {filtered.map((person) => (
                <li key={person.personId}>
                  <Link
                    to={`/activity?mode=person&person=${encodeURIComponent(person.personId)}`}
                    onClick={onClose}
                    className="group flex items-center gap-3 rounded-xl border border-ink-950/[0.07] bg-ink-950/[0.02] px-3 py-2.5 transition hover:border-brand-400/40 hover:bg-brand-500/[0.04]"
                  >
                    <PersonAvatar name={person.displayName} src={person.avatarUrl} fallbackId={person.personId} size="sm" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm text-slate-100">{person.displayName}</span>
                      <span className="mt-0.5 block truncate text-[0.7rem] text-slate-500">
                        已认领 {person.claimCount} 个账号
                      </span>
                    </span>
                    <span className="inline-flex shrink-0 items-center gap-1 text-xs text-slate-500 transition group-hover:text-brand-600">
                      查看画像
                      <IconArrowRight width={13} height={13} />
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>

        <footer className="border-t border-ink-950/[0.07] px-5 py-4">
          <p className="text-[0.7rem] leading-relaxed text-slate-500">
            口径：按自然人计数——同一人在 GitHub 与 Confluence 的多个账号只算 1 人；与卡片上的「贡献人数」（平台账号去重数）不是同一口径。
          </p>
        </footer>
      </aside>
    </div>
  );
}
