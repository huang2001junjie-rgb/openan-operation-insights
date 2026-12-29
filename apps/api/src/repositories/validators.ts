import {
  CodeLinesFileData,
  ConfluenceAccount,
  ConfluenceRequirementEvent,
  Contributor,
  GithubContributionEvent,
  GithubReleasesFileData,
  HomeFileData,
  IdentityClaim,
  MeetingAttendanceMatrix,
  MeetingAttendanceRow,
  Person,
  SummitDetail,
  MetricValue,
  Organization,
  OrganizationContribution,
  OrganizationWiki,
} from '../contract/entities';

/** 例会日期固定为 YYYY-MM-DD（04 文档 §3.8） */
const MEETING_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isString = (value: unknown): value is string => typeof value === 'string';
const isNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value);
const isNonNegativeInteger = (value: unknown): value is number =>
  isNumber(value) && Number.isInteger(value) && value >= 0;
const isBoolean = (value: unknown): value is boolean => typeof value === 'boolean';
const isStringArray = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every(isString);
const isNullableString = (value: unknown): value is string | null | undefined =>
  value === undefined || value === null || isString(value);

const ORGANIZATION_TYPES = ['tsc', 'participant', 'operation', 'individual'];
const DELTA_DIRECTIONS = ['up', 'down', 'flat'];

function isMetricValue(value: unknown): value is MetricValue {
  if (!isObject(value)) return false;
  if (!isNumber(value.value)) return false;
  if (value.unit !== undefined && !isString(value.unit)) return false;
  if (value.delta !== undefined && !isNumber(value.delta)) return false;
  if (value.deltaDirection !== undefined && !DELTA_DIRECTIONS.includes(String(value.deltaDirection)))
    return false;
  return true;
}

export function isOrganization(value: unknown): value is Organization {
  if (!isObject(value)) return false;
  return (
    isString(value.orgId) &&
    isString(value.name) &&
    isString(value.logoUrl) &&
    isString(value.homepageUrl) &&
    ORGANIZATION_TYPES.includes(String(value.type)) &&
    isStringArray(value.tags) &&
    (value.aliases === undefined || isObject(value.aliases)) &&
    (value.emailDomains === undefined || isStringArray(value.emailDomains)) &&
    isNullableString(value.joinedAt) &&
    // displayOrder 为 v1.24 新增可选字段（ADR-0016）：缺失合法（向后兼容），存在时必须为有限数字
    (value.displayOrder === undefined || isNumber(value.displayOrder)) &&
    isNullableString(value.description)
  );
}

export function isOrganizationArray(value: unknown): value is Organization[] {
  return Array.isArray(value) && value.every(isOrganization);
}

export function isContribution(value: unknown): value is OrganizationContribution {
  if (!isObject(value)) return false;
  const github = value.github;
  return (
    isString(value.orgId) &&
    isString(value.orgName) &&
    isString(value.logoUrl) &&
    isString(value.homepageUrl) &&
    isObject(github) &&
    isNumber(github.pullRequests) &&
    // commits 为后续新增指标：旧数据文件可能缺失，存在时必须为数字（服务层读取统一按 0 归一化）
    (github.commits === undefined || isNumber(github.commits)) &&
    isNumber(github.issues) &&
    isNumber(github.linesChanged) &&
    isNumber(github.repos) &&
    isString(value.updatedAt)
  );
}

export function isContributionArray(value: unknown): value is OrganizationContribution[] {
  return Array.isArray(value) && value.every(isContribution);
}

export function isWiki(value: unknown): value is OrganizationWiki {
  if (!isObject(value)) return false;
  const confluence = value.confluence;
  return (
    isString(value.orgId) &&
    isString(value.orgName) &&
    isString(value.logoUrl) &&
    isObject(confluence) &&
    isNumber(confluence.requirements) &&
    isNumber(confluence.topicShares) &&
    // edits 为新增指标（ADR-0011）：不兼容变更已随 schemaVersion 提升，故要求必须存在
    isNumber(confluence.edits) &&
    isString(value.updatedAt)
  );
}

export function isWikiArray(value: unknown): value is OrganizationWiki[] {
  return Array.isArray(value) && value.every(isWiki);
}

/** 落盘允许的采集口径归属来源（`'claim'` 只出现在接口出参，见 ADR-0010） */
const CONFLUENCE_ORG_SOURCES = ['alias', 'space', 'unattributed'];

/**
 * 账号级 Confluence 条目（04 文档 §3.11）：
 * - `accountId` 必填且非空（退化兜底值由采集器给出）；
 * - `orgId` / `personId` 必须显式出现，取值 `string | null`（`null` = 未归属 / 未认领）；
 * - `orgSource` 必须为 `alias` / `space` / `unattributed`（v3 新增，ADR-0010）；
 * - `confluence` 计数与组织级同构。
 */
export function isConfluenceAccount(value: unknown): value is ConfluenceAccount {
  if (!isObject(value)) return false;
  const accountId = value.accountId;
  if (!isString(accountId) || accountId.length === 0) return false;

  const confluence = value.confluence;
  return (
    isString(value.displayName) &&
    (value.orgId === null || isString(value.orgId)) &&
    CONFLUENCE_ORG_SOURCES.includes(String(value.orgSource)) &&
    (value.personId === null || isString(value.personId)) &&
    isObject(confluence) &&
    isNumber(confluence.requirements) &&
    isNumber(confluence.topicShares) &&
    isNumber(confluence.edits) &&
    isString(value.updatedAt)
  );
}

export function isConfluenceAccountArray(value: unknown): value is ConfluenceAccount[] {
  return Array.isArray(value) && value.every(isConfluenceAccount);
}

/**
 * `confluence-requirements.json` 需求级事实（04 §3.16 / ADR-0021）：
 * - 幂等键 = pageId + rowIndex + accountId，三键均为必填字符串 / 非负整数；
 * - `release` 必须显式出现，取值 `string | null`（`null` = 祖先链未取到 release，采集告警）；
 * - `requirementTitle` 允许空串（标题列缺失的行）。
 */
export function isConfluenceRequirementEvent(value: unknown): value is ConfluenceRequirementEvent {
  if (!isObject(value)) return false;
  return (
    isString(value.accountId) &&
    isString(value.requirementTitle) &&
    isString(value.pageId) &&
    isString(value.pageTitle) &&
    (value.release === null || isString(value.release)) &&
    isNonNegativeInteger(value.rowIndex)
  );
}

export function isConfluenceRequirementEventArray(
  value: unknown,
): value is ConfluenceRequirementEvent[] {
  return Array.isArray(value) && value.every(isConfluenceRequirementEvent);
}

/**
 * 贡献者内嵌的 GitHub 指标（ADR-0003）：整体可选，存在时字段校验与组织贡献一致（commits 兼容缺失）。
 *
 * `repoIds` 为 v2 新增（ADR-0017 决策 15）：组织级 `repos` 是去重数，只能由账号级仓库清单取并集得出，
 * 故随 `github-accounts.json` 的 schemaVersion 提升为**必填**（不兼容变更，存量数据由回填脚本补齐）。
 */
function isGithubMetrics(value: unknown): value is Contributor['github'] {
  if (!isObject(value)) return false;
  return (
    isNumber(value.pullRequests) &&
    (value.commits === undefined || isNumber(value.commits)) &&
    isNumber(value.issues) &&
    isNumber(value.linesChanged) &&
    isNumber(value.repos) &&
    isStringArray(value.repoIds)
  );
}

export function isContributor(value: unknown): value is Contributor {
  if (!isObject(value)) return false;
  return (
    isString(value.contributorId) &&
    isNumber(value.githubId) &&
    isString(value.name) &&
    isNullableString(value.orgId) &&
    isNullableString(value.avatarUrl) &&
    (value.github === undefined || isGithubMetrics(value.github))
  );
}

export function isContributorArray(value: unknown): value is Contributor[] {
  return Array.isArray(value) && value.every(isContributor);
}

/** ISO 8601 时刻（UTC 或带偏移）：事件时间戳的唯一合法形态 */
const ISO_INSTANT_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/;

/**
 * `github-events.json` v2 落盘事件（GitHub 侧唯一原子事实）：
 * - `author` 允许为 null（已注销账号）；
 * - `email` / `commitEmail` **禁止落盘**，故不在此校验；
 * - `timestamp` **必填且可解析**（ADR-0018 决策 4）：区间口径靠它切片，缺时间的事件在采集期
 *   已被拦下（不落盘 + WARN + `.sync-state` 计数），故读路径不再需要 null 分支。
 *   校验器把这条约束前移到落盘边界——写侧一旦回归，读失败（fail-fast）而不是静默漏算。
 */
function isGithubContributionEvent(value: unknown): value is GithubContributionEvent {
  if (!isObject(value)) return false;
  const kind = value.kind;
  const author = value.author;
  const timestamp = value.timestamp;
  return (
    (kind === 'pullRequest' || kind === 'issue') &&
    isString(value.repository) &&
    isNumber(value.number) &&
    (author === null ||
      (isObject(author) &&
        isString(author.login) &&
        (author.githubId === null || isNumber(author.githubId)) &&
        isNullableString(author.name) &&
        isNullableString(author.avatarUrl))) &&
    isNumber(value.linesChanged) &&
    isString(timestamp) &&
    ISO_INSTANT_PATTERN.test(timestamp) &&
    !Number.isNaN(Date.parse(timestamp)) &&
    isNumber(value.commitCount)
  );
}

export function isGithubContributionEventArray(
  value: unknown,
): value is GithubContributionEvent[] {
  return Array.isArray(value) && value.every(isGithubContributionEvent);
}

/**
 * github-releases.json data 校验（ADR-0019）。
 * draft 不采集，故 publishedAt 必填且可解析——与 github-events 的 timestamp 同思路：
 * 它是「最新版本 / 近 90 天」口径的唯一切片依据，写侧回归则读路径 fail-fast。
 */
export function isGithubReleasesFileData(value: unknown): value is GithubReleasesFileData {
  if (!isObject(value)) return false;
  if (!isStringArray(value.repositories)) return false;
  if (!value.repositories.every((repo) => repo.includes('/'))) return false;
  if (!Array.isArray(value.releases)) return false;
  return value.releases.every((release) => {
    if (!isObject(release)) return false;
    return (
      isString(release.repository) &&
      release.repository.includes('/') &&
      isString(release.tag) &&
      isString(release.name) &&
      isString(release.publishedAt) &&
      ISO_INSTANT_PATTERN.test(release.publishedAt) &&
      !Number.isNaN(Date.parse(release.publishedAt)) &&
      isString(release.url)
    );
  });
}

export function isSummitDetail(value: unknown): value is SummitDetail {
  if (!isObject(value)) return false;
  return (
    isString(value.id) &&
    isString(value.name) &&
    isString(value.startDate) &&
    isString(value.endDate) &&
    isString(value.location) &&
    isString(value.websiteUrl) &&
    isBoolean(value.isUpcoming) &&
    isString(value.description) &&
    isNullableString(value.hostOrgId) &&
    isString(value.host) &&
    isNumber(value.attendeeCount) &&
    isStringArray(value.attendingOrganizations) &&
    isStringArray(value.agendaHighlights) &&
    isStringArray(value.outcomes) &&
    isNullableString(value.minutesUrl) &&
    isNullableString(value.reportUrl)
  );
}

export function isSummitDetailArray(value: unknown): value is SummitDetail[] {
  return Array.isArray(value) && value.every(isSummitDetail);
}

function isMeetingAttendanceRow(value: unknown): value is MeetingAttendanceRow {
  if (!isObject(value)) return false;
  const participantCount = (value as { participantCount?: unknown }).participantCount;
  return (
    isString(value.date) &&
    MEETING_DATE_PATTERN.test(value.date) &&
    Array.isArray(value.attendance) &&
    value.attendance.every(isBoolean) &&
    (participantCount === undefined ||
      participantCount === null ||
      (typeof participantCount === 'number' && Number.isInteger(participantCount) && participantCount >= 0))
  );
}

/**
 * 例会参会矩阵（04 文档 §3.8）：
 * - columns 非空字符串数组；
 * - 每行 date 为 YYYY-MM-DD，attendance 与 columns 等长；
 * - 每行 participantCount 缺省 / null / 非负整数；
 * - updatedAt 可选。
 */
export function isMeetingAttendanceMatrix(value: unknown): value is MeetingAttendanceMatrix {
  if (!isObject(value)) return false;
  const columns = value.columns;
  if (!isStringArray(columns) || columns.length === 0) return false;

  const rows = value.rows;
  if (!Array.isArray(rows) || !rows.every(isMeetingAttendanceRow)) return false;
  if (!rows.every((row) => (row as MeetingAttendanceRow).attendance.length === columns.length)) {
    return false;
  }

  return value.updatedAt === undefined || isString(value.updatedAt);
}

/**
 * `home.json` 的 data 校验（schemaVersion 2，ADR-0017）。
 *
 * **不校验 `externalDeveloperCount`**：该字段已从落盘结构中移除，独立开发者人数改为读时派生。
 * 校验器对多余字段一律放行，故历史文件残留该字段不会 fail-fast（残留值也不再被任何读路径使用）。
 */
export function isHomeFileData(value: unknown): value is HomeFileData {
  if (!isObject(value)) return false;
  return (
    isMetricValue(value.partnerCount) &&
    isMetricValue(value.summitCount) &&
    isMetricValue(value.useCaseCount) &&
    isNullableString(value.nextSummitId)
  );
}

const IDENTITY_SOURCES = ['github', 'confluence', 'meeting'];

/**
 * 自然人（04 文档 §3.9）：
 * - `personId` / `displayName` / 时间戳必填；
 * - `orgId` 必须显式出现，取值 `string | null`（`null` = 未归属）；
 * - `avatarUrl` 可选。
 */
export function isPerson(value: unknown): value is Person {
  if (!isObject(value)) return false;
  return (
    isString(value.personId) &&
    isString(value.displayName) &&
    (value.orgId === null || isString(value.orgId)) &&
    isNullableString(value.avatarUrl) &&
    isString(value.createdAt) &&
    isString(value.updatedAt)
  );
}

export function isPersonArray(value: unknown): value is Person[] {
  return Array.isArray(value) && value.every(isPerson);
}

/**
 * 身份认领边（04 文档 §3.10）：
 * - `claimId` / `personId` / `source` / `accountKey` / `createdAt` 必填；
 * - `displayName`、`createdBy` 可选；
 * - 不做唯一性校验（同一账号可被多人引用）。
 */
export function isIdentityClaim(value: unknown): value is IdentityClaim {
  if (!isObject(value)) return false;
  return (
    isString(value.claimId) &&
    isString(value.personId) &&
    IDENTITY_SOURCES.includes(String(value.source)) &&
    isString(value.accountKey) &&
    isNullableString(value.displayName) &&
    isString(value.createdAt) &&
    isNullableString(value.createdBy)
  );
}

export function isIdentityClaimArray(value: unknown): value is IdentityClaim[] {
  return Array.isArray(value) && value.every(isIdentityClaim);
}

/**
 * 代码行数快照（docs/13-code-lines-metric.md）：
 * - `snapshotAt` 必须是可解析的 ISO 时刻；
 * - 每仓库计数必须为非负整数，且 `totalLines === nonTestLines + testLines`
 *   （恒等式在落盘层就校验，避免把「两列之和不等于总数」的数据带进读路径）；
 * - `authors` 必须是数组，且 `Σ authors[].lines === totalLines`
 *   （blame 归属不完整的数据一律拒收，组织维度派生依赖这条恒等式）。
 */
export function isCodeLinesFileData(value: unknown): value is CodeLinesFileData {
  if (!isObject(value)) return false;
  if (!isString(value.snapshotAt) || Number.isNaN(Date.parse(value.snapshotAt))) return false;
  if (!Array.isArray(value.repos)) return false;
  return value.repos.every((repo) => {
    if (!isObject(repo)) return false;
    if (
      !isString(repo.repoId) ||
      !isString(repo.commit) ||
      !isNonNegativeInteger(repo.nonTestLines) ||
      !isNonNegativeInteger(repo.testLines) ||
      !isNonNegativeInteger(repo.totalLines) ||
      repo.totalLines !== repo.nonTestLines + repo.testLines ||
      !isNonNegativeInteger(repo.files) ||
      !Array.isArray(repo.authors)
    ) {
      return false;
    }
    let authorLines = 0;
    for (const author of repo.authors) {
      if (!isObject(author)) return false;
      if (
        !isString(author.authorKey) ||
        !isNullableString(author.login) ||
        !(author.githubId === null || isNonNegativeInteger(author.githubId)) ||
        !isNullableString(author.emailDomain) ||
        !isNonNegativeInteger(author.lines)
      ) {
        return false;
      }
      authorLines += author.lines;
    }
    return authorLines === repo.totalLines;
  });
}
