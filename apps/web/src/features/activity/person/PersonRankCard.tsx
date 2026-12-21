import { useEffect, useMemo, useState } from 'react';
import { Card, CardTitle } from '@/components/ui/Card';
import { AsyncState } from '@/components/ui/AsyncState';
import { Segmented } from '@/components/ui/Segmented';
import { Skeleton } from '@/components/ui/Skeleton';
import { IconSparkle } from '@/components/icons';
import { cn } from '@/lib/cn';
import { formatDateTime, formatNumber, initialsOf } from '@/lib/format';
import type { PersonRankData, PersonRankItem } from '@/types/contract';
import { ORG_UNATTRIBUTED, UNATTRIBUTED_LABEL } from '../org-display';

type MetricKey =
  | 'pullRequests'
  | 'commits'
  | 'issues'
  | 'linesChanged'
  | 'requirements'
  | 'topicShares'
  | 'edits';

const GITHUB_METRICS: ReadonlySet<MetricKey> = new Set([
  'pullRequests',
  'commits',
  'issues',
  'linesChanged',
]);

const METRIC_OPTIONS: Array<{ value: MetricKey; label: string }> = [
  { value: 'commits', label: '提交数' },
  { value: 'pullRequests', label: '合并 PR' },
  { value: 'issues', label: 'Issue' },
  { value: 'linesChanged', label: '代码行数' },
  { value: 'requirements', label: '需求' },
  { value: 'topicShares', label: '议题分享' },
  { value: 'edits', label: '编辑量' },
];

const METRIC_UNIT: Record<MetricKey, string> = {
  pullRequests: '个 PR',
  commits: '次提交',
  issues: '个 Issue',
  linesChanged: '行变更',
  requirements: '条需求',
  topicShares: '次分享',
  edits: '次编辑',
};

/** 固定 Top20（ADR-0025 决策）：不分页、不加载更多，契约给全量矩阵由前端按所选指标切片 */
const TOP_N = 20;

function valueOf(item: PersonRankItem, metric: MetricKey): number {
  return GITHUB_METRICS.has(metric)
    ? item.github[metric as 'commits']
    : item.confluence[metric as 'requirements'];
}

/** 自然人圆形头像：avatarUrl 缺失或加载失败时降级为姓名首字母色块（与组织视角个人榜同款降级） */
function PersonAvatar({
  src,
  name,
  fallbackId,
}: {
  src: string | null;
  name: string;
  fallbackId: string;
}) {
  const [broken, setBroken] = useState(false);
  const url = src?.trim();

  useEffect(() => {
    setBroken(false);
  }, [url]);

  const showImage = Boolean(url) && !broken;

  return (
    <span
      className={cn(
        // 运营反馈：头像放大一档（36px → 48px）
        'flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-full border text-xs font-semibold tracking-wide',
        showImage
          ? 'border-ink-950/12 bg-ink-950/[0.05]'
          : 'border-brand-400/25 bg-gradient-to-br from-brand-400/30 to-accent-400/20 text-brand-800',
      )}
      title={name}
    >
      {showImage ? (
        <img
          src={url}
          alt={`${name} 的头像`}
          loading="lazy"
          decoding="async"
          className="h-full w-full object-cover"
          onError={() => setBroken(true)}
        />
      ) : (
        initialsOf(name, fallbackId)
      )}
    </span>
  );
}

export interface PersonRankCardProps {
  data?: PersonRankData;
  isLoading: boolean;
  isError: boolean;
  error?: unknown;
  onRetry?: () => void;
  /** 当前选中的自然人（与选择器联动高亮）；未选中或选中账号时为 null */
  selectedPersonId: string | null;
  /** 点击榜单条目 = 选中该自然人（写入 URL ?person=xxx） */
  onSelect: (personId: string) => void;
}

/**
 * 自然人跨来源排行榜（ADR-0025）：GitHub 四项跟随面板区间、Confluence 三项恒全历史。
 * 只列自然人（名下已认领账号的贡献全并求和）；未认领账号与 bot 不计入。
 * 榜单同时是发现入口：点击条目联动选择器选中该自然人。
 */
export function PersonRankCard({
  data,
  isLoading,
  isError,
  error,
  onRetry,
  selectedPersonId,
  onSelect,
}: PersonRankCardProps) {
  const [metric, setMetric] = useState<MetricKey>('commits');

  const ranking = useMemo(
    () =>
      [...(data?.rank ?? [])]
        .map((item) => ({ item, value: valueOf(item, metric) }))
        .filter((entry) => entry.value > 0)
        .sort((a, b) => b.value - a.value || a.item.personId.localeCompare(b.item.personId))
        .slice(0, TOP_N),
    [data, metric],
  );

  const maxValue = ranking[0]?.value ?? 0;
  const isGithubMetric = GITHUB_METRICS.has(metric);

  return (
    <Card className="reveal">
      <CardTitle
        title="自然人排行榜"
        description={`跨来源（GitHub + Wiki）按所选指标展示前 ${TOP_N} 位自然人；点击条目选中该自然人`}
        icon={<IconSparkle width={16} height={16} />}
        action={
          <div className="max-w-full overflow-x-auto">
            <Segmented options={METRIC_OPTIONS} value={metric} onChange={setMetric} size="sm" />
          </div>
        }
      />

      <div className="mt-5">
        <AsyncState
          isLoading={isLoading}
          isError={isError}
          error={error}
          isEmpty={ranking.length === 0}
          onRetry={onRetry}
          compact
          emptyTitle="当前指标下暂无自然人贡献数据"
          emptyHint="切换其他指标，或调整区间后再看。"
          skeleton={
            <div className="space-y-3.5 pt-1">
              {Array.from({ length: 6 }).map((_, index) => (
                <div key={index} className="flex items-center gap-3">
                  <Skeleton className="h-9 w-9 shrink-0 rounded-full" />
                  <div className="flex-1 space-y-2">
                    <Skeleton className="h-4" style={{ width: `${86 - index * 9}%` }} />
                    <Skeleton className="h-1.5 rounded-full" style={{ width: `${68 - index * 9}%` }} />
                  </div>
                </div>
              ))}
            </div>
          }
        >
          <ol className="space-y-1.5" aria-label="自然人排行榜">
            {ranking.map(({ item, value }, index) => {
              const isIndependent = item.effectiveOrgId === ORG_UNATTRIBUTED;
              const orgLabel = isIndependent
                ? UNATTRIBUTED_LABEL
                : (item.orgName ?? item.effectiveOrgId);
              const ratio = maxValue > 0 ? (value / maxValue) * 100 : 0;
              const selected = selectedPersonId === item.personId;

              return (
                <li key={item.personId}>
                  <button
                    type="button"
                    onClick={() => onSelect(item.personId)}
                    aria-pressed={selected}
                    className={cn(
                      'group flex w-full items-center gap-3 rounded-xl border px-2 py-2 text-left transition-colors duration-200 motion-reduce:transition-none',
                      selected
                        ? 'border-brand-400/40 bg-brand-500/10'
                        : 'border-transparent hover:bg-ink-950/[0.045]',
                    )}
                  >
                    <span
                      className={cn(
                        'numeric w-5 shrink-0 text-center text-xs font-semibold',
                        index === 0
                          ? 'text-brand-700'
                          : index < 3
                            ? 'text-brand-600/80'
                            : 'text-slate-500',
                      )}
                    >
                      {index + 1}
                    </span>

                    <PersonAvatar
                      src={item.avatarUrl}
                      name={item.displayName}
                      fallbackId={item.personId}
                    />

                    <div className="min-w-0 flex-1">
                      <div className="flex items-baseline gap-2">
                        <span
                          className="truncate text-[0.82rem] font-medium text-slate-100"
                          title={item.displayName}
                        >
                          {item.displayName}
                        </span>
                        <span
                          className={cn(
                            'shrink-0 truncate text-[0.68rem]',
                            isIndependent
                              ? 'rounded-full border border-ink-950/10 bg-ink-950/[0.04] px-1.5 py-px text-slate-400'
                              : 'text-slate-500',
                          )}
                          title={orgLabel}
                        >
                          {orgLabel}
                        </span>
                      </div>

                      <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-ink-950/[0.06]">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-brand-600 to-brand-400 transition-[width] duration-700 ease-out group-hover:from-brand-500 group-hover:to-accent-400 motion-reduce:transition-none"
                          style={{ width: `${Math.max(ratio, 2)}%` }}
                        />
                      </div>
                    </div>

                    <div className="shrink-0 text-right">
                      <div className="numeric text-sm font-semibold text-slate-50">
                        {formatNumber(value)}
                      </div>
                      <div className="text-[0.66rem] text-slate-500">{METRIC_UNIT[metric]}</div>
                    </div>
                  </button>
                </li>
              );
            })}
          </ol>
        </AsyncState>
      </div>

      <p className="mt-4 border-t border-ink-950/[0.06] pt-3 text-[0.68rem] leading-relaxed text-slate-500">
        口径：只统计自然人的贡献（名下已认领账号全并求和），未认领账号与 bot 不计入本榜；归属取生效归属（人工认领优先），未归属者归入「{UNATTRIBUTED_LABEL}」。
        {isGithubMetric
          ? ' GitHub 指标按面板区间统计（PR=mergedAt、Issue=createdAt），未选区间时为全量累计。'
          : ' Confluence 指标恒为全历史（无时间维度），不受面板区间影响。'}
        {data?.updatedAt ? (
          <span className="ml-1">数据更新于 {formatDateTime(data.updatedAt)}。</span>
        ) : null}
      </p>
    </Card>
  );
}
