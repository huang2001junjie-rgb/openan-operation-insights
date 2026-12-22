/**
 * 全球视角静态数据（前端常量，非接口数据）
 *
 * 口径：
 * - 合作伙伴 = organizations.json 中 type !== individual 的组织，按组织档案 orgId 关联落点，
 *   按总部城市落点；EXCLUDED_PARTNER_IDS 为运营口径明确不展示的组织（如 LFN）；
 * - 局点 = 已交付运营商（中国运营商按省公司/总部城市落点，海外按城市落点）；
 * - 参会 = 社区参加的展会，按举办城市落点；
 * - 落点经纬度为城市级近似值，同城市多条目带少量偏移避免标点完全重叠。
 */

/** 不在全球视角展示的合作伙伴（运营口径） */
export const EXCLUDED_PARTNER_IDS: ReadonlySet<string> = new Set(['lfn']);

export interface MapPoint {
  id: string;
  name: string;
  /** GeoJSON 中的国家名（world.geo.json 的 properties.name） */
  country: string;
  countryZh: string;
  cityZh: string;
  /** 城市级近似经纬度 [lng, lat] */
  coord: [number, number];
  /** 组织 logo（/logos/...，organizations.json 的 logoUrl）；无 logo 的条目不展示图标 */
  logoUrl?: string;
}

/** 合作伙伴落点（key = organizations.json 的 orgId，value 为城市级落点） */
export const PARTNER_LOCATIONS: Record<
  string,
  Omit<MapPoint, 'id' | 'name'>
> = {
  cmcc: {
    country: 'China',
    countryZh: '中国',
    cityZh: '北京',
    coord: [116.4, 39.91],
  },
  huawei: {
    country: 'China',
    countryZh: '中国',
    cityZh: '深圳',
    coord: [114.06, 22.54],
  },
  orange: {
    country: 'France',
    countryZh: '法国',
    cityZh: '巴黎',
    coord: [2.35, 48.86],
  },
  zte: {
    country: 'China',
    countryZh: '中国',
    cityZh: '深圳',
    coord: [114.11, 22.56],
  },
  ais: {
    country: 'Thailand',
    countryZh: '泰国',
    cityZh: '曼谷',
    coord: [100.5, 13.76],
  },
  infosys: {
    country: 'India',
    countryZh: '印度',
    cityZh: '班加罗尔',
    coord: [77.59, 12.97],
  },
  asiainfo: {
    country: 'China',
    countryZh: '中国',
    cityZh: '北京',
    coord: [116.45, 39.9],
  },
  personal: {
    country: 'Argentina',
    countryZh: '阿根廷',
    cityZh: '布宜诺斯艾利斯',
    coord: [-58.38, -34.6],
  },
  zain: {
    country: 'Kuwait',
    countryZh: '科威特',
    cityZh: '科威特城',
    coord: [47.98, 29.37],
  },
  inspur: {
    country: 'China',
    countryZh: '中国',
    cityZh: '济南',
    coord: [117.12, 36.65],
  },
  unicom: {
    country: 'China',
    countryZh: '中国',
    cityZh: '北京',
    coord: [116.35, 39.92],
  },
  gsma: {
    country: 'United Kingdom',
    countryZh: '英国',
    cityZh: '伦敦',
    coord: [-0.13, 51.51],
  },
  eastcom: {
    country: 'China',
    countryZh: '中国',
    cityZh: '杭州',
    coord: [120.17, 30.26],
  },
  cantone: {
    country: 'China',
    countryZh: '中国',
    cityZh: '广州',
    // 与深圳（huawei / zte）拉开少量偏移，避免标点完全重叠
    coord: [113.28, 23.14],
  },
  'maroc-telecom': {
    country: 'Morocco',
    countryZh: '摩洛哥',
    cityZh: '拉巴特',
    coord: [-6.84, 34.02],
  },
};

/** 局点清单（中国局点落地显示到省份） */
export const SITE_POINTS: MapPoint[] = [
  {
    id: 'site-gdcmcc',
    name: '广东移动',
    country: 'China',
    countryZh: '中国',
    cityZh: '广东',
    coord: [113.26, 23.13],
  },
  {
    id: 'site-fjcmcc',
    name: '福建移动',
    country: 'China',
    countryZh: '中国',
    cityZh: '福建',
    coord: [119.3, 26.08],
  },
  {
    id: 'site-hncmcc',
    name: '河南移动',
    country: 'China',
    countryZh: '中国',
    cityZh: '河南',
    coord: [113.65, 34.76],
  },
  {
    id: 'site-orange-bcn',
    name: 'Orange',
    country: 'Spain',
    countryZh: '西班牙',
    cityZh: '巴塞罗那',
    coord: [2.17, 41.39],
  },
  {
    id: 'site-vdf-ist',
    name: 'Vodafone',
    country: 'Turkey',
    countryZh: '土耳其',
    cityZh: '伊斯坦布尔',
    coord: [28.98, 41.01],
  },
];

/** 参会清单：社区参加的展会，按举办城市落点（展会名已含城市，cityZh 留空避免重复） */
export const SUMMIT_POINTS: MapPoint[] = [
  {
    id: 'summit-mwc-bcn',
    name: 'MWC 巴塞罗那',
    country: 'Spain',
    countryZh: '西班牙',
    cityZh: '',
    coord: [2.17, 41.39],
  },
  {
    id: 'summit-mwc-sh',
    name: 'MWC 上海',
    country: 'China',
    countryZh: '中国',
    cityZh: '',
    coord: [121.47, 31.23],
  },
  {
    id: 'summit-ones-tokyo',
    name: 'ONES 东京',
    country: 'Japan',
    countryZh: '日本',
    cityZh: '',
    coord: [139.69, 35.69],
  },
];
