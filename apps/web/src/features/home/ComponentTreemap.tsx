import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { formatNumber } from '@/lib/format';
import type { CodeMetric } from './CodeMetricSelect';
import { layoutTreemap } from './treemap';
import type { RepoContribution } from '@/types/contract';

/** 单个组件的量占比低于此值时并入「其余 N 个组件」——零碎小块既点不准也读不出名字 */
const REST_SHARE = 0.015;

interface RestTile {
  kind: 'rest';
  count: number;
  value: number;
  names: string[];
}

type Tile = { kind: 'repo'; repo: RepoContribution } | RestTile;

/** 按所选口径取单仓的量（提交数 / 代码行数） */
function metricValue(repo: RepoContribution, metric: CodeMetric): number {
  return metric === 'commits' ? repo.github.commits : repo.github.linesChanged;
}

/** 组件版图：面积 ∝ 所选口径（提交数 / 代码行数），点击进入活跃度页并选中该仓库 */
export function ComponentTreemap({
  repos,
  isLoading,
  isError,
  metric,
}: {
  repos: RepoContribution[];
  isLoading: boolean;
  isError: boolean;
  /** 与台账第 4 格、今日脉冲共用同一个口径开关 */
  metric: CodeMetric;
}) {
  const unit = metric === 'commits' ? '次提交' : '行';
  const areaNoun = metric === 'commits' ? '提交数' : '代码行数';

  const { rects, maxValue, totalValue, tileCount } = useMemo(() => {
    const sorted = [...repos].sort((a, b) => metricValue(b, metric) - metricValue(a, metric));
    const total = sorted.reduce((sum, repo) => sum + metricValue(repo, metric), 0);

    const head: { id: string; weight: number; data: Tile }[] = [];
    const tail: RepoContribution[] = [];
    for (const repo of sorted) {
      const weight = metricValue(repo, metric);
      const item = { id: repo.repoId, weight, data: { kind: 'repo', repo } as Tile };
      if (total > 0 && weight / total >= REST_SHARE) head.push(item);
      else tail.push(repo);
    }
    // 尾部只有 1 个时不合并（合并反而多一层解释）
    if (tail.length === 1) {
      head.push({
        id: tail[0].repoId,
        weight: metricValue(tail[0], metric),
        data: { kind: 'repo', repo: tail[0] },
      });
    } else if (tail.length > 1) {
      const restValue = tail.reduce((sum, repo) => sum + metricValue(repo, metric), 0);
      head.push({
        id: '__rest__',
        weight: restValue,
        data: {
          kind: 'rest',
          count: tail.length,
          value: restValue,
          names: tail.map((repo) => repo.repoId.split('/')[1] ?? repo.repoId),
        },
      });
    }

    return {
      rects: layoutTreemap(head),
      maxValue: head.reduce((max, item) => Math.max(max, item.weight), 0),
      totalValue: total,
      tileCount: repos.length,
    };
  }, [repos, metric]);

  return (
    <div>
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="text-xs font-semibold text-slate-300">组件版图</h2>
        <p className="truncate text-[0.7rem] text-slate-500">
          {rects.length > 0
            ? `${tileCount} 个组件 · 面积 = ${areaNoun} · 点击看明细`
            : `面积 = ${areaNoun}`}
        </p>
      </div>

      {isLoading ? (
        <div className="mt-3 h-64 w-full animate-pulse rounded-xl bg-ink-950/[0.05]" aria-hidden />
      ) : isError ? (
        <p className="mt-3 rounded-xl border border-dashed border-ink-950/10 px-3 py-8 text-center text-xs text-slate-500">
          组件数据暂不可用，稍后重试。
        </p>
      ) : rects.length === 0 ? (
        <p className="mt-3 rounded-xl border border-dashed border-ink-950/10 px-3 py-8 text-center text-xs text-slate-500">
          还没有采集到任何组件的贡献记录。
        </p>
      ) : (
        <div className="relative mt-3 h-64 w-full">
          {rects.map((rect) => {
            const tile = rect.data;
            const value = tile.kind === 'repo' ? metricValue(tile.repo, metric) : tile.value;
            const intensity = maxValue > 0 ? value / maxValue : 0;
            const roomy = rect.w >= 9 && rect.h >= 11;
            const showCount = rect.w >= 14 && rect.h >= 18;

            const name =
              tile.kind === 'repo'
                ? (tile.repo.repoId.split('/')[1] ?? tile.repo.repoId)
                : `其余 ${tile.count} 个组件`;
            const title =
              tile.kind === 'repo'
                ? `${tile.repo.repoId} · ${formatNumber(value)} ${unit}`
                : `${tile.names.join('、')} · 合计 ${formatNumber(value)} ${unit}`;
            const to =
              tile.kind === 'repo'
                ? `/activity?repo=${encodeURIComponent(tile.repo.repoId)}`
                : '/activity';

            return (
              <Link
                key={rect.id}
                to={to}
                title={title}
                aria-label={title}
                style={{
                  left: `${rect.x}%`,
                  top: `${rect.y}%`,
                  width: `${rect.w}%`,
                  height: `${rect.h}%`,
                }}
                className="absolute p-[1.5px]"
              >
                <span
                  style={{ backgroundColor: `rgba(36, 114, 245, ${0.07 + 0.2 * intensity})` }}
                  className="flex h-full w-full flex-col justify-between overflow-hidden rounded-[5px] border border-brand-500/20 px-1.5 py-1 transition-colors duration-150 hover:border-brand-500/60"
                >
                  {roomy ? (
                    <span className="truncate text-[0.68rem] font-medium leading-tight text-slate-200">
                      {name}
                    </span>
                  ) : null}
                  {showCount ? (
                    <span className="numeric truncate text-[0.68rem] leading-tight text-slate-500">
                      {formatNumber(value)}
                    </span>
                  ) : null}
                </span>
              </Link>
            );
          })}
        </div>
      )}

      {rects.length > 0 ? (
        <p className="mt-2 text-[0.7rem] text-slate-500">
          合计 <span className="numeric font-semibold text-slate-300">{formatNumber(totalValue)}</span> {unit}
          · 颜色深浅 = 该组件在最大值中的位置
        </p>
      ) : null}
    </div>
  );
}
