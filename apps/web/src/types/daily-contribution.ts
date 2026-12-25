/**
 * 日粒度贡献契约镜像（后端 `providers/ports/daily-contribution.port.ts`）。
 *
 * 单独成文件而不是并入 `types/contract.ts`：本文件只服务首页「今日脉冲」，
 * 与并行改动 `contract.ts` 的其它工作互不干扰；字段与后端端口**逐字段对齐**，
 * 改任一侧必须同步另一侧。
 */

export interface DailyContributionBucket {
  /** `YYYY-MM-DD`，按请求里的 `tzOffsetMinutes` 切日 */
  date: string;
  pullRequests: number;
  commits: number;
  issues: number;
  linesChanged: number;
}

export interface DailyContributionsData {
  /** 只含**有事件**的日期，按日期升序；无事件的日期由前端补 0 */
  days: DailyContributionBucket[];
  totals: {
    pullRequests: number;
    commits: number;
    issues: number;
    linesChanged: number;
  };
  /** `github-events.json` 信封 `updatedAt`——「截至哪一刻的采集结果」 */
  updatedAt: string;
}
