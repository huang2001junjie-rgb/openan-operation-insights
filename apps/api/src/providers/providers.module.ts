import { Global, Module } from '@nestjs/common';
import { JsonConfluenceAccountProvider } from './json/json-confluence-account.provider';
import { JsonContributionProvider } from './json/json-contribution.provider';
import { JsonContributorContributionProvider } from './json/json-contributor-contribution.provider';
import { JsonRepoContributionProvider } from './json/json-repo-contribution.provider';
import { JsonDailyContributionProvider } from './json/json-daily-contribution.provider';
import { JsonRepoReleaseProvider } from './json/json-repo-release.provider';
import { JsonCodeLinesProvider } from './json/json-code-lines.provider';
import { JsonHomeMetricProvider } from './json/json-home-metric.provider';
import { JsonWikiProvider } from './json/json-wiki.provider';
import { JsonMeetingAttendanceProvider } from './json/json-meeting-attendance.provider';
import { JsonSummitProvider } from './json/json-summit.provider';
import { JsonOrganizationProvider } from './json/json-organization.provider';
import { JsonDataFreshnessProvider } from './json/json-data-freshness.provider';
import {
  CONFLUENCE_ACCOUNT_PORT,
  CONTRIBUTION_PORT,
  CONTRIBUTOR_CONTRIBUTION_PORT,
  REPO_CONTRIBUTION_PORT,
  DAILY_CONTRIBUTION_PORT,
  REPO_RELEASE_PORT,
  CODE_LINES_PORT,
  HOME_METRIC_PORT,
  WIKI_PORT,
  MEETING_ATTENDANCE_PORT,
  SUMMIT_PORT,
  ORGANIZATION_PORT,
  DATA_FRESHNESS_PORT,
} from './tokens';

/**
 * ★ 数据源绑定的唯一入口。
 *
 * 注意：GitHub / Confluence 采集**不走端口切换**。按读写分离设计（见 05 文档 2.5），
 * 采集器 src/collector 是唯一写 data/*.json 的入口，API 请求链路永远只读本地落盘文件，
 * 因此 CONTRIBUTION_PORT / WIKI_PORT 恒为 JSON 实现。
 * 业务代码只依赖端口，与数据来源解耦（可替换性验收标准，见 03 文档 4.5）。
 *
 * 若未来需要直连上游（如实时查询），才在此新增绑定。
 */
@Global()
@Module({
  providers: [
    // ── 当前阶段：JSON 种子数据 ──────────────────────────────
    { provide: HOME_METRIC_PORT, useClass: JsonHomeMetricProvider },
    { provide: ORGANIZATION_PORT, useClass: JsonOrganizationProvider },
    { provide: CONTRIBUTION_PORT, useClass: JsonContributionProvider },
    { provide: CONTRIBUTOR_CONTRIBUTION_PORT, useClass: JsonContributorContributionProvider },
    // 仓库维度贡献（D1）：github-events.json 读时派生，恒为 JSON 读实现
    { provide: REPO_CONTRIBUTION_PORT, useClass: JsonRepoContributionProvider },
    // 日粒度贡献：同一份事件原子事实按日分桶（首页「今日脉冲」），恒为 JSON 读实现
    { provide: DAILY_CONTRIBUTION_PORT, useClass: JsonDailyContributionProvider },
    // 组件版本发布（ADR-0019）：github-releases.json 读时派生，恒为 JSON 读实现
    { provide: REPO_RELEASE_PORT, useClass: JsonRepoReleaseProvider },
    // 代码行数静态快照（docs/13）：code-lines.json 读时派生占比，恒为 JSON 读实现
    { provide: CODE_LINES_PORT, useClass: JsonCodeLinesProvider },
    { provide: WIKI_PORT, useClass: JsonWikiProvider },
    // 账号级 Confluence 事实（ADR-0008）：与组织级 WIKI_PORT 平行，恒为 JSON 读实现
    { provide: CONFLUENCE_ACCOUNT_PORT, useClass: JsonConfluenceAccountProvider },
    { provide: SUMMIT_PORT, useClass: JsonSummitProvider },
    // 例会台账经采集脚本落盘，接口侧恒为 JSON 读实现（ADR-0005）
    { provide: MEETING_ATTENDANCE_PORT, useClass: JsonMeetingAttendanceProvider },
    // 首页「GitHub / Confluence 数据刷新时间」：读各自原子事实文件信封 updatedAt
    { provide: DATA_FRESHNESS_PORT, useClass: JsonDataFreshnessProvider },
  ],
  exports: [
    HOME_METRIC_PORT,
    ORGANIZATION_PORT,
    CONTRIBUTION_PORT,
    CONTRIBUTOR_CONTRIBUTION_PORT,
    REPO_CONTRIBUTION_PORT,
    DAILY_CONTRIBUTION_PORT,
    REPO_RELEASE_PORT,
    CODE_LINES_PORT,
    WIKI_PORT,
    CONFLUENCE_ACCOUNT_PORT,
    SUMMIT_PORT,
    MEETING_ATTENDANCE_PORT,
    DATA_FRESHNESS_PORT,
  ],
})
export class ProvidersModule {}
