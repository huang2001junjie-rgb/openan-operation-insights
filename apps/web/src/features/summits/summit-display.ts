import type { SummitSummary } from '@/types/contract';

/**
 * 展会缩写（票面大字）。
 *
 * 社区惯用简称优先（ONES = Open Networking & Edge Summit，官方全称是 ONE Summit Japan）；
 * 未登记的展会取名称首词，避免为了一个展示缩写去改契约字段。
 */
const MONOGRAMS: Record<string, string> = {
  'one-summit-2026': 'ONES',
  'mwc-barcelona-2027': 'MWC',
};

export function summitMonogram(summit: Pick<SummitSummary, 'id' | 'name'>): string {
  const known = MONOGRAMS[summit.id];
  if (known) return known;
  const firstWord = summit.name.trim().split(/\s+/)[0] ?? '';
  return firstWord.slice(0, 5).toUpperCase() || '—';
}

function partsOf(iso: string): { year: number; month: number; day: number } | null {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return { year: date.getUTCFullYear(), month: date.getUTCMonth() + 1, day: date.getUTCDate() };
}

const pad = (value: number) => String(value).padStart(2, '0');

/** 会期写法：同月省略重复的年月（2026.12.10 — 11），跨年才写全。 */
export function formatShowDates(start: string, end: string): string {
  const from = partsOf(start);
  const to = partsOf(end);
  if (!from || !to) return '会期待定';
  const full = (parts: { year: number; month: number; day: number }) =>
    `${parts.year}.${pad(parts.month)}.${pad(parts.day)}`;
  if (full(from) === full(to)) return full(from);
  if (from.year === to.year) return `${full(from)} — ${pad(to.month)}.${pad(to.day)}`;
  return `${full(from)} — ${full(to)}`;
}

export function summitYear(summit: Pick<SummitSummary, 'startDate'>): number | null {
  return partsOf(summit.startDate)?.year ?? null;
}

/** 轨道左栏的年月（2026.12） */
export function showMonthLabel(iso: string): string {
  const parts = partsOf(iso);
  return parts ? `${parts.year}.${pad(parts.month)}` : '—';
}

/** 轨道左栏的日跨度：同月写「10 — 11 日」，跨月写「12.10 — 01.04」 */
export function showDaySpan(start: string, end: string): string {
  const from = partsOf(start);
  const to = partsOf(end);
  if (!from || !to) return '';
  if (from.year === to.year && from.month === to.month) {
    return from.day === to.day ? `${from.day} 日` : `${from.day} — ${to.day} 日`;
  }
  return `${pad(from.month)}.${pad(from.day)} — ${pad(to.month)}.${pad(to.day)}`;
}

/** 今天（轨道上的「今天」标记用），按 UTC 取日期，与展会日期同一口径 */
export function todayLabel(now = Date.now()): string {
  const date = new Date(now);
  return `${date.getUTCFullYear()}.${pad(date.getUTCMonth() + 1)}.${pad(date.getUTCDate())}`;
}

export function startTime(summit: Pick<SummitSummary, 'startDate'>): number {
  const parsed = Date.parse(summit.startDate);
  return Number.isNaN(parsed) ? 0 : parsed;
}

/** 展会是否已经开始（用于「距开展 N 天」与「进行中」的切换） */
export function hasStarted(summit: Pick<SummitSummary, 'startDate'>, now = Date.now()): boolean {
  return startTime(summit) <= now;
}

/** 时间轴排序口径：会期从早到晚；同一天开始的按名称稳定排序 */
export function sortByStart<T extends Pick<SummitSummary, 'startDate' | 'name'>>(summits: T[]): T[] {
  return [...summits].sort((a, b) => {
    const diff = startTime(a) - startTime(b);
    return diff !== 0 ? diff : a.name.localeCompare(b.name);
  });
}
