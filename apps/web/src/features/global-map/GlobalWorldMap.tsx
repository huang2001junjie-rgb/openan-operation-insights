import { useMemo } from 'react';
import { EChart } from '@/components/charts/EChart';
import { echarts, type EChartsCoreOption } from '@/lib/echarts';
import { TOOLTIP_BASE } from '@/lib/chart-theme';
import { PARTNER_LOCATIONS, SITE_POINTS, SUMMIT_POINTS, type MapPoint } from './world-map-data';
import type { OrganizationCard } from '@/types/contract';
import worldGeoJson from './world.geo.json';

/** 地图已注册标记：GeoJSON 只注册一次，避免 StrictMode / 重复渲染重复注册 */
let mapRegistered = false;

function ensureMapRegistered() {
  if (mapRegistered) return;
  // GeoJSON 结构以 world.geo.json（johan/world.geo.json）为准，echarts 运行时校验。
  // 去掉南极洲：它把纬度下界从 -56° 拉到 -85.6°，在「整图完整可见」的前提下会把北半球高纬度
  // （俄罗斯 / 加拿大北部）压到画布外，也会让东亚 / 北美的东西两侧被裁。
  const source = worldGeoJson as { type: string; features: Array<{ properties?: { name?: string } }> };
  const features = source.features.filter((feature) => feature.properties?.name !== 'Antarctica');
  echarts.registerMap('world', { type: 'FeatureCollection', features } as never);
  mapRegistered = true;
}

export type MapMode = 'partners' | 'sites' | 'summits';

/** 各类别的标点样式（与侧栏圆点、Segmented 语义一致） */
const MODE_STYLE: Record<
  MapMode,
  { color: string; ripple: boolean }
> = {
  partners: { color: '#4b96ff', ripple: false },
  sites: { color: '#14b8a6', ripple: true },
  summits: { color: '#f59e0b', ripple: false },
};

const POINTS_BY_MODE: Record<MapMode, MapPoint[]> = {
  partners: [],
  sites: SITE_POINTS,
  summits: SUMMIT_POINTS,
};

interface GlobalWorldMapProps {
  /** 合作伙伴（= 组织墙在榜组织，type !== individual，已排除运营口径外的组织）；未落点（organizations.json 新增组织）的不在图上出现 */
  partners: OrganizationCard[];
  /** 当前地图展示类别：合作伙伴 / 局点 / 参会 各一张地图，由页面切换 */
  mode: MapMode;
  /** 侧栏当前聚焦的国家（可选）：仅高亮该国的标点 */
  focusedCountry: string | null;
}

function resolvePartnerPoints(partners: OrganizationCard[]): MapPoint[] {
  return partners
    .map((org) => {
      const loc = PARTNER_LOCATIONS[org.orgId];
      if (!loc) return null;
      // 城市名已含国家内定位信息，国家列只作高亮/聚合维度
      const point: MapPoint = { id: org.orgId, name: org.name, ...loc };
      if (org.logoUrl) point.logoUrl = org.logoUrl;
      return point;
    })
    .filter((p): p is MapPoint => p !== null);
}

/** tooltip 单条目：有 logo 展示 logo，否则展示类别圆点；cityZh 为空（名称已含地点）时不重复展示 */
function tooltipRow(p: MapPoint, color: string): string {
  const icon = p.logoUrl
    ? `<img src="${p.logoUrl}" width="48" height="48" style="display:inline-block;width:48px;height:48px;object-fit:contain;border-radius:8px;background:#fff;border:1px solid rgba(22,35,61,0.08);vertical-align:-12px;margin-right:14px" alt="" />`
    : `<span style="display:inline-block;width:16px;height:16px;border-radius:50%;background:${color};margin-right:16px;vertical-align:2px"></span>`;
  const city = p.cityZh ? `<span style="color:#67748a;margin-left:10px">${p.cityZh}</span>` : '';
  return `<div style="display:flex;align-items:center;gap:2px;font-size:24px;line-height:2.2">${icon}${p.name}${city}</div>`;
}

/**
 * 全球视角世界地图（单类别）：
 * - 当前类别的所在国家整体高亮，其余国家浅灰底；
 * - 悬停国家按国家聚合直接显示条目（名称 + logo + 城市）；
 * - GeoJSON 本地打包，局域网离线可渲染。
 */
export function GlobalWorldMap({ partners, mode, focusedCountry }: GlobalWorldMapProps) {
  ensureMapRegistered();

  const partnerPoints = useMemo(() => resolvePartnerPoints(partners), [partners]);
  const activePoints = mode === 'partners' ? partnerPoints : POINTS_BY_MODE[mode];
  const style = MODE_STYLE[mode];

  /** 地图高亮国家 = 当前类别所在国 */
  const highlightedCountries = useMemo(
    () => [...new Set(activePoints.map((p) => p.country))],
    [activePoints],
  );

  const option = useMemo<EChartsCoreOption>(() => {
    const regions = highlightedCountries.map((name) => ({
      name,
      itemStyle: { areaColor: 'rgba(75,150,255,0.30)' },
      emphasis: { itemStyle: { areaColor: 'rgba(75,150,255,0.45)' } },
    }));

    const points = activePoints.filter((p) => !focusedCountry || p.country === focusedCountry);

    /** 国家区域 hover（componentType='geo'）按国家聚合显示条目；标点 hover 显示单条 */
    const formatter = (params: unknown) => {
      const p = params as { seriesType?: string; componentType?: string; name?: string };
      if (p.componentType === 'geo' || p.seriesType === 'map') {
        const entries = activePoints.filter((x) => x.country === p.name);
        // 无条目的国家不展示任何 tooltip
        if (entries.length === 0) return null;
        const countryZh = entries[0].countryZh;
        const lines = [
          `<div style="font-weight:600;font-size:28px;margin-bottom:14px">${countryZh}</div>`,
          ...entries.map((x) => tooltipRow(x, style.color)),
        ];
        return lines.join('');
      }
      const marker = p as { data?: { name?: string } };
      return marker.data?.name ?? '';
    };

    return {
      tooltip: {
        ...TOOLTIP_BASE,
        trigger: 'item',
        enterable: true,
        formatter,
      },
      geo: {
        map: 'world',
        roam: false,
        // 整图完整可见：zoom 必须是 1，且四边留白交给容器。原先 `zoom: 1.3` + `top 2% / bottom 10%`
        // 会以中心为轴放大 1.3 倍，把日本（东侧）、加拿大（西侧）与俄罗斯 / 加拿大北部裁出画布。
        zoom: 1,
        left: 0,
        right: 0,
        top: 0,
        bottom: 0,
        // geo 区域 hover 的 tooltip 只认组件级 tooltip（全局 formatter 对 geo 不生效）
        tooltip: {
          show: true,
          formatter,
        },
        label: { show: false },
        itemStyle: {
          areaColor: 'rgba(103,116,138,0.10)',
          borderColor: 'rgba(22,35,61,0.16)',
          borderWidth: 0.6,
        },
        emphasis: {
          label: { show: false },
          itemStyle: { areaColor: 'rgba(103,116,138,0.18)' },
        },
        regions,
      },
      series: [
        style.ripple
          ? {
              name: 'points',
              type: 'effectScatter',
              coordinateSystem: 'geo',
              data: points.map((p) => ({ name: p.name, value: [...p.coord, 1] as number[] })),
              symbolSize: 10,
              rippleEffect: { brushType: 'stroke', scale: 3 },
              itemStyle: { color: style.color, borderColor: '#fff', borderWidth: 1 },
              emphasis: { scale: 1.6 },
              zlevel: 3,
            }
          : {
              name: 'points',
              type: 'scatter',
              coordinateSystem: 'geo',
              data: points.map((p) => ({ name: p.name, value: [...p.coord, 1] as number[] })),
              symbolSize: 10,
              itemStyle: { color: style.color, borderColor: '#fff', borderWidth: 1 },
              emphasis: { scale: 1.6 },
              zlevel: 2,
            },
      ],
    };
  }, [highlightedCountries, focusedCountry, activePoints, style]);

  return <EChart option={option} height={380} ariaLabel="全球视角世界地图" />;
}
