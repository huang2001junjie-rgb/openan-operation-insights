/**
 * 首页「今日脉冲」的日期换算：全部按 **Asia/Shanghai（+08:00）** 切日，
 * 与活跃度页区间的日界口径一致（ADR-0018：日界由前端决定，后端只做算术）。
 *
 * 后端 `GET /api/contributions/daily` 收的是 `tzOffsetMinutes`，这里给它 480。
 */

export const SHANGHAI_OFFSET_MINUTES = 480;

const OFFSET_MS = SHANGHAI_OFFSET_MINUTES * 60_000;
const DAY_MS = 86_400_000;

/** 时刻 → 北京时间的 `YYYY-MM-DD` */
export function shanghaiDate(ms: number): string {
  return new Date(ms + OFFSET_MS).toISOString().slice(0, 10);
}

/** `YYYY-MM-DD` → 该日北京零点的 epoch 毫秒 */
export function shanghaiStartOfDay(date: string): number {
  return Date.parse(`${date}T00:00:00+08:00`);
}

/** `YYYY-MM-DD` 平移若干天（可正可负） */
export function shiftDate(date: string, days: number): string {
  return shanghaiDate(shanghaiStartOfDay(date) + days * DAY_MS);
}

/** 时刻 → 北京时间的 `HH:mm` */
export function shanghaiClock(ms: number): string {
  return new Date(ms + OFFSET_MS).toISOString().slice(11, 16);
}

/** epoch 毫秒 → 契约要的 ISO 8601 时刻 */
export function toInstant(ms: number): string {
  return new Date(ms).toISOString();
}

/** `YYYY-MM-DD` → `MM-DD`（图例 / 提示用） */
export function shortDate(date: string): string {
  return date.slice(5);
}
