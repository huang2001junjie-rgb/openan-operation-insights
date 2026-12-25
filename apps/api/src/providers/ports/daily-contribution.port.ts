/**
 * 日粒度贡献出参端口（`GET /api/contributions/daily`）。
 *
 * - 由 `github-events.json`（GitHub 侧唯一原子事实）**读时派生**、不落盘；
 * - 口径与组织级 / 仓库级**同源**：作者缺失的事件整体跳过（人物口径）、bot 的量照常计入，
 *   因此「所有日期求和 ≡ 同区间的组织级合计」（在同区间、同筛选下）；
 * - `from` / `to` 沿用 ADR-0018 的半开区间与**唯一谓词** `filterEventsByRange`；
 * - **日界由调用方决定**：后端不做时区解析（ADR-0018 决策），只按 `tzOffsetMinutes`
 *   做一次加法再取 UTC 日期部分——前端传 `480` 即 Asia/Shanghai。缺省 `0` ≡ UTC。
 */

export interface DailyContributionQuery {
  /** 组织筛选（生效归属 `effectiveOrgId`）：缺省/空 ≡ 不按组织收窄 */
  orgIds?: string[];
  /** 仓库筛选（`owner/repo` 全名）：缺省/空 ≡ 不按仓库收窄 */
  repoIds?: string[];
  from?: string;
  to?: string;
  /** 日界偏移（分钟，东为正）。缺省 0 ≡ UTC；前端按 Asia/Shanghai 传 480 */
  tzOffsetMinutes?: number;
}

export interface DailyContributionBucket {
  /** `YYYY-MM-DD`，按 `tzOffsetMinutes` 切日 */
  date: string;
  pullRequests: number;
  commits: number;
  issues: number;
  linesChanged: number;
}

export interface DailyContributionsData {
  /** 只含**有事件**的日期，按日期升序；无事件的日期由前端按需补 0 */
  days: DailyContributionBucket[];
  /** 区间内合计（≡ days 求和） */
  totals: {
    pullRequests: number;
    commits: number;
    issues: number;
    linesChanged: number;
  };
  /** `github-events.json` 信封 `updatedAt`——即「截至哪一刻的采集结果」，前端据此标注新鲜度 */
  updatedAt: string;
}

export interface DailyContributionPort {
  getDailyContributions(query: DailyContributionQuery): Promise<DailyContributionsData>;
}
