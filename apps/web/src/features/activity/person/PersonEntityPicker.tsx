import { SearchSelect, type SearchSelectGroup } from '@/components/ui/SearchSelect';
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

/**
 * 个人模式实体选择器。候选池由 `/person-candidates` 读时派生：
 * 只列「有任一来源贡献」的自然人与账号；账号条目标注未认领/多认领/bot。
 *
 * 候选可达数百条，原生 `<select>` 只能滚动找，故用 `SearchSelect`：打开即聚焦搜索框，
 * 键盘或打字都能定位（匹配名称、组织与状态标注）。
 */
export function PersonEntityPicker({
  candidates,
  selection,
  onChange,
  isLoading,
  size = 'md',
  hotkey,
}: {
  candidates: PersonCandidatesData | undefined;
  selection: PersonSelection | null;
  onChange: (selection: PersonSelection | null) => void;
  isLoading: boolean;
  /** `lg` = 主入口形态（个人模式顶部的搜索框）；`md` = 普通下拉 */
  size?: 'md' | 'lg';
  /** 打开下拉的快捷键（个人模式用 `/`） */
  hotkey?: string;
}) {
  const groups: SearchSelectGroup[] = [
    {
      label: '自然人',
      options: (candidates?.persons ?? []).map((person) => ({
        value: `person:${person.personId}`,
        label: `${person.displayName}${person.orgName ? `（${person.orgName}）` : ''}`,
        hint: person.github && person.confluence ? '双来源' : person.confluence ? 'Confluence' : undefined,
      })),
    },
    {
      label: 'GitHub 账号（未认领/多认领）',
      options: (candidates?.githubAccounts ?? []).map((account) => ({
        value: `github:${account.accountKey}`,
        label: account.displayName ?? account.accountKey,
        hint: [
          account.isBot ? 'bot' : '',
          account.persons.length === 0 ? '未认领' : account.persons.length > 1 ? '多认领' : '',
        ]
          .filter(Boolean)
          .join(' · ') || undefined,
      })),
    },
    {
      label: 'Confluence 账号（未认领/多认领）',
      options: (candidates?.confluenceAccounts ?? []).map((account) => ({
        value: `confluence:${account.accountKey}`,
        label: account.displayName ?? account.accountKey,
        hint:
          account.persons.length === 0 ? '未认领' : account.persons.length > 1 ? '多认领' : undefined,
      })),
    },
  ];

  return (
    <SearchSelect
      ariaLabel="选择自然人或账号"
      className="min-w-0 flex-1"
      groups={groups}
      value={selection ? encodeSelection(selection) : ''}
      placeholder={
        isLoading ? '加载候选中…' : size === 'lg' ? '搜姓名 / 账号 / 组织' : '选择自然人或账号…'
      }
      searchPlaceholder="输入姓名 / 账号 / 组织搜索"
      emptyText={isLoading ? '加载候选中…' : '无匹配项'}
      disabled={isLoading}
      size={size}
      hotkey={hotkey}
      onClear={() => onChange(null)}
      onChange={(raw) => {
        if (!raw) return;
        const sep = raw.indexOf(':');
        const head = raw.slice(0, sep);
        const key = raw.slice(sep + 1);
        if (head === 'person') onChange({ kind: 'person', personId: key });
        else if (head === 'github' || head === 'confluence') {
          onChange({ kind: 'account', source: head, accountKey: key });
        }
      }}
    />
  );
}