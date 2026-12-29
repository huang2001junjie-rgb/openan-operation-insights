/**
 * 契约实体定义 —— 唯一来源为 docs/04-data-and-api-contract.md。
 * 端口（providers/ports）与前端 types/ 必须与此逐字段对齐。
 */

/**
 * 组织类型。`individual` 为伪组织（独立开发者聚合），`operation` 为运营单位（LFN）。
 * `partnerCount` 口径为 `type` 为 `tsc` / `participant`，不含 operation 与 individual。
 */
export type OrganizationType = 'tsc' | 'participant' | 'operation' | 'individual';
export type DeltaDirection = 'up' | 'down' | 'flat';

export interface Organization {
  orgId: string;
  name: string;
  logoUrl: string;
  homepageUrl: string;
  type: OrganizationType;
  tags: string[];
  aliases?: Record<string, string>;
  /** 组织邮箱域名后缀清单（小写），用于按贡献者邮箱域名自动归属；如 ["huawei.com"] */
  emailDomains?: string[];
  joinedAt?: string;
  /** 展示顺序（ADR-0016）：运营人工排位，越小越靠前；同值/缺失按 name 升序兜底 */
  displayOrder?: number;
  description?: string;
}

export interface GithubMetrics {
  /** 已合并（merged）PR 数 */
  pullRequests: number;
  /** 合并 PR 内的提交数（各 PR commits.totalCount 累计） */
  commits: number;
  issues: number;
  /** additions + deletions */
  linesChanged: number;
  /** 参与仓库数：组织级为**去重数**（并集大小），账号级恒等于 `repoIds.length` */
  repos: number;
}

/**
 * 账号级 GitHub 指标（ADR-0017 决策 15）：在共用计数之上额外落盘**仓库清单**。
 *
 * 为什么必须落清单：组织级 `repos` 的语义是「参与过的仓库**去重数**」，而组织级自 ADR-0017 起
 * 由账号级按生效归属**求和**派生——若账号级只存计数，跨账号共用的仓库会被重复计数
 * （实测 `huawei` 13 → 51，而采集范围内仓库总数只有 13）。有了 `repoIds`，派生层才能取并集大小，
 * 既保住「组织级 ≡ 账号级派生」的单点归属，又保住去重语义。
 */
export interface AccountGithubMetrics extends GithubMetrics {
  /** 参与过的仓库全名（`owner/repo`）去重升序；`repos` 恒等于其长度 */
  repoIds: string[];
}

/**
 * `github-events.json` v1 落盘事件：**GitHub 侧唯一原子事实**（事件级明细，D1 收敛）。
 * 组织级 / 账号级 / 仓库级的一切数字都由本文件**读时派生**（认领边、账号档案、别名索引参与归属解析）；
 * `github-accounts.json` 降级为账号档案（姓名/头像/githubId/采集口径 orgId），`github-organizations.json` 维持基线快照。
 *
 * 与采集管道的 `GithubContributionRecord` 的差异：`author` 仅保留展示与归属所需字段——
 * `email` / `commitEmail` / `url` 沿用「仅用于采集时归属判定，**不落盘**」的既有决策。
 */
export interface GithubEventAuthorRef {
  login: string;
  githubId: number | null;
  name: string | null;
  avatarUrl: string;
}

/**
 * GitHub 贡献事件（ADR-0017 D1 / ADR-0018）：GitHub 侧唯一原子事实，
 * 组织级 / 账号级 / 仓库级数字全部由它读时派生。
 *
 * 刻意**不存**邮箱（`commitEmail` / `author.email` 只活在采集期内存，ADR-0017 D3）；
 * 刻意**不存**派生指标（pullRequests / commits / issues / linesChanged）——事件本身就是最小事实。
 * `timestamp` **必填**（ADR-0018 决策 4）：它是事件唯一的时间坐标，缺时间的事件在采集期即被拦下
 * 不落盘（WARN + 计入 `.sync-state.json` 的 `untimedEvents`），读路径因此没有 null 分支。
 */
export interface GithubContributionEvent {
  kind: 'pullRequest' | 'issue';
  /** owner/repo 全名 */
  repository: string;
  /** PR / issue 编号；`kind + repository + number` = 增量去重幂等键 */
  number: number;
  /** 作者缺失（已注销账号等）时为 null；读路径按人物口径跳过，与组织级聚合口径一致 */
  author: GithubEventAuthorRef | null;
  /** PR：additions + deletions；Issue 恒为 0 */
  linesChanged: number;
  /**
   * 事件时间戳（ISO 8601 时刻）：PR=mergedAt；Issue=createdAt。
   * 区间口径（ADR-0018）以它做 `from <= timestamp < to` 的半开过滤。
   */
  timestamp: string;
  /** PR：PR 内提交总数；Issue 恒为 0 */
  commitCount: number;
}

/**
 * 仓库维度贡献（`GET /api/repo-contributions` 出参）：由 `github-events.json` **读时派生**、不落盘。
 * 口径混合（同组织级）：四项计数**含 bot**（dependabot 量计入其归属桶）；`contributors` 为**人物口径**（排除 bot）。
 */
export interface RepoContribution {
  /** owner/repo 全名 */
  repoId: string;
  github: Omit<GithubMetrics, 'repos'>;
  /** 贡献者数：排除 bot 后的去重登录名数 */
  contributors: number;
  /** 参与组织数：按**生效归属**去重（含伪组织 `unattributed`） */
  orgs: number;
  updatedAt: string;
}

export interface OrganizationContribution {
  orgId: string;
  orgName: string;
  logoUrl: string;
  homepageUrl: string;
  github: GithubMetrics;
  updatedAt: string;
}

export interface ConfluenceMetrics {
  /** 需求数：Requirement Proposal 表格 Contacts 列的 @ 提及数（每个提及各 1 条） */
  requirements: number;
  /** 议题分享次数：会议纪要 Agenda 段内 @ 的期数（段落与表格行都算，按期去重） */
  topicShares: number;
  /**
   * 编辑量：该账号作为**页面版本作者**的版本条数（`GET /api/v2/pages/{id}/versions` 的 `authorId`）。
   *
   * 含页面创建那一次（版本号从 1 开始，不做扣减）；覆盖空间内全部页面，
   * 不做单页封顶、不剔除多人共编的大页（见 ADR-0011）。
   */
  edits: number;
}

export interface OrganizationWiki {
  orgId: string;
  orgName: string;
  logoUrl: string;
  confluence: ConfluenceMetrics;
  updatedAt: string;
}

/**
 * 采集口径归属的来源（落盘值，ADR-0010）。
 * 认领命中的 `'claim'` **不落盘**，由读时派生层覆写（见 `ConfluenceEffectiveOrgSource`）。
 */
export type ConfluenceOrgSource = 'alias' | 'space' | 'unattributed';

/** 接口对外（读时派生）的归属来源：在采集口径之上叠加人工认领。 */
export type ConfluenceEffectiveOrgSource = ConfluenceOrgSource | 'claim';

/**
 * 账号级 Confluence 事实（04 §3.11 / ADR-0008 / ADR-0010）。
 *
 * 主体是**平台账号**而非自然人：未认领时只到账号级（"先落到账号，再谈自然人"）。
 *
 * - `orgId` / `orgSource` 是**采集口径**（`aliases.confluence` → 空间兜底 → 伪组织）：
 *   记「采集器看到了什么」，是落盘的兜底归属与审计线索。
 * - `personId` 为由 `identity-claims.json` 派生的落盘快照，**不是键**：为空即尚未认领。
 * - **对外展示**一律用读时派生的 `effectiveOrgId`（人工认领优先），见 `ConfluenceAccountView`。
 */
export interface ConfluenceAccount {
  /** 稳定键：Confluence `accountId`；取不到时退化为 `displayName:<展示名>` */
  accountId: string;
  displayName: string;
  /** 采集口径的所属组织；`null` = 采集器未归属（前端归入「独立开发者」） */
  orgId: string | null;
  /** 采集口径 `orgId` 的来源（`'claim'` 不在此列，见类型注释） */
  orgSource: ConfluenceOrgSource;
  /** 认领到的自然人（落盘快照）；`null` = 尚未认领 */
  personId: string | null;
  confluence: ConfluenceMetrics;
  updatedAt: string;
}

/**
 * 账号级 Confluence 的**接口出参**（04 §5.3.16 / ADR-0010）：叠加读时派生的**生效归属**。
 *
 * - `effectiveOrgId = 认领边派生的 Person.orgId ?? orgId ?? 'unattributed'`（人工优先）；
 * - `orgSource` 在认领命中时覆写为 `'claim'`，否则等于落盘值；
 * - `personId` 亦以认领边为准（不再依赖落盘快照）。
 */
/**
 * 认领人引用（读时派生，ADR-0027）：账号 → 认领它的自然人。
 *
 * 与 `personId`（**首条**认领边，ADR-0017 决策 4）不同：`claimedBy` **全列**该账号的全部认领边
 * （many-to-many 全并，按认领边顺序、同 personId 去重），供榜单展示「这个账号被谁认领了」。
 */
export interface ClaimOwnerRef {
  personId: string;
  displayName: string;
}

export interface ConfluenceAccountView extends Omit<ConfluenceAccount, 'orgSource' | 'personId'> {
  orgSource: ConfluenceEffectiveOrgSource;
  /** 生效归属；未归属时为伪组织 `'unattributed'` */
  effectiveOrgId: string;
  personId: string | null;
  /** 认领该账号的全部自然人（ADR-0027）；未认领为空数组 */
  claimedBy: ClaimOwnerRef[];
}

/**
 * Confluence 需求级事实（confluence-requirements.json，04 §3.16 / ADR-0021）。
 *
 * 一条 = 「某账号在某需求页某一行上作为联系人被提及」：Requirement Proposal 页的行级联系人
 * 解析结果，与账号级 `requirements` 计数同口径（一行同一账号只记 1 条，恒等成立）。
 * 需求行本身没有内在日期，页级 createdDate 是整页共享、挂到每行会误导，故恒「全历史」。
 * 幂等键 = pageId + rowIndex + accountId。页面 URL 不在采集期落盘，由读时派生端点拼（ADR-0020）。
 */
export interface ConfluenceRequirementEvent {
  accountId: string;
  /** 需求标题（行内「Requirement Title」列；列缺失时为空串） */
  requirementTitle: string;
  pageId: string;
  pageTitle: string;
  /** 所属 release：祖先链中「Release Planning」的下一级（需求页的直接父页）；取不到为 null（采集告警） */
  release: string | null;
  rowIndex: number;
}

/** GET /api/person-confluence-requirements 出参条目：读时由 confluence.baseUrl + pageId 拼 url（ADR-0020） */
export interface ConfluenceRequirementView extends ConfluenceRequirementEvent {
  url: string;
}

/* ════════════════════════════════════════════════════════════════════
 * 个人模式（Person Mode）读时派生出参族 —— GET /api/person-* 四个端点（04 §5.3.19-22 / ADR-0020）
 * 自然人级聚合恒等：名下账号级求和 ≡ 自然人级；repos ≡ 名下账号 repoIds 并集（ADR-0017 决策 15 在自然人维度重申）
 * ════════════════════════════════════════════════════════════════════ */

/** 自然人视图·名下账号分解条目：单平台账号，只带该平台贡献与生效归属 */
export type PersonAccountItem =
  | {
      source: 'github';
      /** 账号键 = `contributorId`（login 小写归一），与 A2 排行同键 */
      accountKey: string;
      displayName: string;
      avatarUrl?: string;
      /** 该账号自身口径的生效归属（claim 优先 → 采集口径 → 未归属） */
      effectiveOrgId: string;
      effectiveOrgName: string | null;
      orgSource: GithubOrgSource;
      /** 机器人标注（ADR-0017 三信号启发式）；数据照常计入 */
      isBot: boolean;
      /** 该账号在区间 [from, to) 内的事件派生指标 */
      github: AccountGithubMetrics;
    }
  | {
      source: 'confluence';
      /** 账号键 = `accountId`（小写归一） */
      accountKey: string;
      displayName: string;
      effectiveOrgId: string;
      effectiveOrgName: string | null;
      orgSource: ConfluenceEffectiveOrgSource;
      isBot: false;
      /** 账号级累计计数，恒全历史（无日期维度，ADR-0018 决策 5） */
      confluence: ConfluenceMetrics;
    };

/** 自然人视图·仓库分布条目（GitHub 侧，区间跟随查询参数；shape 同 RepoAggregation.github） */
export interface PersonRepoBreakdownItem {
  repoId: string;
  github: Omit<GithubMetrics, 'repos'>;
}

/** GET /api/person-contributions 出参：自然人跨来源统一画像（一屏 GitHub + Confluence） */
export interface PersonContributionsData {
  /** 自然人档案本体（`Person.orgId` 可空：为空时归属见下方兜底字段） */
  person: Person;
  /** 自然人档案 orgId 对应的组织名；未归属为 null */
  orgName: string | null;
  /**
   * 自然人生效归属（读时派生，不落盘）：`Person.orgId` 非空取它（orgSource='person'）；
   * 为空回落伪组织 `unattributed`（orgSource='account'）——名下各账号在「名下账号分解」中
   * 各自展示其账号口径归属，卡片归属显示「未指定/多组织」，不强行合并（Round 4 兜底）
   */
  effectiveOrgId: string;
  orgSource: 'person' | 'account';
  /** GitHub 聚合（事件派生，跟随 from/to；`repos` 为名下账号 repoIds 的并集大小，绝不为各账号求和） */
  github: {
    metrics: GithubMetrics;
    repoIds: string[];
    repoBreakdown: PersonRepoBreakdownItem[];
    /** 事件文件时间戳；名下无 GitHub 账号（或区间内无事件）为 null */
    updatedAt: string | null;
  };
  /** Confluence 聚合（账号级计数求和，恒全历史） */
  confluence: {
    metrics: ConfluenceMetrics;
    updatedAt: string | null;
  };
  /** 名下账号分解（认领边多对多：同一账号可被多个自然人认领，故分解按所查自然人过滤） */
  accounts: PersonAccountItem[];
}

/** GET /api/person-github-events 出参条目：事件 + 读时派生的站内链接 */
export interface PersonGithubEventItem extends GithubContributionEvent {
  /** `https://github.com/{repository}/{pull|issues}/{number}`（pullRequest→pull，issue→issues） */
  url: string;
}

/** GET /api/person-github-events 出参 */
export interface PersonGithubEventsData {
  events: PersonGithubEventItem[];
  /** 区间命中总数（截断前） */
  total: number;
  limit: number;
  /** 命中数超过 limit，已截断：前端提示「收窄区间」 */
  truncated: boolean;
  /**
   * 区间内命中事件的合计总量（**不受 limit 截断影响**，对全部 matched 聚合）：
   * 账号下钻时作为事件表上方的「总体信息」（总提交 / 合并 PR / Issue / 代码行数）。
   */
  summary: {
    pullRequests: number;
    issues: number;
    commits: number;
    linesChanged: number;
  };
}

/** GET /api/person-confluence-requirements 出参条目：需求级事实 + 读时派生链接 + 账号显示名 */
export interface PersonConfluenceRequirementItem extends ConfluenceRequirementEvent {
  /** `{confluence.baseUrl}/wiki/pages/viewpage.action?pageId={pageId}`；未配置 base 为空串 */
  url: string;
  /** 账号显示名（confluence-accounts.json；档案缺失回退 accountId） */
  displayName: string;
}

/** GET /api/person-confluence-requirements 出参：恒全历史，不接受 from/to */
export interface PersonConfluenceRequirementsData {
  requirements: PersonConfluenceRequirementItem[];
  total: number;
  /** 需求事实文件时间戳；文件尚未采集（待采集空态）为 null */
  updatedAt: string | null;
  /**
   * 名下（或指定账号）的 wiki 三项合计（恒全历史）：账号下钻时作为需求表上方的「基本信息」
   * （需求 / 议题分享 / 编辑量）；自然人模式 ≡ 名下账号求和（与 5.3.19 画像口径一致）。
   */
  summary: ConfluenceMetrics;
}

/** GET /api/person-candidates 出参·自然人候选：只列「有贡献」的自然人（名下任一账号在来源数据中出现） */
export interface PersonCandidateItem {
  personId: string;
  displayName: string;
  avatarUrl: string | null;
  /** 生效归属（= Person.orgId ?? 'unattributed'） */
  effectiveOrgId: string;
  orgName: string | null;
  /** 名下是否有有贡献的 GitHub / Confluence 账号（至少其一为 true 才会进候选） */
  github: boolean;
  confluence: boolean;
}

/** GET /api/person-candidates 出参·账号候选：单平台账号 + 其认领自然人（多归属全列） */
export interface PersonAccountCandidateItem {
  source: 'github' | 'confluence';
  /** github: contributorId；confluence: accountId（均小写归一） */
  accountKey: string;
  displayName: string;
  avatarUrl: string | null;
  isBot: boolean;
  effectiveOrgId: string;
  orgName: string | null;
  /** 认领该账号的自然人（多对多，personId 可能多个）；未认领为空数组 */
  persons: Array<{ personId: string; displayName: string }>;
}

/** GET /api/person-candidates 出参：个人模式选择器候选（自然人与账号两个选择器的取数面） */
export interface PersonCandidatesData {
  persons: PersonCandidateItem[];
  githubAccounts: PersonAccountCandidateItem[];
  confluenceAccounts: PersonAccountCandidateItem[];
  updatedAt: string;
}

/**
 * GET /api/person-rank 出参条目（ADR-0025）：自然人维度的跨来源指标矩阵。
 * 只列「有任一来源贡献」的自然人；未认领账号的贡献不归属任何自然人、不进榜；
 * bot 账号事件不计入（与人物口径一致）。排序由前端按所选指标在客户端完成（与组织视角个人榜同形态）。
 */
export interface PersonRankItem {
  personId: string;
  displayName: string;
  avatarUrl: string | null;
  /** 生效归属（= Person.orgId ?? 'unattributed'） */
  effectiveOrgId: string;
  orgName: string | null;
  /**
   * GitHub 指标：名下已认领账号求和，跟随 from/to 半开区间（缺省 ≡ 全量口径）。
   * `repos` 自 ADR-0027 起随行给出，口径与画像一致 = 名下账号 `repoIds` 的**并集**大小（绝不相加）。
   */
  github: GithubMetrics;
  /** Confluence 三项：名下已认领账号求和，**恒全历史**（无时间维度，不受 from/to 影响） */
  confluence: ConfluenceMetrics;
}

/** GET /api/person-rank 出参（ADR-0025）：全量候选矩阵，Top20 截断由前端按所选指标完成 */
export interface PersonRankData {
  rank: PersonRankItem[];
  /** 各来源文件时间戳的最大值 */
  updatedAt: string;
}

export interface Contributor {
  contributorId: string;
  githubId: number;
  name: string;
  orgId?: string | null;
  avatarUrl?: string;
  /**
   * GitHub 协作指标（ADR-0003）：由采集器按轮写入的基线快照，读路径不消费；无采集记录时缺失。
   * 含仓库清单 `repoIds`（ADR-0017 决策 15），供离线核对与回填脚本使用。
   */
  github?: AccountGithubMetrics;
}

/** GET /api/contributor-contributions 的响应条目：带采集指标的个人贡献（github 恒有值） */
export type ContributorContribution = Contributor & { github: AccountGithubMetrics };

/**
 * GitHub 归属来源三态（ADR-0017）。
 *
 * 与 Confluence 的 `orgSource` 不同：账号级档案**不落盘**该字段（`Contributor` 无此字段），
 * 纯由派生得出——`claim`（认领边）/ `collection`（采集口径 `aliases.github` → `emailDomains`）/
 * `unattributed`（两者皆无）。
 */
export type GithubOrgSource = 'claim' | 'collection' | 'unattributed';

/**
 * 账号级 GitHub 的**接口出参**（04 §5.3.8 / ADR-0017）：在既有出参上**追加**读时派生的生效归属，向后兼容。
 *
 * - `effectiveOrgId = 认领边派生的 Person.orgId ?? orgId ?? 'unattributed'`（人工优先，与 ADR-0010 同构）；
 * - `personId` 为**读时派生**值（非落盘快照）：GitHub 账号档案上没有 `personId` 字段；
 * - 落盘的 `orgId` 是**采集口径**，自此降为兜底，不再是对外真相；
 * - 机器账号（如 `dependabot`）**不出现在本出参中**：人物口径排除，其代码量仍计入组织级求和（决策 5 / 11）。
 */
export interface ContributorContributionView extends ContributorContribution {
  /** 生效归属；未归属时为伪组织 `'unattributed'` */
  effectiveOrgId: string;
  orgSource: GithubOrgSource;
  personId: string | null;
  /** 认领该账号的全部自然人（ADR-0027，读时派生）；未认领为空数组 */
  claimedBy: ClaimOwnerRef[];
}

export interface SummitSummary {
  id: string;
  name: string;
  startDate: string;
  endDate: string;
  location: string;
  websiteUrl: string;
  /** 未结束即为 true（进行中的峰会同为 true） */
  isUpcoming: boolean;
}

export interface SummitDetail extends SummitSummary {
  description: string;
  hostOrgId?: string | null;
  host: string;
  attendeeCount: number;
  attendingOrganizations: string[];
  agendaHighlights: string[];
  outcomes: string[];
  minutesUrl?: string;
  /**
   * 社区报道 / 展会详情页外链（可选）：卡片上的「查看详情」按钮指向它。
   * 与 `minutesUrl`（纪要）分开——纪要是会议记录，报道是对外发布的详情页。
   */
  reportUrl?: string | null;
}

export interface MetricValue {
  value: number;
  unit?: string;
  delta?: number;
  deltaDirection?: DeltaDirection;
}

/**
 * data/home.json 的 data 结构。
 *
 * **不含独立开发者人数**：该指标自 ADR-0017 起为**读时派生**——不落盘、不由采集器回填，
 * 见 `HomeSummary.externalDeveloperCount`。
 */
export interface HomeFileData {
  /** 伙伴单位数：口径 = 组织档案内 `type` 为 `tsc` / `participant` 者（不含 operation 与 individual；二者单列「其他」） */
  partnerCount: MetricValue;
  summitCount: MetricValue;
  useCaseCount: MetricValue;
  nextSummitId: string | null;
}

/**
 * GET /api/home/summary 的响应 data。
 *
 * `externalDeveloperCount` 的**出参形状不变**（仍为 `MetricValue`，ADR-0017 决策 8），但值改为
 * **读时派生**：生效归属为伪组织 `unattributed` 且非机器人的 GitHub 账号数。
 * 字段名沿用旧称「外部开发者」；对外文案已统一为「独立开发者」，与 `Badge.tsx` 的
 * `TYPE_LABEL.individual`、组织墙文案一致。改名会波及契约 / 校验 / 前端，收益不抵风险，故保留。
 *
 * **不带 `delta` / `deltaDirection`**：环比须基于历史快照（07 §2.2 P1 待办 ②），
 * 不得由「当前值 − 上次值」伪造。
 */
export interface HomeSummary extends Omit<HomeFileData, 'nextSummitId'> {
  externalDeveloperCount: MetricValue;
  /** GitHub 数据刷新时间（`github-events.json` 信封 updatedAt，即最近一次采集写入时刻）；文件未生成时为 null */
  githubUpdatedAt: string | null;
  /** Confluence 数据刷新时间（`confluence-accounts.json` 信封 updatedAt，即最近一次采集写入时刻）；文件未生成时为 null */
  confluenceUpdatedAt: string | null;
  nextSummit: SummitSummary | null;
  updatedAt: string;
}

/**
 * 组织卡片的各维度 top 贡献者条目（ADR-0016）：服务端聚合、随 scope=contributing 一次下发。
 * GitHub 维度取 `Contributor.name` / `avatarUrl`、`value = commits`；
 * Confluence 维度取 `displayName`、`value = edits`，**无头像字段**（前端首字母色块降级）。
 */
export interface OrganizationTopContributor {
  name: string;
  avatarUrl?: string;
  value: number;
}

/**
 * 组织卡片派生字段（ADR-0016）：原始贡献指标 + 各维度 top3；原 contributionScore/contributionLevel 已退役。
 *
 * v1.45 起卡片按平台拆成两个区块（GitHub / Confluence），每块各自给出数量与人数：
 * - GitHub：代码量（`linesChanged`）/ 贡献总人数（`githubContributorCount`）/ 提交数（`commits`）；
 * - Confluence：编辑次数（`confluenceEdits`）/ 贡献人数（`confluenceContributorCount`）。
 * 两个「人数」均是**去重账号数**，按生效归属分桶，判据为「该平台任一维度贡献 > 0」。
 */
export interface OrganizationCard extends Organization {
  /** 代码贡献量：已合并 PR 内提交总数（github.commits）；无记录为 0 */
  commits?: number;
  /** 代码量：已合并 PR 的新增 + 删除行数之和（github.linesChanged）；无记录为 0 */
  linesChanged?: number;
  /**
   * **代码行数（存量归属，docs/13）**：固定快照上按 `git blame` 归到该组织的当前行数。
   * 与 `linesChanged`（PR churn）**不是同一口径，不可相加**；全社区恒有
   * `Σ 组织 codeLines + unattributed ≡ code-lines.json 的总行数`。
   * `null` = 快照缺失 / 损坏（前端显示「—」，不用 0 冒充）。
   */
  codeLines?: number | null;
  /** 代码行数快照时间（ISO 8601）；快照不可用时为 null */
  codeLinesSnapshotAt?: string | null;
  /** GitHub 贡献总人数：生效归属桶内有任一 GitHub 贡献记录（PR / 提交 / Issue）的非机器账号数；无记录为 0 */
  githubContributorCount?: number;
  /** Confluence 贡献量：编辑量（confluence.edits，读时派生求和）；无记录为 0 */
  confluenceEdits?: number;
  /** Confluence 贡献人数：生效归属桶内有任一 Confluence 贡献记录（编辑 / 需求 / 议题分享）的账号数；无记录为 0 */
  confluenceContributorCount?: number;
  /** 各维度 top3：GitHub 按 commits、Confluence 按 edits 降序，并列稳定排序 */
  topContributors?: {
    github: OrganizationTopContributor[];
    confluence: OrganizationTopContributor[];
  };
}

export interface ContributionTotals {
  pullRequests: number;
  commits: number;
  issues: number;
  linesChanged: number;
  requirements: number;
  topicShares: number;
  /** 编辑量合计（Confluence 页面版本作者条数，见 `ConfluenceMetrics.edits` / ADR-0011） */
  edits: number;
}

export interface ContributionSummaryData {
  totals: ContributionTotals;
  orgCount: number;
  updatedAt: string;
}

/**
 * 例会参会矩阵（ADR-0005）—— 无主键、无规范化、无聚合。
 * 直接照搬运营台账：列为人名原文、行为日期，格子表示是否出席。
 */
export interface MeetingAttendanceRow {
  /** 例会日期，`YYYY-MM-DD` */
  date: string;
  /** 出席标记，与 columns 等长、同序（true=出席，false=缺席） */
  attendance: boolean[];
  /**
   * 该场例会的实际出席人数（含非成员列席者），由运营在台账「出勤人数」列维护（ADR-0022）。
   * 与 `attendance` 中 true 的计数**不是同一口径**：前者是全场实到人数，后者仅数矩阵成员列。
   * 未填（早期例会行）为 `null`；接口纯透传，不做派生。
   */
  participantCount?: number | null;
}

export interface MeetingAttendanceMatrix {
  /** 列头：人名原文（照搬台账，保留原序与原文） */
  columns: string[];
  /** 每次例会一行，保持台账原序（不在接口层排序） */
  rows: MeetingAttendanceRow[];
  /** 台账最后同步时间（ISO 8601），由采集脚本写入 */
  updatedAt?: string;
}

// ---------------------------------------------------------------------------
// 身份匹配控制台（04 §3.9 / §3.10 / §5.3.10～§5.3.15）
// ---------------------------------------------------------------------------

/** 来源类型：未来新增来源只需扩展此联合类型，Person 结构不变 */
export type IdentitySource = 'github' | 'confluence' | 'meeting';

/**
 * 自然人 —— 跨来源的身份根（04 §3.9）。
 * 与 Contributor 不同：Contributor 是 GitHub 账号维度档案，两者非一一对应。
 */
export interface Person {
  /** 不可变身份根主键（可读 slug，重名时末尾追加序号） */
  personId: string;
  displayName: string;
  /** 归属组织，**唯一真相**；null = 未归属（组织花名册由此字段派生） */
  orgId: string | null;
  avatarUrl?: string;
  createdAt: string;
  updatedAt: string;
}

/** 身份认领边 —— 把某来源账号判定为某自然人（04 §3.10） */
export interface IdentityClaim {
  claimId: string;
  personId: string;
  source: IdentitySource;
  /** 来源内稳定标识：github=githubId、confluence=accountId、meeting=人名原文 */
  accountKey: string;
  /** 认领时的来源展示名快照，仅作渲染兜底 */
  displayName?: string;
  createdAt: string;
  createdBy?: string;
}

/** `GET /api/identity/persons` 的响应条目 */
export interface PersonListItem extends Person {
  /** 该自然人当前持有的认领边数（派生） */
  claimCount: number;
}

/** 候选池条目的已归属引用 */
export interface IdentityCandidateOwner {
  personId: string;
  displayName: string;
  /** 该自然人的归属组织（Person.orgId，ADR-0014）；null = 未归属 */
  orgId: string | null;
  /** 组织展示名（读时解析 organizations.json）；未归属或档案缺失时为 null */
  orgName: string | null;
}

/**
 * 候选池条目：派生、不落盘（04 §5.3.11）；响应不含邮箱等敏感字段。
 *
 * 按 `source` 收窄的**判别联合**：每种来源只带自己的 `metrics`，
 * 避免出现「confluence 候选却带 github 字段」这类非法组合。
 */
export type IdentityCandidate =
  | GithubIdentityCandidate
  | ConfluenceIdentityCandidate
  | MeetingIdentityCandidate;

interface IdentityCandidateBase {
  accountKey: string;
  displayName: string;
  /** 空数组 = 待认领；长度 > 1 = 冲突（同一账号被多个自然人引用） */
  claimedBy: IdentityCandidateOwner[];
}

/** GitHub 候选：`metrics` 取自 `github-accounts.json` 的 `github` 基线快照（采集器写入，读路径不消费；无采集记录时缺失） */
export interface GithubIdentityCandidate extends IdentityCandidateBase {
  source: 'github';
  /** GitHub login（contributorId，小写）；与 displayName（GitHub name）同时展示 */
  login: string;
  avatarUrl?: string;
  metrics?: Omit<GithubMetrics, 'repos'>;
  /** 采集口径归属（`github-accounts.json` 落盘 `orgId`，ADR-0014）；null = 独立贡献者 */
  orgId: string | null;
  /** 组织展示名（读时解析 organizations.json）；未归属或档案缺失时为 null */
  orgName: string | null;
}

/** Confluence 候选：每条都至少被 @ 过一次，`metrics` 恒有值 */
export interface ConfluenceIdentityCandidate extends IdentityCandidateBase {
  source: 'confluence';
  metrics: ConfluenceMetrics;
  /** 采集口径归属（落盘 `orgId`）；null = 采集器未归属。候选池输出采集口径（非 effectiveOrgId），供认领冲突比对（ADR-0014） */
  orgId: string | null;
  /** 采集口径 `orgId` 的来源（落盘三值：alias / space / unattributed） */
  orgSource: ConfluenceOrgSource;
  /** 组织展示名（读时解析 organizations.json）；未归属或档案缺失时为 null */
  orgName: string | null;
}

/** 例会候选：人名原文，无指标 */
export interface MeetingIdentityCandidate extends IdentityCandidateBase {
  source: 'meeting';
}

/** `GET /api/identity/candidates` 的响应 data */
export interface IdentityCandidatesData {
  github: GithubIdentityCandidate[];
  confluence: ConfluenceIdentityCandidate[];
  meeting: MeetingIdentityCandidate[];
  /** 来源降级说明，如「confluence 数据源暂无数据」 */
  warnings: string[];
}

/** 花名册成员引用（Person 的展示子集） */
export type PersonRef = Pick<Person, 'personId' | 'displayName' | 'avatarUrl'>;

/** 组织花名册条目：派生、不落盘（04 §5.3.13） */
export interface OrgRosterEntry {
  /** 组织档案原文（只读取自 organizations.json） */
  organization: Organization;
  /** 归属该组织的自然人数 */
  memberCount: number;
  /** 成员清单，按 displayName 升序 */
  members: PersonRef[];
}

/** `GET /api/identity/org-roster` 的响应 data */
export interface OrgRosterData {
  organizations: OrgRosterEntry[];
  /** orgId 为 null 的自然人 */
  unassigned: PersonRef[];
  updatedAt: string;
}

/** `DELETE /api/identity/persons/:personId` 的响应 data（物理删除，仅限误建/重复提取，不可逆） */
export interface PersonDeleteResult {
  personId: string;
  /** 随物理删除一并解除的认领边数 */
  removedClaims: number;
}

/** `DELETE /api/identity/claims/:claimId` 的响应 data */
export interface ClaimDeleteResult {
  claimId: string;
  personId: string;
  source: IdentitySource;
  accountKey: string;
}

// ---------------------------------------------------------------------------
// 版本发布（04 §3.13～§3.15 / §5.3.18，ADR-0019）
// ---------------------------------------------------------------------------

/** github-releases.json 落盘条目：GitHub Release 原子事实 */
export interface GithubReleaseEvent {
  /** 仓库全名 owner/repo */
  repository: string;
  /** tag 名，原样落盘（如 `v2.1.0`）——版本展示的权威字段 */
  tag: string;
  /** 发布名称（GitHub release name；与 tag 不同时仅作参考展示） */
  name: string;
  /** 发布时间 publishedAt（ISO 8601 UTC）——「最新版本」排序的唯一依据 */
  publishedAt: string;
  /** Release 页面地址 */
  url: string;
}

/** github-releases.json 的 data 结构：采集范围内仓库清单 + Release 原子事实 */
export interface GithubReleasesFileData {
  /**
   * 采集范围内全部仓库（白名单 / 组织枚举的解析结果，采集时固化）；
   * 「无 Release 仓库」的口径分母由它提供，不能由 releases 反推（有 Release 才有记录）
   */
  repositories: string[];
  /** Release 原子事实（draft 不采集，每个一条） */
  releases: GithubReleaseEvent[];
}

/** 单条 Release 引用（读时派生出参形状，字段取自 `GithubReleaseEvent`） */
export interface RepoReleaseRef {
  tag: string;
  name: string;
  publishedAt: string;
  url: string;
}

/** 单组件发布摘要（读时派生） */
export interface RepoReleaseSummary {
  /** 仓库全名 owner/repo */
  repoId: string;
  /** 累计发布次数（恒等于 `releases.length`） */
  releaseCount: number;
  /** 最近一次发布（按 publishedAt 最新，恒等于 `releases[0]`） */
  latest: RepoReleaseRef;
  /**
   * 该组件全部版本历史（ADR-0024）：恒按 `publishedAt` **倒序**（最新在前），
   * 供版本发布页行内展开浏览；由同一份原子事实派生，与 `latest` / `releaseCount` 结构上恒等。
   */
  releases: RepoReleaseRef[];
}

/** `GET /api/repo-releases` 的响应 data */
export interface RepoReleasesData {
  /** 有 Release 的组件（按最近发布倒序） */
  repos: RepoReleaseSummary[];
  /** 采集范围内仓库总数 */
  totalInScope: number;
  /** 无 Release 的仓库（repoId 升序） */
  reposWithoutReleases: string[];
  /** 近 90 天（与「自今起 N 天」同口径，宽松含边界当天）发布次数 */
  recent90dCount: number;
  /** 最近一次发布（无则 null） */
  latestRelease: {
    repoId: string;
    tag: string;
    publishedAt: string;
  } | null;
  /** 平均发布周期（天，保留 1 位小数）：各组件内部发布间隔均值、再按组件等权平均；无任一组件 ≥2 次发布时为 null */
  avgDaysBetweenReleases: number | null;
  updatedAt: string;
}

// ---------------------------------------------------------------------------
// 代码行数（docs/13-code-lines-metric.md）：静态物理行快照，非测试 + 测试
// ---------------------------------------------------------------------------

/**
 * `code-lines.json` 的单仓库行数（落盘原子事实）。
 *
 * 口径（docs/13）：
 * - **物理行**：空行、注释行计入；最后一行无换行符也计 1 行；
 * - **非测试 + 测试 = 总行数**（对同一批计入文件构成完备划分）；
 * - 排除锁文件 / > 阈值的大 JSON 生成数据 / 依赖目录 / 二进制；
 * - 测试行只统计 `test/`、`tests/` 目录下的**代码语言**文件（shell e2e 等不计入）。
 *
 * `authors` 是 **git blame 归属**（`blame -w -C -C`，当前行归最后修改者）：
 * 落盘只存 `login` / `githubId` / 邮箱域名 / 匿名 key，**不落完整邮箱**；
 * 恒等式 `Σ authors[].lines === totalLines` 在落盘校验器断言。
 * 落盘只存计数与快照，占比与组织归属由读时派生（见 `CodeLinesRepoView.share` / `CodeLinesData.byOrg`）。
 */
export interface CodeLinesAuthor {
  /** 匿名作者 key（邮箱 sha1 前 16 位；`unresolved` = blame 失败或无 git 历史） */
  authorKey: string;
  /** GitHub login（来自 `users.noreply.github.com` 邮箱）；解析不到为 null */
  login: string | null;
  /** GitHub 数字账号 ID（`12345+login@users.noreply.github.com`）；解析不到为 null */
  githubId: number | null;
  /** 邮箱域名（小写；noreply 为 null）——用于按 `Organization.emailDomains` 归属 */
  emailDomain: string | null;
  /** 该作者在快照中拥有的当前行数 */
  lines: number;
}

export interface CodeLinesRepo {
  /** 仓库全名 owner/repo */
  repoId: string;
  /** 快照提交 SHA */
  commit: string;
  /** 非测试物理行 */
  nonTestLines: number;
  /** 测试物理行 */
  testLines: number;
  /** 总物理行 = nonTestLines + testLines */
  totalLines: number;
  /** 参与统计的文件数（测试 + 非测试） */
  files: number;
  /** blame 作者归属（按 lines 降序）；恒有 Σ lines === totalLines */
  authors: CodeLinesAuthor[];
}

/** `code-lines.json` 的 data 结构 */
export interface CodeLinesFileData {
  /** 快照时间（ISO 8601），同一文件内所有仓库共用 */
  snapshotAt: string;
  repos: CodeLinesRepo[];
}

/** `GET /api/code-lines` 的单仓库出参：追加占比（0~1，读时派生） */
export interface CodeLinesRepoView extends CodeLinesRepo {
  /** 该仓库总行数 ÷ 全社区总行数；全社区为 0 时为 0 */
  share: number;
}

export interface CodeLinesTotals {
  nonTestLines: number;
  testLines: number;
  totalLines: number;
}

/** 组织维度的代码行数（读时派生：blame 作者 → 账号 → 认领边 → 自然人 → 组织） */
export interface CodeLinesOrgLines {
  /** 组织 orgId；解析不到时为伪组织 `unattributed` */
  orgId: string;
  /** 该组织在快照中拥有的当前行数 */
  lines: number;
}

/** `GET /api/code-lines` 的响应 data */
export interface CodeLinesData {
  /** 快照时间（ISO 8601） */
  snapshotAt: string;
  /** 按总行数降序（并列按 repoId 升序） */
  repos: CodeLinesRepoView[];
  totals: CodeLinesTotals;
  /** 按组织汇总（lines 降序）；恒有 Σ lines === totals.totalLines */
  byOrg: CodeLinesOrgLines[];
  /** 数据文件信封 updatedAt（采集落盘时刻） */
  updatedAt: string;
}
