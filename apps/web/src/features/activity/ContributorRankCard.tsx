import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Card, CardTitle } from '@/components/ui/Card';
import { AsyncState } from '@/components/ui/AsyncState';
import { Skeleton } from '@/components/ui/Skeleton';
import { IconBolt } from '@/components/icons';
import { usePersonCandidates, usePersonRank } from '@/hooks/usePerson';
import { cn } from '@/lib/cn';
import { formatDateTime, formatNumber, initialsOf } from '@/lib/format';
import type {
  ContributorContributionView,
  Organization,
  PersonRankItem,
} from '@/types/contract';
import { ORG_UNATTRIBUTED, UNATTRIBUTED_LABEL } from './org-display';
import { GITHUB_METRIC_NAME, GITHUB_METRIC_UNIT, type GithubMetricKey } from './metrics';
import { rankEntries } from './ranking';
import { RankPager, useRankPager } from './RankPager';
import { RankDimensionSwitch, type RankDimension } from './RankDimensionSwitch';
import { PersonRankList } from './PersonRankList';
import { withPersonModeTarget, type PersonModeTarget } from './person-mode-link';

/** 个人圆形头像：avatarUrl 缺失或加载失败时降级为姓名首字母色块（与首页 Logo 降级策略一致） */
function ContributorAvatar({
  src,
  name,
  fallbackId,
}: {
  src?: string;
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
        'flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-full border text-[0.7rem] font-semibold tracking-wide',
        showImage
          ? 'border-ink-950/12 bg-ink-950/[0.05]'
          : 'border-brand-400/25 bg-gradient-to-br from-brand-400/30 to-accent-400/20 text-brand-800',
      )}
      title={name}
    >
      {showImage ? (
        <img
          src={url}
          alt={`${name} 的 GitHub 头像`}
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

export interface ContributorRankCardProps {
  contributors?: ContributorContributionView[];
  /** 组织档案：用于把 `effectiveOrgId` 解析成组织名与组织 logo（缩小版） */
  organizations: Organization[];
  /** 排行口径：由页面持有，与「组织贡献分布」共用同一个选择器 */
  metric: GithubMetricKey;
  isLoading: boolean;
  isError: boolean;
  error?: unknown;
  onRetry?: () => void;
  /** 数据更新时间（来自 /contributions/summary），用于卡脚口径说明 */
  updatedAt?: string;
  /** 组织视角已选组织（多选）：自然人维度按生效归属在**前端**收窄（`/person-rank` 无 org 入参） */
  orgIds?: string[];
  /** 面板区间（ISO 时刻）：自然人维度的 GitHub 指标跟随它，与账号维度同口径 */
  range?: { from?: string; to?: string };
  /** 是否选了仓库筛选：自然人矩阵不带仓库维度，此时在卡脚显式说明它不生效 */
  repoFiltered?: boolean;
}

/**
 * 组织视角「个人贡献排行」（ADR-0004 → ADR-0027）：
 * 右上角可切**排行主体**——「账号」（Contributor，逐账号一行）或「自然人」（名下已认领账号全并求和）。
 *
 * 信息行**只有四项**、且在一行内：账号名 · 认领人姓名（不写「认领人」三字）· 组织 · 组织 logo（缩小版）；
 * 其下是进度条。两个维度同形态：分页、保留零值、竞争名次、点击跳个人视角。
 */
export function ContributorRankCard({
  contributors,
  organizations,
  metric,
  isLoading,
  isError,
  error,
  onRetry,
  updatedAt,
  orgIds,
  range,
  repoFiltered = false,
}: ContributorRankCardProps) {
  const [, setSearchParams] = useSearchParams();
  const [dimension, setDimension] = useState<RankDimension>('account');
  const jump = (target: PersonModeTarget) => {
    setSearchParams((prev) => withPersonModeTarget(prev, target));
    // 组织视角页面很长，跳过去后回到顶部，避免停在新视图的半腰位置
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const ranking = useMemo(
    () =>
      rankEntries(
        contributors ?? [],
        (item) => item.github[metric] ?? 0,
        (item) => item.contributorId,
      ),
    [contributors, metric],
  );

  const logoByOrgId = useMemo(
    () => new Map(organizations.map((org) => [org.orgId, org.logoUrl])),
    [organizations],
  );
  const orgNameById = useMemo(
    () => new Map(organizations.map((org) => [org.orgId, org.name])),
    [organizations],
  );

  const maxValue = ranking[0]?.value ?? 0;
  const pager = useRankPager(ranking.length, `${metric}:${ranking.length}`);
  const visible = pager.slice(ranking);

  /** 自然人维度：只在选中该维度时取数（`/person-rank` 恒全量矩阵，GitHub 跟随区间） */
  const personRankQuery = usePersonRank(range ?? {}, dimension === 'person');
  const candidatesQuery = usePersonCandidates();
  const scopedPersons = useMemo(() => {
    const list = personRankQuery.data?.rank ?? [];
    if (!orgIds || orgIds.length === 0) return list;
    const whitelist = new Set(orgIds);
    return list.filter((item) => whitelist.has(item.effectiveOrgId));
  }, [personRankQuery.data, orgIds]);
  const personValueOf = useMemo(
    () => (item: PersonRankItem) => item.github[metric] ?? 0,
    [metric],
  );
  /** personId → 名下 GitHub 账号名（login）：账号名是身份信息，与区间无关，故取候选池（全历史） */
  const accountNamesByPersonId = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const account of candidatesQuery.data?.githubAccounts ?? []) {
      for (const owner of account.persons) {
        const list = map.get(owner.personId) ?? [];
        if (!list.includes(account.accountKey)) list.push(account.accountKey);
        map.set(owner.personId, list);
      }
    }
    return map;
  }, [candidatesQuery.data]);

  return (
    <Card className="reveal flex h-full flex-col">
      <CardTitle
        title="个人贡献排行"
        description={
          dimension === 'account'
            ? `按${GITHUB_METRIC_NAME[metric]}列出全部 ${ranking.length} 位贡献者（每页 ${pager.pageSize} 位）`
            : `按${GITHUB_METRIC_NAME[metric]}列出全部 ${scopedPersons.length} 位已认领自然人`
        }
        icon={<IconBolt width={16} height={16} />}
        action={<RankDimensionSwitch value={dimension} onChange={setDimension} />}
      />

      <div className="mt-5 flex-1">
        {dimension === 'person' ? (
          <PersonRankList
            persons={scopedPersons}
            isLoading={personRankQuery.isLoading}
            isError={personRankQuery.isError}
            error={personRankQuery.error}
            onRetry={() => void personRankQuery.refetch()}
            valueOf={personValueOf}
            metricKey={metric}
            unit={GITHUB_METRIC_UNIT[metric]}
            emptyTitle="当前条件下暂无已认领自然人"
            emptyHint="自然人维度只统计已认领账号的贡献；未认领账号请切回「账号」维度查看。"
            organizations={organizations}
            accountNamesByPersonId={accountNamesByPersonId}
          />
        ) : (
          <AsyncState
            isLoading={isLoading}
            isError={isError}
            error={error}
            isEmpty={ranking.length === 0}
            onRetry={onRetry}
            compact
            emptyTitle="当前条件下暂无个人贡献数据"
            emptyHint="切换其他指标，或调整组织筛选后再看。"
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
            <ol className="space-y-1.5" aria-label="个人贡献排行">
              {visible.map(({ item, value, rank, tieCount }) => {
                // 归属标签一律取**生效归属**（ADR-0017）：采集口径 orgId 已降为兜底，不用于展示
                const isIndependent = item.effectiveOrgId === ORG_UNATTRIBUTED;
                const orgLabel = isIndependent
                  ? (orgNameById.get(ORG_UNATTRIBUTED) ?? UNATTRIBUTED_LABEL)
                  : (orgNameById.get(item.effectiveOrgId) ?? item.effectiveOrgId);
                const logoUrl = isIndependent ? undefined : logoByOrgId.get(item.effectiveOrgId);
                const owners = item.claimedBy ?? [];
                const ratio = maxValue > 0 ? (value / maxValue) * 100 : 0;
                const isZero = value === 0;

                return (
                  <li key={item.contributorId}>
                    {/*
                      整行可点 = 下钻账号明细；行内的账号名与认领人姓名是独立按钮（stopPropagation），
                      键盘可达且不嵌套交互元素。未认领账号没有认领人，信息行只有「账号名 · 组织 · logo」。
                    */}
                    <div
                      onClick={() =>
                        jump({ kind: 'account', source: 'github', accountKey: item.contributorId })
                      }
                      className={cn(
                        'group cursor-pointer rounded-xl px-2 py-2 transition-colors duration-200 hover:bg-ink-950/[0.045] motion-reduce:transition-none',
                        isZero && 'opacity-70',
                      )}
                    >
                      <div className="flex items-center gap-3">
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

                        <ContributorAvatar
                          src={item.avatarUrl}
                          name={item.name}
                          fallbackId={item.contributorId}
                        />

                        <div className="min-w-0 flex-1">
                          {/* 信息行：账号名 · 认领人姓名 · 组织 logo（缩小版）——只这三类，不换行；组织名不显示，只在 logo 的 title 里 */}
                          <div className="flex min-w-0 items-center gap-2 overflow-hidden whitespace-nowrap">
                            <button
                              type="button"
                              onClick={(event) => {
                                event.stopPropagation();
                                jump({
                                  kind: 'account',
                                  source: 'github',
                                  accountKey: item.contributorId,
                                });
                              }}
                              title={`查看账号 @${item.contributorId} 的明细（GitHub 名称：${item.name}）`}
                              className="shrink-0 truncate text-[0.82rem] font-medium text-slate-100 hover:underline"
                            >
                              {item.contributorId}
                            </button>
                            {owners.map((owner) => (
                              <button
                                key={owner.personId}
                                type="button"
                                onClick={(event) => {
                                  event.stopPropagation();
                                  jump({ kind: 'person', personId: owner.personId });
                                }}
                                title={`查看 ${owner.displayName} 的自然人画像`}
                                className="min-w-0 truncate text-[0.78rem] text-accent-600 hover:underline"
                              >
                                {owner.displayName}
                              </button>
                            ))}
                            {logoUrl ? (
                              <img
                                src={logoUrl}
                                alt=""
                                aria-hidden="true"
                                title={orgLabel}
                                className="h-4 w-auto max-w-[3.5rem] shrink-0 object-contain"
                                onError={(event) => {
                                  event.currentTarget.style.display = 'none';
                                }}
                              />
                            ) : null}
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
                          <div className="text-[0.66rem] text-slate-500">
                            {GITHUB_METRIC_UNIT[metric]}
                          </div>
                        </div>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ol>

            <RankPager
              page={pager.page}
              pageCount={pager.pageCount}
              total={ranking.length}
              pageSize={pager.pageSize}
              onChange={pager.setPage}
              onPageSizeChange={pager.setPageSize}
            />
          </AsyncState>
        )}
      </div>

      <p className="mt-4 border-t border-ink-950/[0.06] pt-3 text-[0.68rem] leading-relaxed text-slate-500">
        {dimension === 'account' ? (
          <>
            口径：GitHub 公开协作数据按个人聚合，归属取生效归属（人工认领优先于采集推断），未归属者归入「{UNATTRIBUTED_LABEL}」；
            机器账号不计入本榜，其代码量仍计入组织级合计。本榜按当前时间区间统计（PR=mergedAt、Issue=createdAt），未选区间时为全量累计；
            区间内无事件的账号不出榜，当前指标为 0 的账号保留并排在末位；名次为竞争名次（并列同名次）。点行看账号明细，点认领人姓名看自然人画像。
          </>
        ) : (
          <>
            口径：自然人维度只统计**已认领**账号的贡献（名下账号全并求和，参与仓库取并集），未认领账号与机器账号不计入；
            归属取生效归属，未归属者归入「{UNATTRIBUTED_LABEL}」；GitHub 指标按当前时间区间统计（未选区间即全量累计）；
            当前指标为 0 的自然人保留并排在末位，名次为竞争名次。点行看自然人画像。
            {repoFiltered
              ? ' ⚠️ 仓库筛选不作用于自然人维度（自然人矩阵不带仓库维度），切回「账号」维度可按仓库收窄。'
              : null}
          </>
        )}
        {updatedAt ? <span className="ml-1">数据更新于 {formatDateTime(updatedAt)}。</span> : null}
      </p>
    </Card>
  );
}
