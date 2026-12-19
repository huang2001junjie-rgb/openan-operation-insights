/**
 * 两个来源的「数据刷新时间」——各原子事实文件信封里的 `updatedAt`，
 * 即**最近一次采集写入落盘**的时刻（不是请求时刻、也不是人工维护的 home.json 时间）。
 */
export interface DataFreshness {
  /** GitHub 侧原子事实 `github-events.json` 的 updatedAt；文件未生成时为 null */
  github: string | null;
  /** Confluence 侧原子事实 `confluence-accounts.json` 的 updatedAt；文件未生成时为 null */
  confluence: string | null;
}

/**
 * 数据新鲜度端口：首页展示「GitHub / Confluence 数据分别什么时候刷新」。
 *
 * 单个来源缺失**不阻断首页**（各自返回 null，前端显示「待采集」）：
 * 首次采集前文件必然不存在，这属于预期状态而非故障。
 */
export interface DataFreshnessPort {
  getDataFreshness(): Promise<DataFreshness>;
}