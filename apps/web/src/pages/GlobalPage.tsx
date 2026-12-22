import { useMemo, useState } from 'react';
import { AsyncState } from '@/components/ui/AsyncState';
import { Segmented } from '@/components/ui/Segmented';
import { SkeletonList } from '@/components/ui/Skeleton';
import { IconGlobe, IconPin, IconSparkle } from '@/components/icons';
import { GlobalWorldMap, type MapMode } from '@/features/global-map/GlobalWorldMap';
import {
  EXCLUDED_PARTNER_IDS,
  PARTNER_LOCATIONS,
  SITE_POINTS,
  SUMMIT_POINTS,
  type MapPoint,
} from '@/features/global-map/world-map-data';
import { useContributingOrganizations } from '@/hooks/useHomeSummary';
import { cn } from '@/lib/cn';
import type { OrganizationCard } from '@/types/contract';

interface LocatedPartner extends OrganizationCard {
  country: string;
  countryZh: string;
  cityZh: string;
  coord: [number, number];
}

function locatePartners(orgs: OrganizationCard[]): LocatedPartner[] {
  return orgs
    .map((org) => {
      const loc = PARTNER_LOCATIONS[org.orgId];
      return loc ? { ...org, ...loc } : null;
    })
    .filter((p): p is LocatedPartner => p !== null);
}

/** 按国家聚合侧栏条目（保持首现顺序） */
function groupByCountry<T extends { country: string; countryZh: string; cityZh: string }>(
  items: T[],
): Array<{ country: string; countryZh: string; items: T[] }> {
  const map = new Map<string, { country: string; countryZh: string; items: T[] }>();
  for (const item of items) {
    const entry = map.get(item.country) ?? { country: item.country, countryZh: item.countryZh, items: [] };
    entry.items.push(item);
    map.set(item.country, entry);
  }
  return [...map.values()];
}

const MODE_META: Record<MapMode, { label: string; unit: string; markerClass: string }> = {
  partners: { label: '合作伙伴', unit: '家', markerClass: 'bg-[#4b96ff]' },
  sites: { label: '局点', unit: '个', markerClass: 'bg-[#14b8a6]' },
  summits: { label: '参会', unit: '场', markerClass: 'bg-[#f59e0b]' },
};

export function GlobalPage() {
  const organizations = useContributingOrganizations();
  const [mode, setMode] = useState<MapMode>('partners');
  const [focusedCountry, setFocusedCountry] = useState<string | null>(null);

  /** 合作伙伴 = 组织墙在榜组织（type !== individual，不含运营口径排除的组织），按组织档案关联落点 */
  const partners = useMemo(
    () =>
      locatePartners(
        (organizations.data ?? []).filter(
          (org) => org.type !== 'individual' && !EXCLUDED_PARTNER_IDS.has(org.orgId),
        ),
      ),
    [organizations.data],
  );
  const unlocated = (organizations.data ?? []).filter(
    (org) =>
      org.type !== 'individual' &&
      !EXCLUDED_PARTNER_IDS.has(org.orgId) &&
      !PARTNER_LOCATIONS[org.orgId],
  );

  const meta = MODE_META[mode];
  const items: Array<MapPoint | LocatedPartner> =
    mode === 'partners' ? partners : mode === 'sites' ? SITE_POINTS : SUMMIT_POINTS;
  const groups = useMemo(() => groupByCountry(items), [items]);

  const toggleCountry = (country: string) =>
    setFocusedCountry((current) => (current === country ? null : country));

  return (
    <div className="space-y-8">
      <header className="reveal flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
        <div className="min-w-0">
          <p className="text-[0.7rem] font-semibold uppercase tracking-[0.22em] text-brand-400/90">
            Global View
          </p>
          <h1 className="mt-2 text-2xl font-semibold tracking-tight text-slate-50 sm:text-[1.75rem]">
            全球视角
          </h1>
          <p className="mt-2.5 max-w-2xl text-sm leading-relaxed text-slate-400">
            世界地图呈现合作伙伴、交付局点与参会展会的全球分布（三个视图可切换）：
            有条目分布的国家整体高亮，条目按所在城市落点；悬停国家直接查看条目明细（名称与 logo）。
          </p>
        </div>
        {/* 视图切换：合作伙伴 / 局点 / 参会 各一张地图 */}
        <Segmented<MapMode>
          options={[
            { value: 'partners', label: '合作伙伴', count: partners.length },
            { value: 'sites', label: '局点', count: SITE_POINTS.length },
            { value: 'summits', label: '参会', count: SUMMIT_POINTS.length },
          ]}
          value={mode}
          onChange={setMode}
        />
      </header>

      <AsyncState
        isLoading={organizations.isLoading}
        isError={organizations.isError}
        error={organizations.error}
        onRetry={() => void organizations.refetch()}
        skeleton={
          <div className="glass-card p-5">
            <SkeletonList rows={6} />
          </div>
        }
      >
        <div className="grid items-start gap-5 lg:grid-cols-[430px_minmax(0,1fr)]">
          {/* ── 左侧：当前视图的国家清单 ─────────────────── */}
          <aside className="glass-card space-y-4 p-4">
            <div className="flex items-center gap-2.5">
              {mode === 'partners' ? (
                <IconGlobe width={22} height={22} className="text-brand-600" />
              ) : mode === 'sites' ? (
                <IconPin width={22} height={22} className="text-teal-500" />
              ) : (
                <IconSparkle width={22} height={22} className="text-amber-500" />
              )}
              <h2 className="text-lg font-semibold text-slate-100">{meta.label}</h2>
              <span className="numeric ml-auto text-base text-slate-500">
                {items.length} {meta.unit}
              </span>
            </div>

            <ul className="space-y-1">
              {groups.map((group) => {
                const active = focusedCountry === group.country;
                return (
                  <li key={group.country}>
                    <button
                      type="button"
                      onClick={() => toggleCountry(group.country)}
                      className={cn(
                        'w-full rounded-xl px-2.5 py-2 text-left transition-colors',
                        active
                          ? 'bg-ink-950/[0.06] text-slate-50'
                          : 'text-slate-300 hover:bg-ink-950/[0.04] hover:text-slate-100',
                      )}
                      title="点击在地图上聚焦该国"
                    >
                      <span className="flex items-center gap-3">
                        <span className={cn('h-3.5 w-3.5 shrink-0 rounded-full', meta.markerClass)} />
                        <span className="text-2xl font-semibold">{group.countryZh}</span>
                        <span className="numeric ml-auto text-base text-slate-500">
                          {group.items.length}
                        </span>
                      </span>
                      <span className="mt-2 block space-y-2 pl-6">
                        {group.items.map((item) => (
                          <span key={item.name} className="flex items-center gap-3 text-xl text-slate-500">
                            {item.logoUrl ? (
                              <img
                                src={item.logoUrl}
                                alt=""
                                className="h-10 w-10 shrink-0 rounded-lg object-contain"
                              />
                            ) : null}
                            <span className="truncate">
                              {item.name}
                              {item.cityZh ? ` · ${item.cityZh}` : ''}
                            </span>
                          </span>
                        ))}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>

            {mode === 'partners' && unlocated.length > 0 ? (
              <p className="text-xs leading-relaxed text-slate-500">
                另有 {unlocated.length} 家组织暂无落点数据：{unlocated.map((o) => o.name).join('、')}
              </p>
            ) : null}

            {focusedCountry ? (
              <button
                type="button"
                onClick={() => setFocusedCountry(null)}
                className="w-full rounded-xl border border-ink-950/10 px-3 py-2 text-xs text-slate-400 transition-colors hover:text-slate-200"
              >
                清除聚焦，显示全部国家
              </button>
            ) : null}
          </aside>

          {/* ── 右侧：当前视图的世界地图 ─────────────────────── */}
          <section aria-label="世界地图" className="glass-card p-4">
            <GlobalWorldMap partners={partners} mode={mode} focusedCountry={focusedCountry} />
          </section>
        </div>
      </AsyncState>
    </div>
  );
}
