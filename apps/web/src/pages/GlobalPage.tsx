import { useMemo, useState } from 'react';
import { AsyncState } from '@/components/ui/AsyncState';
import { SkeletonList } from '@/components/ui/Skeleton';
import { IconGlobe, IconPin, IconSparkle } from '@/components/icons';
import { GlobalWorldMap, type MapMode } from '@/features/global-map/GlobalWorldMap';
import { ModePicker, type ModePickerOption } from '@/features/global-map/ModePicker';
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

/** 按国家聚合索引条目（保持首现顺序） */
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

/** 三个视图各自的名称、量词、图版主色（与地图标点同色） */
const MODE_META: Record<
  MapMode,
  { label: string; unit: string; color: string; icon: typeof IconGlobe }
> = {
  partners: { label: '合作伙伴', unit: '家', color: '#4b96ff', icon: IconGlobe },
  sites: { label: '局点', unit: '个', color: '#14b8a6', icon: IconPin },
  summits: { label: '参会', unit: '场', color: '#f59e0b', icon: IconSparkle },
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

  /** 图版左上角下拉的三个视图（计数随数据实时变化） */
  const modeOptions = useMemo<ModePickerOption[]>(() => {
    const counts: Record<MapMode, number> = {
      partners: partners.length,
      sites: SITE_POINTS.length,
      summits: SUMMIT_POINTS.length,
    };
    return (['partners', 'sites', 'summits'] as MapMode[]).map((value) => ({
      value,
      label: MODE_META[value].label,
      count: counts[value],
      unit: MODE_META[value].unit,
      color: MODE_META[value].color,
      icon: MODE_META[value].icon,
    }));
  }, [partners.length]);

  const toggleCountry = (country: string) =>
    setFocusedCountry((current) => (current === country ? null : country));

  return (
    <div className="space-y-6">
      <header className="reveal">
        <p className="text-xs font-medium text-slate-500">Global View</p>
        <h1 className="mt-1.5 font-display text-3xl font-semibold tracking-tight text-slate-50 sm:text-[2.25rem] sm:leading-[1.15]">
          全球视角
        </h1>
      </header>

      <AsyncState
        isLoading={organizations.isLoading}
        isError={organizations.isError}
        error={organizations.error}
        onRetry={() => void organizations.refetch()}
        skeleton={
          <div className="rounded-2xl bg-white p-5 shadow-card">
            <SkeletonList rows={6} />
          </div>
        }
      >
        <div className="space-y-8">
          {/* ── 图版：当前视图的整幅世界地图（浅色底板，与页面同一套浅色主题） ── */}
          <section
            aria-label="世界地图"
            className="overflow-hidden rounded-2xl border border-ink-600 bg-white shadow-card"
          >
            <div className="px-4 pb-1 pt-3">
              <ModePicker options={modeOptions} value={mode} onChange={setMode} />
            </div>
            <div className="h-[300px] sm:h-[420px] lg:h-[520px]">
              <GlobalWorldMap
                partners={partners}
                mode={mode}
                focusedCountry={focusedCountry}
                height="100%"
              />
            </div>
          </section>

          {/* ── 国家索引：每个国家一栏，顶部色条标识所属视图，点击即在地图上聚焦 ── */}
          <section aria-label="国家索引">
            <ul className="grid gap-x-8 gap-y-8 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {groups.map((group) => {
                const active = focusedCountry === group.country;
                const dimmed = focusedCountry !== null && !active;
                return (
                  <li key={group.country}>
                    <button
                      type="button"
                      aria-pressed={active}
                      onClick={() => toggleCountry(group.country)}
                      title="点击在地图上聚焦该国"
                      className={cn(
                        'block w-full rounded-xl px-3 pb-3 pt-3 text-left transition-colors duration-200',
                        active ? 'bg-white shadow-card' : 'hover:bg-white/70',
                        dimmed && 'opacity-50 hover:opacity-100',
                      )}
                    >
                      <span
                        className="block h-[2px] w-full"
                        style={{ backgroundColor: meta.color, opacity: active ? 1 : 0.4 }}
                      />
                      <span className="mt-3 flex items-baseline gap-3">
                        <span className="font-display text-2xl font-semibold text-slate-50">
                          {group.countryZh}
                        </span>
                        <span className="numeric ml-auto text-sm text-slate-500">
                          {group.items.length}
                        </span>
                      </span>
                      <span className="mt-3 block space-y-2">
                        {group.items.map((item) => (
                          <span key={item.name} className="flex items-center gap-2.5 text-sm text-slate-300">
                            {item.logoUrl ? (
                              <img
                                src={item.logoUrl}
                                alt=""
                                className="h-7 w-7 shrink-0 rounded-md object-contain"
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

            <div className="mt-6 flex flex-wrap items-center gap-x-6 gap-y-3">
              {focusedCountry ? (
                <button
                  type="button"
                  onClick={() => setFocusedCountry(null)}
                  className="rounded-xl border border-ink-950/10 px-3 py-2 text-xs text-slate-400 transition-colors hover:text-slate-200"
                >
                  清除聚焦，显示全部国家
                </button>
              ) : null}

              {mode === 'partners' && unlocated.length > 0 ? (
                <p className="text-xs leading-relaxed text-slate-500">
                  另有 {unlocated.length} 家组织暂无落点数据：{unlocated.map((o) => o.name).join('、')}
                </p>
              ) : null}
            </div>
          </section>
        </div>
      </AsyncState>
    </div>
  );
}
