import type { ConfluenceMetrics, GithubMetrics } from '@/types/contract';
import { formatDateTime } from '@/lib/format';

/**
 * 贡献感谢信（ADR-0028）：**只生成、不发送**。
 *
 * 口径三条（与站内既有口径同源，本文件不做任何计算）：
 * 1. GitHub 侧按所选**时间段**的区间口径（半开 `from <= timestamp < to`，日界 Asia/Shanghai）；
 * 2. Confluence 侧**恒全历史**，信里必须标「全历史累计，非所选时间段」；
 * 3. 数字全部来自服务端读时派生出参，本文件只负责**排版**，不做求和 / 去重 / 过滤。
 */

/** 收信对象类型：组织（成员单位对接人）/ 自然人（个人报绩效） */
export type AnnualTargetKind = 'org' | 'person';

/** 传给后端的区间时刻（ISO 8601，半开） */
export interface AnnualRange {
  from?: string;
  to?: string;
}

/** 用户在界面上选的时间段（`YYYY-MM-DD`；空串 = 该侧无界） */
export interface AnnualPeriod {
  from: string;
  to: string;
}

/** 排名信息（由 `features/activity/ranking.ts` 的既有实现算出，本文件只排版） */
export interface AnnualRankInfo {
  /** 指标展示名，如「提交数」 */
  metricLabel: string;
  /** 竞争名次（1,1,3） */
  rank: number;
  /** 分母：参与本次排名的全体条数（含零值） */
  total: number;
  /** 与本条同值的人数（含自己） */
  tieCount: number;
  /** 排名范围说明（已认领自然人 / 全部真实组织） */
  scopeLabel: string;
}

export interface AnnualLetterContext {
  period: AnnualPeriod;
  /** 可编辑的感谢文案，支持数据占位符（见 `DATA_TOKENS`） */
  template: string;
  /** 本信生成时刻（ISO 8601 时刻） */
  generatedAt: string;
  /** 来源级数据截止时刻；`null` = 该来源尚未采集（信里写「待采集」，**不写 0**） */
  githubUpdatedAt: string | null;
  confluenceUpdatedAt: string | null;
}

export interface AnnualPersonSource {
  kind: 'person';
  personId: string;
  displayName: string;
  /** 生效归属组织名；未归属为 null（信里写「独立开发者」） */
  orgName: string | null;
  /** `null` = 该来源待采集；否则照实写数字（0 就是 0） */
  github: { metrics: GithubMetrics; repoIds: string[] } | null;
  confluence: ConfluenceMetrics | null;
  /** 名下账号清单（多认领账号全并、无跨人物去重，见 ADR-0017 / ADR-0020），供收信人核对 */
  accounts: { source: 'github' | 'confluence'; accountKey: string }[];
  /** 排名；未开启 / 不在排名范围内 / 待采集为 `null` */
  rank?: AnnualRankInfo | null;
}

export interface AnnualOrgSource {
  kind: 'org';
  orgId: string;
  orgName: string;
  github: GithubMetrics | null;
  /** 时间段内参与仓库清单（按生效归属收窄）；无仓库为空数组 */
  repos: string[];
  confluence: ConfluenceMetrics | null;
  rank?: AnnualRankInfo | null;
}

export type AnnualLetterSource = AnnualPersonSource | AnnualOrgSource;

/**
 * 文案里可用的数据占位符。**数据节（GitHub + Confluence）恒包含、不可删除**，
 * 占位符只是让文案本身也能带上数字——收信人常只读第一段。
 */
export const DATA_TOKENS: Array<{ token: string; label: string }> = [
  { token: '{{name}}', label: '姓名 / 组织名' },
  { token: '{{period}}', label: '时间段' },
  { token: '{{githubPullRequests}}', label: 'GitHub 合并 PR' },
  { token: '{{githubCommits}}', label: 'GitHub 提交数' },
  { token: '{{githubIssues}}', label: 'GitHub Issue' },
  { token: '{{githubLinesChanged}}', label: 'GitHub 代码行数' },
  { token: '{{githubRepos}}', label: 'GitHub 参与仓库数' },
  { token: '{{confluenceRequirements}}', label: 'Confluence 需求（全历史）' },
  { token: '{{confluenceTopicShares}}', label: 'Confluence 议题分享（全历史）' },
  { token: '{{confluenceEdits}}', label: 'Confluence 编辑量（全历史）' },
];

/** 默认感谢文案：文案本身即带 GitHub + Confluence 数据（可用占位符改写） */
export const DEFAULT_ANNUAL_TEMPLATE = [
  '感谢您这段时间对 OpenAN 社区的投入与贡献。',
  '在 {{period}} 期间，您在 GitHub 上合并了 {{githubPullRequests}} 个 PR、提交 {{githubCommits}} 次、参与 {{githubRepos}} 个仓库；',
  '在 Confluence 上累计贡献 {{confluenceRequirements}} 项需求、{{confluenceTopicShares}} 次议题分享、{{confluenceEdits}} 次编辑（该侧为全历史累计）。',
  '现将明细整理如下，方便您核对与汇报。',
].join('\n');

/** 信里用精确数字（不做「万」压缩）：收信人要拿它报绩效，压缩会丢精度 */
function count(value: number): string {
  return Number.isFinite(value) ? value.toLocaleString('zh-CN') : '—';
}

/** 时间段展示文案：两侧都有 / 单侧 / 全量 */
export function periodLabel(period: AnnualPeriod): string {
  if (period.from && period.to) return `${period.from} ~ ${period.to}（北京时间）`;
  if (period.from) return `${period.from} 起（北京时间）`;
  if (period.to) return `截至 ${period.to}（北京时间）`;
  return '全部时间（全量累计）';
}

/** 时间段短文案（不含时区括号，供主题等已经带括号的位置使用） */
export function periodShort(period: AnnualPeriod): string {
  if (period.from && period.to) return `${period.from} ~ ${period.to}`;
  if (period.from) return `${period.from} 起`;
  if (period.to) return `截至 ${period.to}`;
  return '全部时间';
}

/** 恰好覆盖某个整年时返回该年份，否则 null */
export function fullYearOf(period: AnnualPeriod): number | null {
  if (!period.from || !period.to) return null;
  const match = /^(\d{4})-01-01$/.exec(period.from);
  if (!match) return null;
  const year = Number(match[1]);
  return period.to === `${year}-12-31` ? year : null;
}

/** 主题：整年用「年度贡献感谢」，其余用时间段（避免与 periodLabel 的括号叠加成双层） */
export function letterSubject(period: AnnualPeriod): string {
  const year = fullYearOf(period);
  if (year) return `OpenAN 社区 ${year} 年度贡献感谢`;
  if (!period.from && !period.to) return 'OpenAN 社区贡献感谢（全部时间，全量累计）';
  return `OpenAN 社区贡献感谢（${periodShort(period)}，北京时间）`;
}

function tokensOf(source: AnnualLetterSource, ctx: AnnualLetterContext): Record<string, string> {
  const name = source.kind === 'org' ? source.orgName : source.displayName;
  const gh = source.github
    ? source.kind === 'person'
      ? source.github.metrics
      : source.github
    : null;
  const cf = source.confluence;
  return {
    '{{name}}': name,
    '{{period}}': periodLabel(ctx.period),
    '{{githubPullRequests}}': gh ? count(gh.pullRequests) : '待采集',
    '{{githubCommits}}': gh ? count(gh.commits) : '待采集',
    '{{githubIssues}}': gh ? count(gh.issues) : '待采集',
    '{{githubLinesChanged}}': gh ? count(gh.linesChanged) : '待采集',
    '{{githubRepos}}': gh ? count(gh.repos) : '待采集',
    '{{confluenceRequirements}}': cf ? count(cf.requirements) : '待采集',
    '{{confluenceTopicShares}}': cf ? count(cf.topicShares) : '待采集',
    '{{confluenceEdits}}': cf ? count(cf.edits) : '待采集',
  };
}

function fillTemplate(template: string, tokens: Record<string, string>): string {
  return Object.entries(tokens).reduce(
    (text, [token, value]) => text.split(token).join(value),
    template,
  );
}

function githubSection(source: AnnualLetterSource, ctx: AnnualLetterContext): string[] {
  const lines = [`【GitHub 贡献】${periodLabel(ctx.period)}`];
  if (!source.github) {
    lines.push('- 待采集（尚无 GitHub 采集数据）');
    return lines;
  }
  const metrics = source.kind === 'person' ? source.github.metrics : source.github;
  lines.push(
    `- 合并 PR：${count(metrics.pullRequests)}`,
    `- 提交：${count(metrics.commits)}`,
    `- Issue：${count(metrics.issues)}`,
    `- 代码行数（增删合计）：${count(metrics.linesChanged)}`,
    `- 参与仓库：${count(metrics.repos)} 个`,
  );
  const repos = source.kind === 'person' ? source.github.repoIds : source.repos;
  for (const repo of repos) lines.push(`  · ${repo}`);
  if (source.kind === 'org') {
    // 组织级四项**含**自动化账号贡献（`contributors` 类字段才是人物口径），不声明会被质疑
    lines.push('- 说明：以上四项含自动化账号（如 dependabot）的贡献。');
  }
  return lines;
}

function confluenceSection(source: AnnualLetterSource): string[] {
  const lines = ['【Confluence 贡献】全历史累计，非所选时间段（该来源无时间维度）'];
  if (!source.confluence) {
    lines.push('- 待采集（尚无 Confluence 采集数据）');
    return lines;
  }
  lines.push(
    `- 需求：${count(source.confluence.requirements)}`,
    `- 议题分享：${count(source.confluence.topicShares)}`,
    `- 编辑量：${count(source.confluence.edits)}`,
  );
  return lines;
}

function rankSection(source: AnnualLetterSource, ctx: AnnualLetterContext): string[] {
  const rank = source.rank;
  if (!rank) return [];
  const unit = source.kind === 'org' ? '家组织' : '人';
  const lines = [`【排名】按 GitHub ${rank.metricLabel}（${periodLabel(ctx.period)}）`];
  lines.push(
    `- 第 ${count(rank.rank)} 名 / 共 ${count(rank.total)} ${unit}${rank.tieCount > 1 ? `（与另外 ${count(rank.tieCount - 1)} ${unit}并列）` : ''}`,
    `- 排名范围：${rank.scopeLabel}；竞争名次（并列同名次、下一名跳号），零值参与排名。`,
  );
  return lines;
}

function accountsSection(source: AnnualPersonSource): string[] {
  const lines = ['【名下账号】供核对'];
  if (source.accounts.length === 0) {
    lines.push('- （名下暂无已认领账号）');
    return lines;
  }
  for (const account of source.accounts) {
    lines.push(`- ${account.source === 'github' ? 'GitHub' : 'Confluence'}：${account.accountKey}`);
  }
  return lines;
}

function basisSection(ctx: AnnualLetterContext): string[] {
  return [
    '【口径与数据说明】',
    `- GitHub 统计区间：${periodLabel(ctx.period)}；半开区间，结束日当天不含`,
    '- Confluence 为全历史累计：该侧落盘的是账号级计数，无时间维度，不随所选时间段变化',
    `- GitHub 数据截止：${ctx.githubUpdatedAt ? formatDateTime(ctx.githubUpdatedAt) : '待采集'}`,
    `- Confluence 数据截止：${ctx.confluenceUpdatedAt ? formatDateTime(ctx.confluenceUpdatedAt) : '待采集'}`,
    `- 本信生成时刻：${formatDateTime(ctx.generatedAt)}`,
    '- 数字为系统自动统计，供汇报参考；如与实际情况不符，请回复指正。',
  ];
}

/** 收信人抬头：自然人带归属组织，组织信只有组织名 */
function salutation(source: AnnualLetterSource): string {
  if (source.kind === 'org') return `${source.orgName}：`;
  return source.orgName ? `${source.displayName}（${source.orgName}）：` : `${source.displayName}（独立开发者）：`;
}

/** 渲染一封纯文本感谢信（可直接粘贴进邮件正文） */
export function renderAnnualLetter(source: AnnualLetterSource, ctx: AnnualLetterContext): string {
  const blocks: string[][] = [
    [`主题：${letterSubject(ctx.period)}`, ''],
    [salutation(source), ''],
    [fillTemplate(ctx.template, tokensOf(source, ctx)), ''],
    [...githubSection(source, ctx), ''],
    [...confluenceSection(source), ''],
  ];
  const rank = rankSection(source, ctx);
  if (rank.length > 0) blocks.push([...rank, '']);
  // 组织信**不点名任何个人**，故没有名下账号一节
  if (source.kind === 'person') blocks.push([...accountsSection(source), '']);
  blocks.push(basisSection(ctx));
  return blocks.map((block) => block.join('\n')).join('\n');
}

/** 导出文件名（去掉文件系统非法字符） */
export function annualLetterFileName(source: AnnualLetterSource, period: AnnualPeriod): string {
  const name = source.kind === 'org' ? source.orgName : source.displayName;
  const safe = name.replace(/[\\/:*?"<>|]/g, '_').trim() || source.kind;
  const slug = period.from || period.to ? `${period.from || '起'}_${period.to || '今'}` : '全部时间';
  return `OpenAN-贡献感谢信-${safe}-${slug}.md`;
}
