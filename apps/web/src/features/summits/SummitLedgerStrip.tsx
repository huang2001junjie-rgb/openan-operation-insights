export interface SummitLedgerStripProps {
  total: number;
  pastCount: number;
  upcomingCount: number;
}

function Item({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline gap-2">
      <dt className="text-xs text-slate-500">{label}</dt>
      <dd className="numeric text-sm font-semibold text-slate-100">{value}</dd>
    </div>
  );
}

/**
 * 台账行：只交代「办了几场、几场已参展、几场即将召开」。
 * 参会人数与参会组织不在这里——它们属于展会详情页，卡片上不重复。
 */
export function SummitLedgerStrip({ total, pastCount, upcomingCount }: SummitLedgerStripProps) {
  return (
    <dl className="flex flex-wrap items-baseline gap-x-8 gap-y-2 border-y border-ink-950/[0.07] py-3.5">
      <Item label="展会" value={`${total} 场`} />
      <Item label="已参展" value={`${pastCount} 场`} />
      <Item label="即将召开" value={`${upcomingCount} 场`} />
    </dl>
  );
}
