/** 端口 DI Token：切换数据源只改 ProvidersModule 中的绑定（见 03 文档 4.5） */
export const HOME_METRIC_PORT = Symbol('HOME_METRIC_PORT');
export const ORGANIZATION_PORT = Symbol('ORGANIZATION_PORT');
export const CONTRIBUTION_PORT = Symbol('CONTRIBUTION_PORT');
export const CONTRIBUTOR_CONTRIBUTION_PORT = Symbol('CONTRIBUTOR_CONTRIBUTION_PORT');
/** 仓库维度贡献（github-events.json 读时派生，不落盘） */
export const REPO_CONTRIBUTION_PORT = Symbol('REPO_CONTRIBUTION_PORT');
/** 日粒度贡献（github-events.json 读时派生，不落盘）：首页「今日脉冲」的日序列 */
export const DAILY_CONTRIBUTION_PORT = Symbol('DAILY_CONTRIBUTION_PORT');
/** 组件版本发布汇总（github-releases.json 读时派生，不落盘，ADR-0019） */
export const REPO_RELEASE_PORT = Symbol('REPO_RELEASE_PORT');
/** 代码行数静态快照（code-lines.json 读时派生占比，docs/13） */
export const CODE_LINES_PORT = Symbol('CODE_LINES_PORT');
export const WIKI_PORT = Symbol('WIKI_PORT');
export const CONFLUENCE_ACCOUNT_PORT = Symbol('CONFLUENCE_ACCOUNT_PORT');
export const SUMMIT_PORT = Symbol('SUMMIT_PORT');
export const MEETING_ATTENDANCE_PORT = Symbol('MEETING_ATTENDANCE_PORT');
/** 各来源数据刷新时间（原子事实文件信封 updatedAt）：首页展示 GitHub / Confluence 分别何时刷新 */
export const DATA_FRESHNESS_PORT = Symbol('DATA_FRESHNESS_PORT');
