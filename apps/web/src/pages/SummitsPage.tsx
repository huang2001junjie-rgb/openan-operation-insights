import { useEffect, useMemo, useRef, useState } from 'react';
import { PageHeading } from '@/components/layout/PageHeading';
import { Skeleton } from '@/components/ui/Skeleton';
import { EmptyState, ErrorState } from '@/components/ui/States';
import { SummitLedgerStrip } from '@/features/summits/SummitLedgerStrip';
import { SummitTimeline } from '@/features/summits/SummitTimeline';
import { sortByStart } from '@/features/summits/summit-display';
import { isSummitDetail, useSummits } from '@/hooks/useSummits';

export function SummitsPage() {
  const query = useSummits({ includeDetail: true, pageSize: 100 });
  const rows = query.data?.items ?? [];
  const summits = useMemo(() => sortByStart(rows.filter(isSummitDetail)), [rows]);

  const upcoming = useMemo(() => summits.filter((summit) => summit.isUpcoming), [summits]);
  const past = useMemo(() => summits.filter((summit) => !summit.isUpcoming), [summits]);

  /** 默认展开下一场；没有未开始的展会时展开最近一场已参展的。**可以同时展开多场。** */
  const defaultId = upcoming[0]?.id ?? past[past.length - 1]?.id ?? null;
  const [expandedIds, setExpandedIds] = useState<string[]>([]);
  const initialized = useRef(false);

  useEffect(() => {
    if (summits.length === 0) return;
    if (!initialized.current) {
      // 只在首次拿到数据时播种默认展开项：用户手动全部收起后，不该被下一次 refetch 又弹开
      initialized.current = true;
      setExpandedIds(defaultId ? [defaultId] : []);
      return;
    }
    // 数据刷新后丢掉已不存在的展会
    setExpandedIds((current) => current.filter((id) => summits.some((summit) => summit.id === id)));
  }, [summits, defaultId]);

  const handleToggle = (id: string) => {
    setExpandedIds((current) =>
      current.includes(id) ? current.filter((item) => item !== id) : [...current, id],
    );
  };

  return (
    <div className="space-y-8">
      <PageHeading
        eyebrow="Community Summits"
        title="社区参展"
        description="社区参加的行业展会，按会期从早到晚排在一条时间轴上；点任意一场展开简介与议程，详情见展会详情页。"
        meta={
          query.data ? (
            <span className="text-xs text-slate-500">
              共 <span className="numeric font-semibold text-slate-300">{query.data.total}</span> 场展会
            </span>
          ) : null
        }
      />

      {query.isLoading ? (
        <div className="space-y-6" aria-busy>
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-24 w-full rounded-2xl" />
          <Skeleton className="h-24 w-full rounded-2xl" />
          <Skeleton className="h-24 w-full rounded-2xl" />
        </div>
      ) : query.isError ? (
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      ) : summits.length === 0 ? (
        <EmptyState
          title="还没有登记展会"
          hint="在 summits.json 里补一场展会后，这里会按会期排上时间轴。"
        />
      ) : (
        <>
          <SummitLedgerStrip
            total={summits.length}
            pastCount={past.length}
            upcomingCount={upcoming.length}
          />

          <SummitTimeline summits={summits} expandedIds={expandedIds} onToggle={handleToggle} />
        </>
      )}
    </div>
  );
}
