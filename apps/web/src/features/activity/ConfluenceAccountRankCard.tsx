import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Card, CardTitle } from '@/components/ui/Card';
import { AsyncState } from '@/components/ui/AsyncState';
import { Skeleton } from '@/components/ui/Skeleton';
import { IconBolt } from '@/components/icons';
import { usePersonCandidates, usePersonRank } from '@/hooks/usePerson';
import { cn } from '@/lib/cn';
import { formatDateTime, formatNumber, initialsOf } from '@/lib/format';
import type { ConfluenceAccountView, Organization, PersonRankItem } from '@/types/contract';
import { ORG_UNATTRIBUTED, UNATTRIBUTED_LABEL } from './org-display';
import {
  CONFLUENCE_METRIC_NAME,
  CONFLUENCE_METRIC_UNIT,
  type ConfluenceMetricKey,
} from './metrics';
import { rankEntries } from './ranking';
import { RankPager, useRankPager } from './RankPager';
import { RankDimensionSwitch, type RankDimension } from './RankDimensionSwitch';
import { PersonRankList } from './PersonRankList';
import { withPersonModeTarget, type PersonModeTarget } from './person-mode-link';

export interface ConfluenceAccountRankCardProps {
  /** 账号级 Confluence 明细（含生效归属，见 ADR-0010；`claimedBy` 见 ADR-0027） */
  accounts?: ConfluenceAccountView[];
  /** 组织档案：用于把 effectiveOrgId 解析成组织名与组织 logo（缩小版） */
  organizations: Organization[];
  /** 排行口径：由页面持有，与「成果贡献分布」共用同一个选择器 */
  metric: ConfluenceMetricKey;
  isLoading: boolean;
  isError: boolean;
  error?: unknown;
  onRetry?: () => void;
  /** 数据更新时间（来自组织级/wiki）用于卡脚口径说明 */
  updatedAt?: string;
  /** 组织视角已选组织（多选）：自然人维度按生效归属在**前端**收窄 */
  orgIds?: string[];
}

/**
 * 个人维度 Confluence 成果排行：右上角可切**排行主体**——「账号」或「自然人」。
 * 信息行**只有四项**、且在一行内：账号名 · 认领人姓名（不写「认领人」三字）· 组织 · 组织 logo（缩小版）；
 * 其下是进度条。两个维度同形态：分页、保留零值、竞争名次、点击跳个人视角；Confluence 侧恒全历史。
 */
export function ConfluenceAccountRankCard({
  accounts,
  organizations,
  metric,
  isLoading,
  isError,
  error,
  onRetry,
  updatedAt,
  orgIds,
}: ConfluenceAccountRankCardProps) {
  const [, setSearchParams] = useSearchParams();
  const [dimension, setDimension] = useState<RankDimension>('account');
  const jump = (target: PersonModeTarget) => {
    setSearchParams((prev) => withPersonModeTarget(prev, target));
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const ranking = useMemo(
    () =>
      rankEntries(
        accounts ?? [],
        (item) => item.confluence[metric] ?? 0,
        (item) => item.accountId,
      ),
    [accounts, metric],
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

  /** 自然人维度：Confluence 三项恒全历史，故不传区间 */
  const personRankQuery = usePersonRank({}, dimension === 'person');
  const candidatesQuery = usePersonCandidates();
  const scopedPersons = useMemo(() => {
    const list = personRankQuery.data?.rank ?? [];
    if (!orgIds || orgIds.length === 0) return list;
    const whitelist = new Set(orgIds);
    return list.filter((item) => whitelist.has(item.effectiveOrgId));
  }, [personRankQuery.data, orgIds]);
  const personValueOf = useMemo(
    () => (item: PersonRankItem) => item.confluence[metric] ?? 0,
    [metric],
  );
  /** personId → 名下 Confluence 账号名（账号展示名；accountId 是不透明 ID，不适合当「账号名」） */
  const accountNamesByPersonId = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const account of candidatesQuery.data?.confluenceAccounts ?? []) {
      const name = account.displayName ?? account.accountKey;
      for (const owner of account.persons) {
        const list = map.get(owner.personId) ?? [];
        if (!list.includes(name)) list.push(name);
        map.set(owner.personId, list);
      }
    }
    return map;
  }, [candidatesQuery.data]);

  return (
    <Card className="reveal flex h-full flex-col">
      <CardTitle
        title="个人成果排行"
        description={
          dimension === 'account'
            ? `按${CONFLUENCE_METRIC_NAME[metric]}列出全部 ${ranking.length} 个 Confluence 账号（每页 ${pager.pageSize} 个）`
            : `按${CONFLUENCE_METRIC_NAME[metric]}列出全部 ${scopedPersons.length} 位已认领自然人`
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
            unit={CONFLUENCE_METRIC_UNIT[metric]}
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
            emptyTitle="当前条件下暂无 Confluence 账号数据"
            emptyHint="切换其他指标，或调整组织筛选后再看。"
            skeleton={
              <div className="space-y-3.5 pt-1">
                {Array.from({ length: 6 }).map((_, index) => (
                  <div key={index} className="flex items-center gap-3">
                    <Skeleton className="h-9 w-9 shrink-0 rounded-xl" />
                    <div className="flex-1 space-y-2">
                      <Skeleton className="h-4" style={{ width: `${86 - index * 9}%` }} />
                      <Skeleton className="h-1.5 rounded-full" style={{ width: `${68 - index * 9}%` }} />
                    </div>
                  </div>
                ))}
              </div>
            }
          >
            <ol className="space-y-1.5" aria-label="个人 Confluence 成果排行">
              {visible.map(({ item, value, rank, tieCount }) => {
                const isUnattributed = item.effectiveOrgId === ORG_UNATTRIBUTED;
                const orgLabel = isUnattributed
                  ? (orgNameById.get(ORG_UNATTRIBUTED) ?? UNATTRIBUTED_LABEL)
                  : (orgNameById.get(item.effectiveOrgId) ?? item.effectiveOrgId);
                const logoUrl = isUnattributed ? undefined : logoByOrgId.get(item.effectiveOrgId);
                const owners = item.claimedBy ?? [];
                const ratio = maxValue > 0 ? (value / maxValue) * 100 : 0;
                const isZero = value === 0;

                return (
                  <li key={item.accountId}>
                    <div
                      onClick={() =>
                        jump({ kind: 'account', source: 'confluence', accountKey: item.accountId })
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
                          title={tieCount > 1 ? `与 ${tieCount} 个账号并列第 ${rank}` : `第 ${rank} 名`}
                        >
                          {rank}
                        </span>

                        <span
                          className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-ink-950/12 bg-gradient-to-br from-brand-400/25 to-violet-400/20 text-[0.7rem] font-semibold tracking-wide text-brand-800"
                          title={item.displayName}
                        >
                          {initialsOf(item.displayName, item.accountId)}
                        </span>

                        <div className="min-w-0 flex-1">
                          {/* 信息行：账号名 · 认领人姓名 · 组织 logo（缩小版）——只这三类，不换行；组织名不显示，只在 logo 的 title 里 */}
                          <div className="flex min-w-0 items-center gap-2 overflow-hidden whitespace-nowrap">
                            <button
                              type="button"
                              onClick={(event) => {
                                event.stopPropagation();
                                jump({
                                  kind: 'account',
                                  source: 'confluence',
                                  accountKey: item.accountId,
                                });
                              }}
                              title={`查看账号 ${item.displayName} 的明细（accountId：${item.accountId}）`}
                              className="shrink-0 truncate text-[0.82rem] font-medium text-slate-100 hover:underline"
                            >
                              {item.displayName}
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
                              className="h-full rounded-full bg-gradient-to-r from-brand-600 to-accent-400 transition-[width] duration-700 ease-out group-hover:from-brand-500 group-hover:to-accent-400 motion-reduce:transition-none"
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
                            {CONFLUENCE_METRIC_UNIT[metric]}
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
            口径：Confluence 成果按账号聚合，归属为生效归属（人工认领优先于采集口径）；未归属账号归入「{UNATTRIBUTED_LABEL}」；
            本榜为全历史累计——该侧落盘的是账号级计数、无时间维度明细，区间筛选不生效；当前指标为 0 的账号保留并排在末位，名次为竞争名次（并列同名次）。点行看账号明细，点认领人姓名看自然人画像。
          </>
        ) : (
          <>
            口径：自然人维度只统计**已认领**账号的贡献（名下账号全并求和），未认领账号不计入；归属取生效归属，未归属者归入「{UNATTRIBUTED_LABEL}」；
            Confluence 侧恒为全历史累计（无时间维度，区间筛选不生效）；当前指标为 0 的自然人保留并排在末位，名次为竞争名次。点行看自然人画像。
          </>
        )}
        {updatedAt ? <span className="ml-1">数据更新于 {formatDateTime(updatedAt)}。</span> : null}
      </p>
    </Card>
  );
}
