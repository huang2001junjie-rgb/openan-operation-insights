/**
 * 个人视角选中实体的 **URL 编码**（组件本体已并入 `PersonSearchBox`）。
 *
 * 选中态只存 URL：`?person={id}`（自然人）或 `?account={key}&acctSrc=github|confluence`（单个账号），
 * 两者互斥、`person` 优先。文件保留原名是因为页面层按这个路径引入 `selectionOf`。
 */

/** 面板选中的实体：自然人优先；或某一来源下的具体账号（深链可编码进 URL） */
export type PersonSelection =
  | { kind: 'person'; personId: string }
  | { kind: 'account'; source: 'github' | 'confluence'; accountKey: string };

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
