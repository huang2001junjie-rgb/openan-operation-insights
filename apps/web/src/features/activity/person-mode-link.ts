import type { ActivitySource } from './ActivityViewSpine';

/** 跳到个人视角时要选中的实体：自然人，或单个来源账号 */
export type PersonModeTarget =
  | { kind: 'person'; personId: string }
  | { kind: 'account'; source: ActivitySource; accountKey: string };

/**
 * 在既有 query 上叠加「跳到个人视角并选中某实体」（ADR-0027 后续修订）。
 *
 * 与 `PersonModePanel.applySelection` 同构（`mode=person` + `person` / `account`+`acctSrc`），
 * 差别只在**清掉组织视角专属的 `org` / `repo`**：
 * - `repo` 在个人视角无意义；
 * - `org` 在个人视角是**范围**（收窄候选 / 榜单 / 名次分母），带着它跳过去会让「名次 / 总人数」
 *   突然变成某组织内口径，与用户刚在组织视角看到的全站榜单对不上。
 * `source` 保留：个人视角的明细卡与榜单指标组跟随它（选中账号时由 `acctSrc` 锁定）。
 */
export function withPersonModeTarget(
  prev: URLSearchParams,
  target: PersonModeTarget,
): URLSearchParams {
  const params = new URLSearchParams(prev);
  params.set('mode', 'person');
  params.delete('person');
  params.delete('account');
  params.delete('acctSrc');
  params.delete('org');
  params.delete('repo');

  if (target.kind === 'person') {
    params.set('person', target.personId);
  } else {
    params.set('account', target.accountKey);
    params.set('acctSrc', target.source);
  }
  return params;
}
