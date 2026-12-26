/**
 * 榜单排序与名次的**唯一实现**（ADR-0027）。
 *
 * 「右栏榜单的行号」与「画像卡上的名次/总人数」必须永远对得上，所以两者**共用本文件**——
 * 各写一份排序必然漂移（口径一改就出现「榜上第 3、卡片说第 5」）。
 *
 * 三条口径（与旧实现的关键差异）：
 * 1. **保留零值**：0 是事实（"提交数 0"），旧实现先剔 0 值再排名，导致「榜上没有他、卡片却给他名次」。
 *    零值参与排名、排在末位；分母（总人数）= 参与排名的全体。
 * 2. **竞争名次**（`1,1,3`）：并列同名次，下一名跳号。旧实现是连续名次（靠 id 打散），
 *    两个 0 值的人会被排成「第 87 / 第 88」——那是假精度。
 * 3. **稳定排序**：值降序 + id 升序 tie-break。分页后没有 tie-break 会翻页重复 / 漏行。
 */

/** 参与排名的一条：条目 + 取值 + 竞争名次 + 同值人数 */
export interface RankedEntry<T> {
  item: T;
  value: number;
  /** 竞争名次：与前一名同值则并列（1,1,3） */
  rank: number;
  /** 与本条同值的人数（含自己），用于「与 N 人并列」提示 */
  tieCount: number;
}

/** 某条目在一次排名中的位置（画像卡「排名 N / M」的数据源） */
export interface RankPosition {
  rank: number;
  /** 分母：参与本次排名的全体条数（含零值） */
  total: number;
  tieCount: number;
  value: number;
}

/**
 * 按 `valueOf` 降序排名；同值按 `idOf` 升序稳定打散（不改变名次，名次由值决定）。
 * **不剔零值**——零值参与排名、排在末位。
 */
export function rankEntries<T>(
  items: readonly T[],
  valueOf: (item: T) => number,
  idOf: (item: T) => string,
): RankedEntry<T>[] {
  const sorted = [...items]
    .map((item) => ({ item, value: valueOf(item) ?? 0, id: idOf(item) }))
    .sort((a, b) => b.value - a.value || a.id.localeCompare(b.id));

  const tieCountByValue = new Map<number, number>();
  for (const entry of sorted) {
    tieCountByValue.set(entry.value, (tieCountByValue.get(entry.value) ?? 0) + 1);
  }

  const firstIndexByValue = new Map<number, number>();
  return sorted.map((entry, index) => {
    if (!firstIndexByValue.has(entry.value)) firstIndexByValue.set(entry.value, index);
    return {
      item: entry.item,
      value: entry.value,
      rank: (firstIndexByValue.get(entry.value) ?? index) + 1,
      tieCount: tieCountByValue.get(entry.value) ?? 1,
    };
  });
}

/** 在已排好的榜单里查某条目的位置；查不到（不在本次排名范围内）返回 `null` */
export function rankPositionOf<T>(
  entries: readonly RankedEntry<T>[],
  idOf: (item: T) => string,
  id: string,
): RankPosition | null {
  const found = entries.find((entry) => idOf(entry.item) === id);
  if (!found) return null;
  return { rank: found.rank, total: entries.length, tieCount: found.tieCount, value: found.value };
}
