import { cn } from '@/lib/cn';
import { formatNumber } from '@/lib/format';
import type { CodeMetric } from './CodeMetricSelect';
import { shanghaiClock, shanghaiDate, shiftDate, shortDate } from './daily';

/**
 * 「今日脉冲」：把「最近有没有人在写代码」这件事放到首页。
 *
 * 四条设计约束：
 * 1. **不谎报实时**：数据是采集器按轮落盘的（GitHub 每 6 小时一次），所以数字永远成对给出
 *    「截至哪一刻采集」；采集停则数字停。
 * 2. **不拿 0 冒充「没人提交」**：采集早于今天时，**改看昨日**——今日首次刷新之前「今日提交」
 *    几乎必然是 0，那是「还没采」不是「没人写」。展示口径随数据新鲜度切换：
 *    - 今天已采集 → **今日**（截至采集时刻）+ 较昨日同期；
 *    - 今天尚未采集、昨日已采 → **昨日**（截至采集时刻的累计），并写明今日尚未采集；
 *    - 连昨日都没采（数据停超过一天）→ 不给数字，只给告警文案。
 * 3. **同比要同口径**：「较昨日同期」比的是**昨日同一时刻之前**的量，不是昨日全天——
 *    拿今天的半天比昨天的全天会稳定地得出「下降」的假结论。
 * 4. **口径跟随台账第 4 格**：提交数 / 代码行数由同一个下拉切换，
 *    脉冲、柱状图、合计与同比全部跟着换，避免同屏出现两套口径。
 */

export interface PulsePoint {
  date: string;
  commits: number;
  lines: number;
}

export interface TodayPulseProps {
  /** 近 N 天序列（已补 0，升序，末位为今天）；两个口径都带上，切换时不用重新取数 */
  series: PulsePoint[];
  /** 昨日同一时刻之前的量（按当前口径）；不可比时为 undefined */
  yesterdaySameTime?: number;
  /** 采集时刻（`github-events.json` 信封 `updatedAt`） */
  asOfMs?: number;
  /** 今天（北京时间 `YYYY-MM-DD`） */
  todayDate: string;
  /** 当前口径（与台账第 4 格共用） */
  metric: CodeMetric;
  isLoading: boolean;
  isError: boolean;
}

type Mode = 'today' | 'yesterday' | 'stale';

export function TodayPulse({
  series,
  yesterdaySameTime,
  asOfMs,
  todayDate,
  metric,
  isLoading,
  isError,
}: TodayPulseProps) {
  if (isError) return null;

  const isCommits = metric === 'commits';
  const unit = isCommits ? '次提交' : '行';
  const noun = isCommits ? '提交' : '代码量';
  const valueOf = (point: PulsePoint): number => (isCommits ? point.commits : point.lines);

  const asOfDate = asOfMs === undefined ? '' : shanghaiDate(asOfMs);
  const yesterdayDate = shiftDate(todayDate, -1);

  const mode: Mode =
    asOfMs === undefined
      ? 'today'
      : asOfDate === todayDate
        ? 'today'
        : asOfDate === yesterdayDate
          ? 'yesterday'
          : 'stale';

  const byDate = new Map(series.map((point) => [point.date, valueOf(point)]));
  const todayValue = byDate.get(todayDate) ?? 0;
  const yesterdayValue = byDate.get(yesterdayDate) ?? 0;

  const shownValue = mode === 'today' ? todayValue : yesterdayValue;
  const focusDate = mode === 'today' ? todayDate : yesterdayDate;
  const max = series.reduce((m, point) => Math.max(m, valueOf(point)), 0);
  const total = series.reduce((sum, point) => sum + valueOf(point), 0);

  const delta = mode === 'today' && yesterdaySameTime !== undefined ? todayValue - yesterdaySameTime : undefined;

  const label = mode === 'today' ? `今日${noun}` : mode === 'yesterday' ? `昨日${noun}` : `近期${noun}`;

  return (
    <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-4">
      <div className="min-w-0">
        <p className="text-xs font-medium text-slate-500 sm:text-sm">{label}</p>
        <p className="mt-1.5 flex flex-wrap items-baseline gap-x-2 gap-y-1">
          {isLoading ? (
            <span className="skeleton inline-block h-8 w-16" aria-hidden />
          ) : mode === 'stale' ? (
            <span className="font-display text-3xl font-semibold leading-none tracking-tight text-slate-400">
              —
            </span>
          ) : (
            <span className="numeric font-display text-3xl font-semibold leading-none tracking-tight text-slate-50">
              {formatNumber(shownValue)}
            </span>
          )}
          {mode === 'stale' ? null : <span className="text-xs text-slate-500">{isCommits ? '次' : '行'}</span>}
          {delta === undefined ? null : (
            <span
              className={cn(
                'text-xs',
                delta > 0 ? 'text-accent-600' : delta < 0 ? 'text-slate-400' : 'text-slate-500',
              )}
            >
              较昨日同期 {delta > 0 ? `+${formatNumber(delta)}` : formatNumber(delta)}
            </span>
          )}
        </p>
        <p className="mt-1.5 text-[0.7rem] text-slate-500">
          {asOfMs === undefined
            ? '采集时间加载中…'
            : mode === 'today'
              ? `截至 ${shortDate(asOfDate)} ${shanghaiClock(asOfMs)} 采集（北京时间）`
              : mode === 'yesterday'
                ? `今日尚未采集 · 昨日数据截至 ${shortDate(asOfDate)} ${shanghaiClock(asOfMs)}`
                : `最近一次采集 ${shortDate(asOfDate)} ${shanghaiClock(asOfMs)}，已超过一天未采集`}
        </p>
      </div>

      {series.length > 0 ? (
        <div className="min-w-0 flex-1 sm:max-w-md">
          <div className="flex items-baseline justify-between gap-3">
            <span className="text-[0.7rem] text-slate-500">
              近 {series.length} 天 · 合计{' '}
              <span className="numeric font-semibold text-slate-300">{formatNumber(total)}</span> {unit}
            </span>
            <span className="text-[0.7rem] text-slate-500">
              柱高 = 当日{isCommits ? '提交数' : '代码行数'}
            </span>
          </div>
          <div
            role="img"
            aria-label={`近 ${series.length} 天每日${noun}`}
            className="mt-2 flex h-14 items-end gap-[2px]"
          >
            {series.map((point) => {
              const value = valueOf(point);
              const focused = point.date === focusDate && mode !== 'stale';
              const height = max > 0 ? Math.max(2, Math.round((value / max) * 56)) : 2;
              return (
                <span
                  key={point.date}
                  title={`${shortDate(point.date)} · ${formatNumber(value)} ${unit}`}
                  style={{ height: `${height}px` }}
                  className={cn(
                    'min-w-[3px] flex-1 rounded-t-[2px] transition-colors duration-150',
                    focused ? 'bg-brand-600' : 'bg-brand-500/30 hover:bg-brand-500/55',
                  )}
                />
              );
            })}
          </div>
        </div>
      ) : null}
    </div>
  );
}
