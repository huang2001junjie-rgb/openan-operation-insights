import { useState } from 'react';
import { Link } from 'react-router-dom';
import { cn } from '@/lib/cn';
import { formatNumber } from '@/lib/format';
import type { PersonListItem } from '@/types/contract';

/**
 * 社区名册（单位点阵）：
 * - **一个点 = 一位自然人**，同尺寸、不排序造势——点阵只回答「有多少人、来自谁」，
 *   不回答「谁贡献多」（那是活跃度页榜单的事，别在首页制造第二套排名）；
 * - 按组织分簇，簇内点数即该组织投入人数；组织名与人数在簇头，点击看名单；
 * - 点的颜色只标**组织**（5 档低饱和色循环），未归属用中性灰；
 * - 悬停 / 聚焦时右上角读出「姓名 · 组织 · 已认领账号数」，点击进入个人画像；
 * - 无照片：自然人档案本身不带头像（`persons.json` 无 `avatarUrl`），
 *   硬凑头像会让一半格子是裂图，故统一用纯色点。
 */

export interface RosterGroup {
  /** `null` = 未归属任何组织 */
  orgId: string | null;
  name: string;
  persons: PersonListItem[];
}

const GROUP_TINTS = [
  'bg-brand-600',
  'bg-accent-500',
  'bg-violet-500',
  'bg-brand-400',
  'bg-accent-400',
];

function tintOf(index: number, orgId: string | null): string {
  return orgId === null ? 'bg-slate-400' : GROUP_TINTS[index % GROUP_TINTS.length];
}

export function PersonUnitChart({
  groups,
  onOpenOrg,
}: {
  groups: RosterGroup[];
  onOpenOrg?: (orgId: string, name: string) => void;
}) {
  const [hovered, setHovered] = useState<{ person: PersonListItem; orgName: string } | null>(null);

  if (groups.length === 0) return null;

  return (
    <div>
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="text-xs font-semibold text-slate-300">社区名册</h2>
        <p className="truncate text-[0.7rem] text-slate-500" aria-live="polite">
          {hovered ? (
            <>
              <span className="font-medium text-slate-200">{hovered.person.displayName}</span>
              <span className="mx-1.5">·</span>
              {hovered.orgName}
              <span className="mx-1.5">·</span>
              已认领 {hovered.person.claimCount} 个账号
            </>
          ) : (
            '一个点 = 一位自然人 · 悬停看是谁，点击看画像'
          )}
        </p>
      </div>

      <div className="mt-3 flex flex-wrap items-start gap-x-8 gap-y-5">
        {groups.map((group, index) => {
          const tint = tintOf(index, group.orgId);
          const clickable = Boolean(onOpenOrg) && group.orgId !== null;
          return (
            <div key={group.orgId ?? '__unassigned__'} className="min-w-0">
              {clickable ? (
                <button
                  type="button"
                  onClick={() => onOpenOrg?.(group.orgId as string, group.name)}
                  className="group inline-flex max-w-full items-baseline gap-1.5 text-left text-xs text-slate-400 transition-colors hover:text-brand-600"
                >
                  <span className={cn('h-2 w-2 shrink-0 rounded-[2px]', tint)} aria-hidden />
                  <span className="truncate">{group.name}</span>
                  <span className="numeric font-semibold text-slate-300">
                    {formatNumber(group.persons.length)}
                  </span>
                </button>
              ) : (
                <p className="inline-flex max-w-full items-baseline gap-1.5 text-xs text-slate-400">
                  <span className={cn('h-2 w-2 shrink-0 rounded-[2px]', tint)} aria-hidden />
                  <span className="truncate">{group.name}</span>
                  <span className="numeric font-semibold text-slate-300">
                    {formatNumber(group.persons.length)}
                  </span>
                </p>
              )}

              <div className="mt-2 flex flex-wrap gap-1.5">
                {group.persons.map((person) => (
                  <Link
                    key={person.personId}
                    to={`/activity?mode=person&person=${encodeURIComponent(person.personId)}`}
                    title={`${person.displayName}（${group.name}）`}
                    aria-label={`${person.displayName}，${group.name}，查看个人画像`}
                    onMouseEnter={() => setHovered({ person, orgName: group.name })}
                    onMouseLeave={() => setHovered(null)}
                    onFocus={() => setHovered({ person, orgName: group.name })}
                    onBlur={() => setHovered(null)}
                    className={cn(
                      'h-4 w-4 rounded-[4px] transition-transform duration-150 hover:scale-125 focus-visible:scale-125',
                      tint,
                    )}
                  />
                ))}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
