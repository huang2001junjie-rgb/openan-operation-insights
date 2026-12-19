import { Inject, Injectable } from '@nestjs/common';
import { ConfluenceAccount, GithubContributionEvent } from '../../contract/entities';
import { JsonRepository } from '../../repositories/json-repository';
import {
  CONFLUENCE_ACCOUNTS_REPOSITORY,
  GITHUB_EVENTS_REPOSITORY,
} from '../../repositories/repository.tokens';
import { DataFreshness, DataFreshnessPort } from '../ports/data-freshness.port';

/**
 * 数据新鲜度读实现：直接读两个来源**原子事实文件**的信封 `updatedAt`。
 *
 * - GitHub 取 `github-events.json`（GitHub 侧唯一原子事实，含组织 / 账号 / 仓库级派生输入）；
 * - Confluence 取 `confluence-accounts.json`（账号级原子事实，组织级 Wiki 的派生来源）；
 * - 文件缺失（首次采集前）各自降级为 null，不抛错、不阻断首页其余内容。
 */
@Injectable()
export class JsonDataFreshnessProvider implements DataFreshnessPort {
  constructor(
    @Inject(GITHUB_EVENTS_REPOSITORY)
    private readonly githubEvents: JsonRepository<GithubContributionEvent[]>,
    @Inject(CONFLUENCE_ACCOUNTS_REPOSITORY)
    private readonly confluenceAccounts: JsonRepository<ConfluenceAccount[]>,
  ) {}

  async getDataFreshness(): Promise<DataFreshness> {
    const [github, confluence] = await Promise.all([
      this.readUpdatedAt(this.githubEvents),
      this.readUpdatedAt(this.confluenceAccounts),
    ]);
    return { github, confluence };
  }

  private async readUpdatedAt<T>(repository: JsonRepository<T>): Promise<string | null> {
    try {
      const envelope = await repository.read();
      return envelope.updatedAt;
    } catch {
      // 文件缺失 / 损坏均只影响本来源的「刷新时间」，其余首页内容照常返回
      return null;
    }
  }
}