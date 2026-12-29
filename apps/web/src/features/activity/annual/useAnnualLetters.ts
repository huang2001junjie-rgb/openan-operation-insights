import { useQueries, useQuery } from '@tanstack/react-query';
import { apiGet } from '@/lib/api-client';
import { queryKeys } from '@/hooks/query-keys';
import type {
  OrganizationContribution,
  OrganizationWiki,
  PersonContributionsData,
  RepoContribution,
} from '@/types/contract';
import type { AnnualRange } from './letter';

/**
 * 年度贡献函的数据装配（ADR-0028）：**零新端点、零契约变更**。
 *
 * - 组织级：GitHub 四项走 `/contributions`（区间入参）、Confluence 三项走 `/wiki`（恒全历史，不传区间）；
 *   仓库清单走 `/repo-contributions`——它**不接受 repoIds、但接受 orgIds**，而 `RepoContribution` 行
 *   **不带 orgId**，故按组织**逐个**请求才能把仓库归到组织名下。
 * - 个人级：`/person-contributions` 是单人端点，故按选中自然人逐个请求。
 * - queryKey 与页面既有 hook **同源**（`queryKeys.contributions` / `wiki` / `repoContributions` /
 *   `personContributions`），故同参数下缓存互通、同一区间必然同值。
 *
 * ⚠️ **刻意不用页面那几个带 `placeholderData: keepPreviousData` 的 hook**：换年份 / 换对象重新生成时，
 * keepPreviousData 会让新 key 先返回**旧参数的数据**且 `isLoading` 为 false——贡献函会短暂显示上一年的数字。
 * 信里的数字要进别人的绩效材料，宁可显示「取数中」也不能显示旧值。
 */
export interface AnnualQueryState {
  isLoading: boolean;
  isFetching: boolean;
  isError: boolean;
  error: unknown;
  refetch: () => void;
}

export interface AnnualOrgData extends AnnualQueryState {
  contributions: OrganizationContribution[] | undefined;
  wiki: OrganizationWiki[] | undefined;
  /** orgId → 年度参与仓库全名清单（未取到则无该键） */
  reposByOrg: Map<string, string[]>;
}

export function useAnnualOrgData(
  orgIds: string[],
  range: AnnualRange,
  enabled: boolean,
): AnnualOrgData {
  const active = enabled && orgIds.length > 0;

  const contributions = useQuery({
    queryKey: queryKeys.contributions({ orgIds, from: range.from, to: range.to }),
    queryFn: ({ signal }) =>
      apiGet<OrganizationContribution[]>('/contributions', {
        params: {
          orgIds,
          from: range.from,
          to: range.to,
          sortBy: 'pullRequests',
          order: 'desc',
        },
        signal,
      }),
    enabled: active,
  });

  const wiki = useQuery({
    queryKey: queryKeys.wiki({ orgIds }),
    queryFn: ({ signal }) =>
      apiGet<OrganizationWiki[]>('/wiki', {
        params: { orgIds, sortBy: 'requirements', order: 'desc' },
        signal,
      }),
    enabled: active,
  });

  const repoQueries = useQueries({
    queries: orgIds.map((orgId) => ({
      queryKey: queryKeys.repoContributions({ orgIds: [orgId], from: range.from, to: range.to }),
      queryFn: ({ signal }: { signal: AbortSignal }) =>
        apiGet<RepoContribution[]>('/repo-contributions', {
          params: {
            orgIds: [orgId],
            from: range.from,
            to: range.to,
            sortBy: 'commits',
            order: 'desc',
          },
          signal,
        }),
      enabled: active,
      staleTime: 10 * 60_000,
    })),
  });

  const reposByOrg = new Map<string, string[]>();
  orgIds.forEach((orgId, index) => {
    const rows = repoQueries[index]?.data;
    if (rows) reposByOrg.set(orgId, rows.map((row) => row.repoId));
  });

  const failed = repoQueries.find((query) => query.isError);
  return {
    contributions: contributions.data,
    wiki: wiki.data,
    reposByOrg,
    isLoading: contributions.isLoading || wiki.isLoading || repoQueries.some((q) => q.isLoading),
    isFetching: contributions.isFetching || wiki.isFetching || repoQueries.some((q) => q.isFetching),
    isError: contributions.isError || wiki.isError || Boolean(failed),
    error: contributions.error ?? wiki.error ?? failed?.error ?? null,
    refetch: () => {
      void contributions.refetch();
      void wiki.refetch();
      for (const query of repoQueries) void query.refetch();
    },
  };
}

export interface AnnualPersonData extends AnnualQueryState {
  /** 与入参 personIds 同序；未取到为 null */
  persons: (PersonContributionsData | null)[];
}
export function useAnnualPersonData(
  personIds: string[],
  range: AnnualRange,
  enabled: boolean,
): AnnualPersonData {
  const active = enabled && personIds.length > 0;
  const queries = useQueries({
    queries: personIds.map((personId) => ({
      queryKey: queryKeys.personContributions({ personId, from: range.from, to: range.to }),
      queryFn: () =>
        apiGet<PersonContributionsData>('/person-contributions', {
          params: { personId, from: range.from, to: range.to },
        }),
      enabled: active,
    })),
  });

  const failed = queries.find((query) => query.isError);
  return {
    persons: personIds.map((_, index) => queries[index]?.data ?? null),
    isLoading: queries.some((query) => query.isLoading),
    isFetching: queries.some((query) => query.isFetching),
    isError: Boolean(failed),
    error: failed?.error ?? null,
    refetch: () => {
      for (const query of queries) void query.refetch();
    },
  };
}

/**
 * 组织排名的分母来源：**全量组织**的 GitHub 四项（不带 `orgIds`，否则分母只剩所选组织）。
 *
 * 排名本身由 `features/activity/ranking.ts` 的既有实现算出（与榜单 / 画像卡同源），
 * 本 hook 只负责把「参与排名的全体」取回来。伪组织 `unattributed` 由调用方从分母里剔除。
 */
export function useAnnualOrgRankData(range: AnnualRange, enabled: boolean) {
  return useQuery({
    queryKey: queryKeys.contributions({ from: range.from, to: range.to }),
    queryFn: ({ signal }) =>
      apiGet<OrganizationContribution[]>('/contributions', {
        params: { from: range.from, to: range.to, sortBy: 'commits', order: 'desc' },
        signal,
      }),
    enabled,
  });
}
