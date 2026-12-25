import { Controller, Get, Query } from '@nestjs/common';
import {
  ConfluenceAccountView,
  ContributionSummaryData,
  ContributorContributionView,
  OrganizationContribution,
  OrganizationWiki,
  RepoContribution,
} from '../../contract/entities';
import { ActivityService } from './activity.service';
import {
  ContributionSummaryQueryDto,
  ListConfluenceAccountsQueryDto,
  ListContributionsQueryDto,
  ListContributorContributionsQueryDto,
  ListRepoContributionsQueryDto,
  ListWikiQueryDto,
} from './dto/activity-query.dto';
import { ListDailyContributionsQueryDto } from './dto/list-daily-contributions-query.dto';
import { DailyContributionsData } from '../../providers/ports/daily-contribution.port';

@Controller()
export class ActivityController {
  constructor(private readonly activityService: ActivityService) {}

  /** GET /api/contributions —— 社区活跃度：GitHub 贡献明细 */
  @Get('contributions')
  listContributions(@Query() query: ListContributionsQueryDto): Promise<OrganizationContribution[]> {
    return this.activityService.listContributions(query);
  }

  /** GET /api/contributor-contributions —— 社区活跃度：个人贡献明细（ADR-0003；出参含读时派生的生效归属字段，ADR-0017） */
  @Get('contributor-contributions')
  listContributorContributions(
    @Query() query: ListContributorContributionsQueryDto,
  ): Promise<ContributorContributionView[]> {
    return this.activityService.listContributorContributions(query);
  }

  /**
   * GET /api/repo-contributions —— 社区活跃度：仓库维度贡献明细（D1）。
   * 由 github-events.json 读时派生；不接受 repoIds（选仓库只是挑行，前端客户端过滤）。
   */
  @Get('repo-contributions')
  listRepoContributions(
    @Query() query: ListRepoContributionsQueryDto,
  ): Promise<RepoContribution[]> {
    return this.activityService.listRepoContributions(query);
  }

  /** GET /api/contributions/summary —— 汇总指标（环形图数据源） */
  @Get('contributions/summary')
  getContributionSummary(
    @Query() query: ContributionSummaryQueryDto,
  ): Promise<ContributionSummaryData> {
    return this.activityService.getSummary(query);
  }

  /**
   * GET /api/contributions/daily —— 日粒度贡献序列（首页「今日脉冲」）。
   * 由 github-events.json 读时派生；日界偏移由调用方给（`tzOffsetMinutes`），后端不解析时区。
   */
  @Get('contributions/daily')
  listDailyContributions(
    @Query() query: ListDailyContributionsQueryDto,
  ): Promise<DailyContributionsData> {
    return this.activityService.listDailyContributions(query);
  }

  /** GET /api/wiki —— 社区活跃度：wiki（Confluence）工作量明细 */
  @Get('wiki')
  listWiki(@Query() query: ListWikiQueryDto): Promise<OrganizationWiki[]> {
    return this.activityService.listWiki(query);
  }

  /** GET /api/confluence-accounts —— Confluence：账号级贡献明细（生效口径，ADR-0008 / ADR-0010） */
  @Get('confluence-accounts')
  listConfluenceAccounts(
    @Query() query: ListConfluenceAccountsQueryDto,
  ): Promise<ConfluenceAccountView[]> {
    return this.activityService.listConfluenceAccounts(query);
  }
}
