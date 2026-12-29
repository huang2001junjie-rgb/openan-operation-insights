import { useEffect, useMemo, useState } from 'react';
import { Card, CardTitle } from '@/components/ui/Card';
import { AsyncState } from '@/components/ui/AsyncState';
import { Segmented } from '@/components/ui/Segmented';
import { Skeleton } from '@/components/ui/Skeleton';
import { IconSparkle } from '@/components/icons';
import { cn } from '@/lib/cn';
import { formatDateTime, formatNumber, initialsOf } from '@/lib/format';
import type { PersonRankData, PersonRankItem } from '@/types/contract';
import type { ActivitySource } from '../ActivityViewSpine';
import { ORG_UNATTRIBUTED, UNATTRIBUTED_LABEL } from '../org-display';
import { rankEntries } from '../ranking';

type GithubMetricKey = 'commits' | 'pullRequests' | 'issues' | 'linesChanged' | 'repos';
type ConfluenceMetricKey = 'requirements' | 'topicShares' | 'edits';
type MetricKey = GithubMetricKey | ConfluenceMetricKey;

/** 榜单指标键（导出供画像卡的「排名 N / M」复用同一取值口径，避免两处各写一份） */
export type PersonRankMetricKey = MetricKey;

const GITHUB_OPTIONS: Array<{ value: GithubMetricKey; label: string }> = [
  { value: 'commits', label: '提交数' },
  { value: 'pullRequests', label: '合并 PR' },
  { value: 'issues', label: 'Issue' },
  { value: 'linesChanged', label: '代码变更量' },
  // ADR-0027：`repos`（名下账号 repoIds 并集）随 person-rank 行给出，故可进指标组
  { value: 'repos', label: '参与仓库' },
];

const CONFLUENCE_OPTIONS: Array<{ value: ConfluenceMetricKey; label: string }> = [
  { value: 'requirements', label: '需求' },
  { value: 'topicShares', label: '议题分享' },
  { value: 'edits', label: '编辑量' },
];

const METRIC_UNIT: Record<MetricKey, string> = {
  pullRequests: '个 PR',
  commits: '次提交',
  issues: '个 Issue',
  linesChanged: '行变更',
  repos: '个仓库',
  requirements: '条需求',
  topicShares: '次分享',
  edits: '次编辑',
};

/**
 * 固定 Top20（ADR-0025 决策）：不分页、不加载更多，契约给全量矩阵由前端按所选指标切片。
 * 排序与名次自 ADR-0027 起统一走 `../ranking`：保留零值、竞争名次（与画像卡的「排名 N / M」同源）。
 */
const TOP_N = 20;

/** 取某自然人在某指标上的值：Confluence 三项走 `confluence`，其余走 `github`（含 `repos`） */
export function personRankValueOf(item: PersonRankItem, metric: MetricKey): number {
  return metric === 'requirements' || metric === 'topicShares' || metric === 'edits'
    ? item.confluence[metric]
    : item.github[metric];
}

/** 自然人圆形头像：avatarUrl 缺失或加载失败时降级为姓名首字母色块（与组织视角个人榜同款降级） */
function PersonAvatar({
  src,
  name,
  fallbackId,
  size,
}: {
  src: string | null;
  name: string;
  fallbackId: string;
  size: 'md' | 'sm';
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
        // 运营反馈：头像放大一档（36px → 48px）；右栏紧凑形态回落 36px
        'flex shrink-0 items-center justify-center overflow-hidden rounded-full border text-xs font-semibold tracking-wide',
        size === 'md' ? 'h-12 w-12' : 'h-9 w-9 text-[0.68rem]',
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
  /**
   * 当前来源（视图脊的来源 chip）：指标组随之切换——GitHub 四项 / Confluence 三项。
   * 两个来源的指标**不混排**在同一排切换里，避免「这一排到底哪个属于哪个来源」的猜测。
   */
  source: ActivitySource;
  /** 右栏紧凑形态：更小的头像、隐藏单位、列表内滚动 */
  dense?: boolean;
  /**
   * 截断条数：缺省 = 固定 Top20（ADR-0025 决策 5）；**`null` = 不截断**——
   * 组织范围收窄后 Top20 会与摘要行的人数打架（范围里 34 人却只列 20 条），故范围内全列。
   */
  topN?: number | null;
  /** 范围组织名：写进卡标题，让「这是谁的范围」与路径行一致 */
  scopeLabel?: string | null;
  /** 空态文案覆盖（范围内没有任何自然人时说原因，而不是「暂无数据」） */
  emptyTitle?: string;
  emptyHint?: string;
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
  source,
  dense = false,
  topN,
  scopeLabel = null,
  emptyTitle,
  emptyHint,
}: PersonRankCardProps) {
  /** 两个来源各记各的指标：切来源不丢另一个来源的选择，也不需要 effect 复位 */
  const [githubMetric, setGithubMetric] = useState<GithubMetricKey>('commits');
  const [confluenceMetric, setConfluenceMetric] = useState<ConfluenceMetricKey>('requirements');
  const metric: MetricKey = source === 'github' ? githubMetric : confluenceMetric;
  const setMetric = (next: MetricKey) => {
    if (next === 'requirements' || next === 'topicShares' || next === 'edits') {
      setConfluenceMetric(next);
    } else {
      setGithubMetric(next);
    }
  };
  const options: Array<{ value: MetricKey; label: string }> =
    source === 'github' ? GITHUB_OPTIONS : CONFLUENCE_OPTIONS;

  /** 缺省 = 固定 Top20；显式传 `null` = 范围内全列（见 `topN` 注释） */
  const limit = topN === undefined ? TOP_N : topN;

  const ranking = useMemo(
    () =>
      rankEntries(
        data?.rank ?? [],
        (item) => personRankValueOf(item, metric),
        (item) => item.personId,
      ).slice(0, limit ?? undefined),
    [data, metric, limit],
  );

  const maxValue = ranking[0]?.value ?? 0;
  const isGithubMetric = source === 'github';

  return (
    <Card className="reveal">
      <CardTitle
        title={scopeLabel ? `自然人排行榜 · ${scopeLabel}` : '自然人排行榜'}
        description={
          dense
            ? limit === null
              ? `${ranking.length} 位 · 点击条目选中`
              : `前 ${limit} 位 · 点击条目选中`
            : `跨来源（GitHub + Wiki）按所选指标展示${limit === null ? `范围内 ${ranking.length} 位` : `前 ${limit} 位`}自然人；点击条目选中该自然人`
        }
        icon={<IconSparkle width={16} height={16} />}
        /* 紧凑形态（右栏）放不下「标题 + 指标切换」并排：切换器改到标题下方，避免标题被截成「自然人…」 */
        action={
          dense ? undefined : (
            <div className="max-w-full overflow-x-auto">
              <Segmented options={options} value={metric} onChange={setMetric} size="sm" />
            </div>
          )
        }
      />

      {dense ? (
        <div className="mt-3 max-w-full overflow-x-auto">
          <Segmented options={options} value={metric} onChange={setMetric} size="sm" />
        </div>
      ) : null}

      <div className={cn('mt-4', dense && 'max-h-[34rem] overflow-y-auto pr-1')}>
        <AsyncState
          isLoading={isLoading}
          isError={isError}
          error={error}
          isEmpty={ranking.length === 0}
          onRetry={onRetry}
          compact
          emptyTitle={emptyTitle ?? '暂无自然人贡献数据'}
          emptyHint={emptyHint ?? '调整区间或组织范围后再看。'}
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
          <ol className="space-y-1" aria-label="自然人排行榜">
            {ranking.map(({ item, value, rank, tieCount }) => {
              const isIndependent = item.effectiveOrgId === ORG_UNATTRIBUTED;
              const orgLabel = isIndependent
                ? UNATTRIBUTED_LABEL
                : (item.orgName ?? item.effectiveOrgId);
              const ratio = maxValue > 0 ? (value / maxValue) * 100 : 0;
              const selected = selectedPersonId === item.personId;
              const isZero = value === 0;

              return (
                <li key={item.personId}>
                  <button
                    type="button"
                    onClick={() => onSelect(item.personId)}
                    aria-pressed={selected}
                    className={cn(
                      'group flex w-full items-center gap-3 rounded-xl border px-2 text-left transition-colors duration-200 motion-reduce:transition-none',
                      dense ? 'py-1.5' : 'py-2',
                      selected
                        ? 'border-brand-400/40 bg-brand-500/10'
                        : 'border-transparent hover:bg-ink-950/[0.045]',
                      isZero && 'opacity-70',
                    )}
                  >
                    <span
                      className={cn(
                        'numeric w-6 shrink-0 text-center text-xs font-semibold',
                        rank === 1
                          ? 'text-brand-700'
                          : rank <= 3
                            ? 'text-brand-600/80'
                            : 'text-slate-500',
                      )}
                      title={tieCount > 1 ? `与 ${tieCount} 人并列第 ${rank}` : `第 ${rank} 名`}
                    >
                      {rank}
                    </span>

                    <PersonAvatar
                      src={item.avatarUrl}
                      name={item.displayName}
                      fallbackId={item.personId}
                      size={dense ? 'sm' : 'md'}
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
                          style={{ width: isZero ? '0%' : `${Math.max(ratio, 2)}%` }}
                        />
                      </div>
                    </div>

                    <div className="shrink-0 text-right">
                      <div
                        className={cn(
                          'numeric text-sm font-semibold',
                          isZero ? 'text-slate-500' : 'text-slate-50',
                        )}
                      >
                        {formatNumber(value)}
                      </div>
                      {/* 紧凑形态省掉单位：指标名已在卡头的切换器里 */}
                      {dense ? null : (
                        <div className="text-[0.66rem] text-slate-500">{METRIC_UNIT[metric]}</div>
                      )}
                    </div>
                  </button>
                </li>
              );
            })}
          </ol>
        </AsyncState>
      </div>

      <p className="mt-4 border-t border-ink-950/[0.06] pt-3 text-[0.68rem] leading-relaxed text-slate-500">
        口径：只统计自然人的贡献（名下已认领账号全并求和；参与仓库取 repoIds 并集），未认领账号与 bot 不计入本榜；
        归属取生效归属（人工认领优先），未归属者归入「{UNATTRIBUTED_LABEL}」；当前指标为 0 的自然人保留并排在末位，名次为竞争名次（并列同名次）。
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
