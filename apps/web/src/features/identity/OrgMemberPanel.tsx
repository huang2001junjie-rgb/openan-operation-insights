import { useEffect, useMemo, useState, type Dispatch, type SetStateAction } from 'react';
import { Badge } from '@/components/ui/Badge';
import { Button, SearchInput } from '@/components/ui/Field';
import { AsyncState } from '@/components/ui/AsyncState';
import { EmptyState } from '@/components/ui/States';
import { SkeletonList } from '@/components/ui/Skeleton';
import { IconCheck, IconMinus, IconPlus, IconUsers } from '@/components/icons';
import { cn } from '@/lib/cn';
import type { OrgRosterEntry, PersonListItem } from '@/types/contract';
import { PersonAvatar } from './PersonAvatar';
import { SectionToggle } from './SectionToggle';

export interface OrgMemberPanelProps {
  entry?: OrgRosterEntry;
  persons: PersonListItem[];
  orgNameById: Map<string, string>;
  isLoading: boolean;
  isError: boolean;
  error?: unknown;
  onRetry: () => void;
  onAssign: (personId: string) => void;
  onRemove: (personId: string) => void;
  onBulkAssign: (personIds: string[]) => void;
  isMutating: boolean;
}

interface OrgMemberRowProps {
  person: PersonListItem;
  orgLabel: string | null;
  /** 待收纳行才带勾选框；已收纳行不可批量重收纳 */
  selectable: boolean;
  checked: boolean;
  onToggle?: (personId: string) => void;
  /** 是否已归属**当前选中组织**：是则展示「已收纳」徽标 + 移出，否则给「收纳 / 转入」 */
  inThisOrg: boolean;
  actionDisabled: boolean;
  onRemove: (personId: string) => void;
  onAssign: (personId: string) => void;
}

/**
 * 单条自然人：与「自然人 ↔ 账号」的 `ClaimRow` 同形（头像 + 姓名 + 徽标 + 右侧动作）。
 * 待收纳行在 `ClaimRow` 基础上多一个勾选框，以保留批量收纳能力。
 */
function OrgMemberRow({
  person,
  orgLabel,
  selectable,
  checked,
  onToggle,
  inThisOrg,
  actionDisabled,
  onRemove,
  onAssign,
}: OrgMemberRowProps) {
  // 已归属任何组织（含他组织）→ 行卡片用「已完成」浅底；未归属 → 更淡的待处理底
  const assigned = Boolean(person.orgId);
  return (
    <div
      className={cn(
        'flex items-center gap-3 rounded-xl border px-3 py-2.5 transition-colors duration-200',
        assigned
          ? 'border-ink-950/[0.07] bg-ink-950/[0.025]'
          : 'border-ink-950/[0.07] bg-ink-950/[0.015]',
        checked && 'border-brand-400/40 bg-brand-500/[0.07]',
      )}
    >
      {selectable ? (
        <input
          type="checkbox"
          checked={checked}
          aria-label={`选择 ${person.displayName}`}
          onChange={() => onToggle?.(person.personId)}
          className="h-4 w-4 shrink-0 cursor-pointer accent-brand-500"
        />
      ) : null}
      <PersonAvatar name={person.displayName} size="sm" />
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm text-slate-100">{person.displayName}</p>
        <div className="mt-1 flex flex-wrap items-center gap-1.5">
          {orgLabel ? <Badge tone="neutral">{orgLabel}</Badge> : <Badge tone="neutral">未归属</Badge>}
          {person.claimCount > 0 ? <Badge tone="brand">已认领 {person.claimCount}</Badge> : null}
        </div>
      </div>
      {inThisOrg ? (
        <>
          <Badge tone="accent" className="shrink-0">
            <IconCheck width={12} height={12} />
            已收纳
          </Badge>
          <Button
            variant="ghost"
            className="h-8 shrink-0 px-3 text-xs"
            disabled={actionDisabled}
            onClick={() => onRemove(person.personId)}
          >
            <IconMinus width={14} height={14} />
            移出
          </Button>
        </>
      ) : (
        <Button
          variant="ghost"
          className="h-8 shrink-0 px-3 text-xs"
          disabled={actionDisabled}
          title={orgLabel ? `从「${orgLabel}」转入当前组织` : `收纳进当前组织`}
          onClick={() => onAssign(person.personId)}
        >
          <IconPlus width={14} height={14} />
          {orgLabel ? '转入' : '收纳'}
        </Button>
      )}
    </div>
  );
}

/**
 * 组织模式 · 右栏：把开发者（自然人）收纳进所选组织 / 移出，支持批量。
 *
 * 与「自然人 ↔ 账号」候选池同构（v1.62）：
 * - 两节按**自然人自身**是否已有归属切分（不是「相对所选组织」）：
 *   **待收纳** = `Person.orgId` 为空的自然人，默认展开并以 amber 大框框起（黄色 = 待处理的专属语义）；
 *   **已收纳** = 已归属任何组织的自然人，默认自动收起，标题始终带计数。
 * - 已收纳行内：归属所选组织 → 「已收纳」+ 移出；归属他组织 → 「转入」当前组织。
 * - 搜索关键词非空时两节强制展开，避免命中结果藏在收起的「已收纳」里被误判为无匹配。
 */

/**
 * 组织模式 · 右栏：把开发者（自然人）收纳进所选组织 / 移出，支持批量。
 *
 * 与「自然人 ↔ 账号」候选池同构（v1.62）：
 * - **待收纳**默认展开，amber 大框整体框起（黄色 = 待处理的专属语义）；
 * - **已收纳**默认自动收起，标题始终带计数，点击小节标题才展开；
 * - 搜索关键词非空时两节强制展开，避免命中结果藏在收起的「已收纳」里被误判为无匹配。
 */
export function OrgMemberPanel({
  entry,
  persons,
  orgNameById,
  isLoading,
  isError,
  error,
  onRetry,
  onAssign,
  onRemove,
  onBulkAssign,
  isMutating,
}: OrgMemberPanelProps) {
  const [keyword, setKeyword] = useState('');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  /** 待收纳小节默认展开，这里记「被用户收起」 */
  const [pendingClosed, setPendingClosed] = useState(false);
  /** 已收纳小节默认收起，这里记「被用户展开」 */
  const [storedOpen, setStoredOpen] = useState(false);

  const filtered = useMemo(() => {
    const needle = keyword.trim().toLowerCase();
    if (!needle) return persons;
    return persons.filter(
      (person) =>
        person.displayName.toLowerCase().includes(needle) ||
        person.personId.toLowerCase().includes(needle),
    );
  }, [persons, keyword]);

  const toggle = (personId: string) => {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(personId)) next.delete(personId);
      else next.add(personId);
      return next;
    });
  };

  const clearSelection = () => setSelected(new Set());

  const toggleBool = (setter: Dispatch<SetStateAction<boolean>>) => setter((value) => !value);

  /** 切换组织时回到默认形态：待收纳展开、已收纳收起，并清空上一组织的勾选 */
  const entryOrgId = entry?.organization.orgId;
  useEffect(() => {
    setPendingClosed(false);
    setStoredOpen(false);
    setSelected(new Set());
  }, [entryOrgId]);

  if (!entry) {
    return (
      <section className="glass-card flex min-h-0 flex-col p-4">
        <EmptyState
          title="请选择左侧的组织"
          hint="选中组织后，即可把开发者逐个或批量收纳进去；归属为派生视图，无需额外维护。"
          icon={<IconUsers width={22} height={22} />}
          className="flex-1"
        />
      </section>
    );
  }

  const orgId = entry.organization.orgId;
  /** 按自然人自身是否已归属切分（与「未认领 / 已认领」同口径），不是「相对所选组织」 */
  const pending = filtered.filter((person) => !person.orgId);
  const stored = filtered.filter((person) => Boolean(person.orgId));
  const inThisOrgCount = persons.filter((person) => person.orgId === orgId).length;

  const searching = keyword.trim().length > 0;
  const pendingExpanded = searching || !pendingClosed;
  const storedExpanded = searching || storedOpen;

  const bulkCandidates = [...selected].filter((personId) => {
    const person = persons.find((item) => item.personId === personId);
    return person && !person.orgId;
  });

  const rowProps = (person: PersonListItem) => ({
    person,
    orgLabel: person.orgId ? orgNameById.get(person.orgId) ?? person.orgId : null,
    inThisOrg: person.orgId === orgId,
    actionDisabled: isMutating,
    onRemove,
    onAssign,
  });

  return (
    <section className="glass-card flex min-h-0 flex-col p-4">
      <header className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="truncate text-[0.95rem] font-semibold text-slate-50">
            收纳进「{entry.organization.name}」
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            待收纳 <span className="numeric text-amber-700">{pending.length}</span> 人（未归属）· 已收纳{' '}
            <span className="numeric text-accent-600">{stored.length}</span> 人（本组织{' '}
            <span className="numeric text-slate-300">{inThisOrgCount}</span> 人，派生）
          </p>
        </div>
        {bulkCandidates.length > 0 ? (
          <div className="flex shrink-0 items-center gap-2">
            <Button variant="ghost" className="h-8 px-3 text-xs" onClick={clearSelection}>
              清空
            </Button>
            <Button
              variant="primary"
              className="h-8 px-3 text-xs"
              disabled={isMutating}
              onClick={() => {
                onBulkAssign(bulkCandidates);
                clearSelection();
              }}
            >
              <IconPlus width={14} height={14} />
              批量收纳 {bulkCandidates.length}
            </Button>
          </div>
        ) : null}
      </header>

      <div className="mt-3">
        <SearchInput
          value={keyword}
          placeholder="搜索开发者姓名或标识"
          aria-label="搜索开发者"
          onChange={(event) => setKeyword(event.target.value)}
        />
      </div>

      <div className="mt-3 min-h-0 flex-1 space-y-3 overflow-y-auto pr-1">
        <AsyncState
          isLoading={isLoading}
          isError={isError}
          error={error}
          onRetry={onRetry}
          compact
          skeleton={<SkeletonList rows={6} />}
          isEmpty={filtered.length === 0}
          emptyTitle={persons.length === 0 ? '暂无自然人' : '无匹配开发者'}
          emptyHint={persons.length === 0 ? '先在「自然人 ↔ 账号」模式新建自然人。' : '试试清空搜索关键词。'}
        >
          {/* 待收纳：默认展开，amber 大框保留「待处理」专属语义 */}
          <div className="rounded-xl border border-amber-400/30 bg-amber-500/[0.05]">
            <SectionToggle
              label="待收纳"
              count={pending.length}
              expanded={pendingExpanded}
              tone="pending"
              onToggle={() => toggleBool(setPendingClosed)}
            />
            {pendingExpanded ? (
              pending.length > 0 ? (
                <div className="space-y-2 px-2.5 pb-2.5">
                  {pending.map((person) => {
                    const checked = selected.has(person.personId);
                    return (
                      <OrgMemberRow
                        key={person.personId}
                        {...rowProps(person)}
                        selectable
                        checked={checked}
                        onToggle={toggle}
                      />
                    );
                  })}
                </div>
              ) : (
                <p className="mx-2.5 mb-2.5 rounded-lg border border-dashed border-ink-950/10 px-3 py-3 text-center text-xs text-slate-500">
                  {searching ? '无匹配未归属自然人' : '所有自然人都已归属组织'}
                </p>
              )
            ) : null}
          </div>

          {/* 已收纳：默认自动收起，标题始终带计数 */}
          {stored.length > 0 ? (
            <div className="rounded-xl border border-ink-950/[0.07] bg-ink-950/[0.02]">
              <SectionToggle
                label="已收纳"
                count={stored.length}
                expanded={storedExpanded}
                tone="claimed"
                onToggle={() => toggleBool(setStoredOpen)}
              />
              {storedExpanded ? (
                <div className="space-y-2 px-2.5 pb-2.5">
                  {stored.map((person) => (
                    <OrgMemberRow
                      key={person.personId}
                      {...rowProps(person)}
                      selectable={false}
                      checked={false}
                    />
                  ))}
                </div>
              ) : null}
            </div>
          ) : null}
        </AsyncState>
      </div>
    </section>
  );
}
