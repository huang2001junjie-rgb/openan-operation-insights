/**
 * 活跃度页「组织贡献分布 + 个人贡献排行」**共用一套指标口径**（每个来源视图一个选择器）。
 *
 * 两个区块必须看同一个指标：分布环图回答「各组织在该指标上占多少」，排行榜回答「谁在该指标上最多」，
 * 各选各的会出现「环图说提交、榜单说 Issue」的错位。故指标选择器由页面持有一次，卡片只接收 `metric`。
 */

export type GithubMetricKey = 'pullRequests' | 'commits' | 'issues' | 'linesChanged';
export type ConfluenceMetricKey = 'requirements' | 'topicShares' | 'edits';

export interface MetricOption<T extends string> {
  value: T;
  label: string;
}

export const GITHUB_METRICS: Array<MetricOption<GithubMetricKey>> = [
  { value: 'pullRequests', label: '合并 PR' },
  { value: 'commits', label: '提交数' },
  { value: 'issues', label: 'Issue' },
  { value: 'linesChanged', label: '代码变更量' },
];

/** 排行数值右侧的单位 */
export const GITHUB_METRIC_UNIT: Record<GithubMetricKey, string> = {
  pullRequests: '个 PR',
  commits: '次提交',
  issues: '个 Issue',
  linesChanged: '行变更',
};

/** 描述句里的口径名（「按 X 统计各组织占比」） */
export const GITHUB_METRIC_NAME: Record<GithubMetricKey, string> = {
  pullRequests: '合并 PR 数',
  commits: '提交数',
  issues: 'Issue 数',
  linesChanged: '代码变更量',
};

/** 环形图圆心文案（与所选口径一致，避免读成固定是提交） */
export const GITHUB_METRIC_CENTER: Record<GithubMetricKey, string> = {
  pullRequests: '合并 PR 总数',
  commits: '提交总数',
  issues: 'Issue 总数',
  linesChanged: '代码变更量',
};

export const CONFLUENCE_METRICS: Array<MetricOption<ConfluenceMetricKey>> = [
  { value: 'requirements', label: '需求' },
  { value: 'topicShares', label: '议题分享' },
  { value: 'edits', label: '编辑' },
];

export const CONFLUENCE_METRIC_UNIT: Record<ConfluenceMetricKey, string> = {
  requirements: '项需求',
  topicShares: '次分享',
  edits: '次编辑',
};

export const CONFLUENCE_METRIC_NAME: Record<ConfluenceMetricKey, string> = {
  requirements: '需求数',
  topicShares: '议题分享数',
  edits: '编辑量',
};

export const CONFLUENCE_METRIC_CENTER: Record<ConfluenceMetricKey, string> = {
  requirements: '需求总数',
  topicShares: '议题分享总数',
  edits: '编辑总数',
};
