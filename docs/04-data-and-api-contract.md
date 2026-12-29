# 04 · 数据模型与接口契约

> 依赖文档：`02-frontend-design.md`、`03-backend-design.md`
> 定位：本文档是前后端协作的**唯一契约来源**。任何字段新增、改名、类型变更都必须先更新本文档。

---

## 1. 数据文件总览

| 文件 | 顶层结构 | 承载内容 | 记录量级 |
| --- | --- | --- | --- |
| `data/home.json` | `JsonFileEnvelope<HomeFileData>` | 首页**三项人工指标** + 下一次峰会引用（独立开发者人数已改为读时派生，不再落盘，ADR-0017） | 1 |
| `data/organizations.json` | `JsonFileEnvelope<Organization[]>` | 组织档案（TSC 成员单位 / 参与单位 / 运营单位 / 独立开发者伪组织）；**同时是组织级派生投影的桶清单** | 数十 |
| `data/github-organizations.json` | `JsonFileEnvelope<OrganizationContribution[]>` | GitHub 维度贡献（采集器仍写，但**已降级为基线快照**，读路径不依赖，ADR-0017）；组织级数字改由 `github-events.json` 按生效归属派生（见 3.2 / 3.12） | 数十 |
| `data/github-events.json` | `JsonFileEnvelope<GithubContributionEvent[]>` | GitHub **事件级明细**（已合并 PR / Issue，每仓每号一条）——GitHub 侧**唯一原子事实**；组织级 / 账号级 / 仓库级的一切数字都由它读时派生（见 3.12） | 数百～数千 |
| `data/github-releases.json` | `JsonFileEnvelope<GithubReleasesFileData>` | GitHub **Release 原子事实**（每个 Release 一条，draft 不采集）+ 采集范围内仓库清单——版本发布页（`/releases`）的读时派生来源（见 3.13～3.15，ADR-0019） | 数十～数百 |
| `data/confluence-organizations.json` | `JsonFileEnvelope<OrganizationWiki[]>` | wiki 维度贡献（Confluence） | 数十 |
| `data/github-accounts.json` | `JsonFileEnvelope<Contributor[]>` | 个人贡献者**账号档案**（GitHub 账号维度：姓名 / 头像 / `githubId` / 采集口径 `orgId`）；⚠️ 其 `github` 指标已降级为**基线快照**，读路径不再消费（见 3.7） | 数百 |
| `data/confluence-accounts.json` | `JsonFileEnvelope<ConfluenceAccount[]>` | Confluence 账号级事实（账号 × 三个维度：需求 / 议题分享 / 编辑；组织级的求和来源，ADR-0010） | 数十～数百 |
| `data/confluence-requirements.json` | `JsonFileEnvelope<ConfluenceRequirementEvent[]>` | Confluence **需求级原子事实**（Requirement Proposal 表格：联系人 × 需求行，幂等键 `pageId+rowIndex+accountId`；个人模式需求明细的唯一来源，ADR-0021）。首次 `collect:wiki` 前可缺失（降级为空 + `updatedAt=null`） | 数十～数百 |
| `data/summits.json` | `JsonFileEnvelope<SummitDetail[]>` | 峰会时间线与详情 | 十余 |
| `data/meetings.json` | `JsonFileEnvelope<MeetingAttendanceMatrix>` | 例会参会矩阵（人 × 日期） | 1 |
| `data/persons.json` | `JsonFileEnvelope<Person[]>` | 自然人档案（身份匹配控制台的**点**） | 数十 |
| `data/identity-claims.json` | `JsonFileEnvelope<IdentityClaim[]>` | 身份认领映射边（自然人 ←→ 来源账号） | 数百 |

> **命名规则**：契约文件统一为 `<source>-<grain>.json`，`source ∈ {github, confluence}`、`grain ∈ {organizations, accounts}`。`accounts` 指**平台账号**层（GitHub `githubId` / Confluence `accountId`），与自然人档案 `persons.json` 是不同层级，勿混用。改名由来与前后对照见 **ADR-0008**。

> 另有 `data/.identity-audit.jsonl`：身份认领的 **append-only 审计流水**，**非契约**、不参与结构校验、接口不返回（先例同 `data/.sync-state.json`）。记录认领 / 解除 / 删除 / 归属变更，字段见 5.3.15。

### 1.1 通用文件信封

所有数据文件统一结构，便于版本演进与校验：

```json
{
  "schemaVersion": 1,
  "updatedAt": "2026-09-18T09:00:00Z",
  "data": []
}
```

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `schemaVersion` | number | ✅ | 数据结构版本。结构发生不兼容变更时 +1，加载器据此决定是否兼容或拒绝 |
| `updatedAt` | string (ISO 8601, UTC) | ✅ | 该文件最后更新时间，用于前端展示"数据更新时间" |
| `data` | object \| array | ✅ | 实际业务数据，结构见第 3 节 |

> **版本号逐文件独立**（示例里的 `1` 只是通用形状）。各文件当前期望值由 `repositories.module.ts` 的 `makeRepository(…, schemaVersion)` 单点声明，读侧不匹配即 fail-fast：`JsonRepository` 抛 `DATA_CORRUPTED`（**`50001`**，日志「`<file> schemaVersion 不匹配：期望 N，实际 M`」）并置降级位，**不做兼容降级、不静默读旧值**：
>
> | 文件 | `schemaVersion` | 提升由来 |
> | --- | --- | --- |
> | `home.json` | **2** | v2 删除 `externalDeveloperCount`，独立开发者人数改读时派生（ADR-0017） |
> | `confluence-organizations.json` | **3** | v2 `bestPractices → topicShares`（ADR-0009）；v3 新增 `edits`（ADR-0011） |
> | `confluence-accounts.json` | **4** | v3 新增 `orgSource`（ADR-0010）；v4 新增 `edits`（ADR-0011） |
> | `github-accounts.json` | **3** | v2 在 `github` 下新增**必填** `repoIds`（仓库清单，ADR-0017 决策 15）：组织级 `repos` 是去重数，只能由账号级清单取并集得出；**v3 删除人工字段 `joinedAt` / `description`**（ADR-0023：收敛为纯自动采集产物，存量用 `npm run migrate:github-accounts-v3` 抬信封）。⚠️ 事件明细上线后该文件的 `github` 指标已不参与读路径（降级为基线快照，见 3.7） |
> | `github-events.json` | **2** | v1 新文件（GitHub 侧**唯一原子事实**，见 3.12）；**v2** 把 `timestamp` 由 `string \| null` 升为**必填 `string`**——它是区间口径的唯一切片依据，可空会让同一份文件在「全量 / 区间」两种读法下给出两个总量（ADR-0018 决策 4）。存量数据用 `npm run migrate:github-events-v2`（脚本已执行并移除） 抬信封版本（**只改信封、记录逐条不动**）。⚠️ 它**刻意不在** `seed-data/` 里：首次 `collect:github:full` 之前磁盘上不存在，属预期状态而非故障，启动自检只 WARN（见下方 ⚠️ 段） |
> | `github-releases.json` | **1** | v1 新文件（ADR-0019）：`releases` 原子事实 + `repositories` 采集范围清单。与 `github-events.json` 同为首次采集前可能缺失的文件，启动自检只 WARN |
> | `confluence-requirements.json` | **1** | v1 新文件（ADR-0021）：需求级原子事实。与上述两文件不同，**缺失不是错误而是「待采集」态**：读侧降级为空数组 + `updatedAt=null`，个人模式前端渲染「待采集」空态，自检只 WARN |
> | 其余（`organizations` / `github-organizations` / `summits` / `meetings` / `persons` / `identity-claims`） | **1** | 未发生不兼容变更 |
>
> ⚠️ 提升版本必须**同批原子切换**：`entities.ts`（落盘类型）+ `validators.ts`（结构校验）+ `repositories.module.ts`（期望值）+ `data/*.json`（信封）+ `apps/api/scripts/fixtures/seed-data/*.json`（离线自检的合成种子）。⚠️ 自 2026-12-16 起 `data/` **整体不入 git**（见 `10` §2）：其中的 `data/*.json`（信封）这一处**只存在于部署机**，升版时必须在部署机上执行迁移脚本或重跑采集，不能指望 `git pull` 带过去；升版前建议先手动跑一次 `openan-backup-data`（方案见 `10` §4，命令见 `12` §2.10）。
>
> ⚠️ 若新版本的字段值**无法凭空写出**（如 `repoIds` 需要历史仓库集合），存量数据要配一次性迁移脚本：`npm run backfill:github-repo-ids`（脚本已执行并移除）（`apps/api/scripts/backfill-github-repo-ids.mjs`（脚本已执行并移除），默认 dry-run，加 `--write` 落盘）。它从采集器元信息 `data/.sync-state.json` 的 `personRepos` 取集合——该集合与业务文件的 `github.repos` 计数同源，故**无需重跑采集器**；脚本幂等，任一账号解析不出集合即以退出码 1 拒绝写盘（此时应改跑增量采集重建集合）。回填后采集器的个人增量基线也改从业务文件的 `repoIds` 自持，不再依赖 `personRepos`（该字段降级为审计/回填来源）。⚠️ 若新版本**只收紧既有字段的必填性、不改值**（如 `github-events.json` v2 的 `timestamp`），迁移脚本可以只抬信封：`npm run migrate:github-events-v2`（`apps/api/scripts/bump-github-events-schema.mjs`（脚本已执行并移除），默认 dry-run，加 `--write` 落盘）——它**不校验也不改写记录**，故存量数据里若真有缺失值，抬版本后 `JsonRepository` 会以 `50001` fail-fast，届时重跑 `collect:github:full` 重建事件文件（采集期会整条拒绝缺时间的记录，见 3.12）。漏改**不会**让进程起不来——`DataBootstrapService.onApplicationBootstrap()` 对每个仓库 `try/catch` 读一遍，失败**不阻断启动**，随后 WARN「数据自检未通过（降级只读）」并由具体接口返回 `50001`（API 与采集器 CLI 都 `imports: [RepositoriesModule]`，故自检两边都会跑）。失败日志分两档：
>
> - **`github-events.json` 因「文件缺失」失败** → WARN「`github-events.json 尚未生成（GitHub 侧接口将返回 50001）：请先运行 npm run collect:github:full -w @openan/api 采集一次`」。这是首次采集前的**预期状态**，打 ERROR 会在每次启动 / 每次采集都留一条刺眼噪声，故降档并附下一步动作；
> - **其余一切失败**（含 `github-events.json` 的**结构校验不通过**，即「文件在但内容非法」）→ ERROR `启动自检失败：<file> → …`。结构损坏是真故障，不降档。正因如此，**漏改种子文件不会让 `npm run collect:*:check` 的断言直接变红**，只在自检日志里留痕——属容易被忽略的静默劣化，改版本时须逐项核对。

### 1.2 数据关联关系

```mermaid
erDiagram
  ORGANIZATION ||--o| CONTRIBUTION : "orgId"
  ORGANIZATION ||--o| WIKI : "orgId"
  ORGANIZATION |o--o{ CONFLUENCE_ACCOUNT : "orgId 可空"
  PERSON |o--o{ CONFLUENCE_ACCOUNT : "personId 可空"
  ORGANIZATION |o--o{ CONTRIBUTOR : "orgId 可空"
  ORGANIZATION ||--o| SUMMIT : "hostOrgId 可空"
  ORGANIZATION }o--o{ SUMMIT : "attendingOrganizations"
  HOME_FILE }o--|| SUMMIT : "nextSummitId"
  ORGANIZATION |o--o{ PERSON : "orgId 可空"
  PERSON ||--o{ IDENTITY_CLAIM : "personId"

  ORGANIZATION {
    string orgId PK
    string name
    string logoUrl
    string type
    string[] emailDomains
  }
  CONTRIBUTION {
    string orgId FK
    number pullRequests
    number commits
    number issues
    number linesChanged
  }
  WIKI {
    string orgId FK
    number requirements
    number topicShares
    number edits
  }
  CONFLUENCE_ACCOUNT {
    string accountId PK "Confluence accountId"
    string displayName
    string orgId FK "可空"
    string orgSource "alias | space | unattributed"
    string personId FK "可空"
    number requirements
    number topicShares
    number edits
  }
  CONTRIBUTOR {
    string contributorId PK
    number githubId
    string orgId FK "可空"
    string name
  }
  SUMMIT {
    string id PK
    string name
    string startDate
    string endDate
    string hostOrgId FK "可空"
    string[] attendingOrganizations
  }
  MEETING_ATTENDANCE {
    string[] columns "列名即人名（非主键）"
    string date "行头，YYYY-MM-DD"
    boolean[] attendance "与 columns 等长"
  }
  PERSON {
    string personId PK
    string displayName
    string orgId FK "可空"
  }
  IDENTITY_CLAIM {
    string claimId PK
    string personId FK
    string source "github 或 confluence 或 meeting"
    string accountKey
  }
```

**关联规则**：

- `Organization.orgId` 是全局唯一主键，`github-organizations.json`（已降级为基线快照，读路径不依赖，见 4.3）/ `confluence-organizations.json` / `summits.attendingOrganizations` 均以它关联。
- `Contributor.orgId` **可空**：⚠️ 为空只表示**采集未能归属**，**不等于独立开发者**（ADR-0017）——对外一律用派生的 `effectiveOrgId`（认领边派生的 `Person.orgId` → `orgId` → `'unattributed'`），是否独立开发者还须排除机器账号（见 3.7 / 5.3.8）。非空但组织档案缺失时，降级按独立贡献者处理并记 `WARN`。
- `Contributor.githubId`（GitHub 数字账号 ID）全局唯一，是阶段三采集归并与去重的稳定键，也是**认领边的匹配键**（`IdentityClaim.accountKey`，`source = 'github'`）——不做展示名模糊匹配（ADR-0017 决策 6）。
- `Summit.hostOrgId` **可空**：有值时关联 `Organization.orgId`（主办组织，前端可跳转档案）；为空时前端以 `host` 文本兜底展示。
- `Contributor` 是 **GitHub 侧唯一账号级原子事实**（见 3.7）；组织级 `OrganizationContribution.github` 由它按**生效归属 `effectiveOrgId`** 求和**派生**，覆盖组织档案全部组织，两个粒度不各自计算，从构造上消除漂移（ADR-0017）。
- `ConfluenceAccount` 是 **Confluence 账号级原子事实**（见 3.11）：`orgId` 与 `personId` 均可空（`null` = 未归属 / 未认领）；组织级 `OrganizationWiki.confluence` 由它按**生效归属 `effectiveOrgId`** 求和**派生**（ADR-0010），与 GitHub 侧同构、共用 `common/effective-org.ts` 的兜底链语义。
- 允许"有组织但无贡献记录"（新加入、暂未贡献）：此时接口返回该组织，指标补 `0`。
- 允许"有贡献记录但组织档案缺失"：`Service` 层以贡献记录内的 `orgName`/`logoUrl` 兜底，并记录 `WARN` 日志提示数据维护缺失。
- `attendingOrganizations` **存组织名称字符串**（便于人工维护可读性），`Service` 层负责按 `name`/`aliases` 反查 `orgId` 以便跳转。
- `MeetingAttendanceMatrix` **与任何实体都不关联**（独立实体，见 ADR-0005）：其 `columns` 是 Excel 台账表头**原文**（人名），**不是主键**，也不关联 `Organization` / `Contributor`，因此**不参与**组织归属判定与个人贡献统计口径。
- `Person.personId` 是**自然人身份根**主键（见 3.9），`IdentityClaim.personId` 以它关联；`Person.orgId` **可空**，为空表示**运营尚未裁定归属**——⚠️ 此时认领边**不会**把账号归属清零，而是**回落**到账号自身的采集口径 `orgId`（ADR-0017 决策 6），故「已认领」不等于「归属一定来自认领」（出参 `orgSource` 用于区分）。
- `IdentityClaim` 是**边**（见 3.10）：一条记录表示「某个来源账号被认领给某个自然人」。来源侧由 `source` + `accountKey` 指称；**本期不做唯一性校验**——同一账号可被多个自然人引用，同一自然人也可持有多个来源账号。
- **`Person.orgId` ≠ `Contributor.orgId`**：前者是**自然人级**归属（身份匹配控制台维护，为其唯一真相），后者是 **GitHub 账号级**归属（**采集口径**，采集器按别名/邮箱域名判定，见 07 文档 §3.2）。⚠️ 自 ADR-0017 起两者**不再并存互不覆盖**：账号被认领后，`Person.orgId`（经认领边）**优先**决定对外归属 `effectiveOrgId`，`Contributor.orgId` 退为兜底；Confluence 侧同构（ADR-0010）。看板取数一律走**生效口径**。
- `MeetingAttendanceMatrix.columns` 的人名**不自动关联** `Person`：本期只提供「人工把某个人名认领给某个自然人」的写入入口（见 5.3.14），不做自动匹配。
- 候选池（`IdentityCandidate`）与组织花名册（`OrgRosterEntry`）均为**派生结果**，不落盘、无对应数据文件，见 5.3.11 / 5.3.13。

---

## 2. 主键与命名规范

| 实体 | 主键 | 格式 | 示例 |
| --- | --- | --- | --- |
| 组织 | `orgId` | kebab-case，与 GitHub 组织名对齐（小写） | `openan-labs` |
| 贡献者 | `contributorId` | kebab-case，与 GitHub login 对齐（小写） | `octocat` |
| Confluence 账号 | `accountId` | Confluence 平台账号 ID；取不到时退化为 `displayName:<展示名>` | `5da66d619810cf0c3ce3a7ff` |
| 峰会 | `id` | kebab-case + 年份 | `openan-summit-2026` |
| 自然人 | `personId` | kebab-case 可读 slug；重名时末尾追加序号 | `zhang-san`、`zhang-san-2` |
| 身份认领边 | `claimId` | `clm_` + 4 位顺序号，由服务端生成、不可指定 | `clm_0007` |
| 例会参会矩阵 | **无主键** | 行 = 日期（`YYYY-MM-DD`），列 = 人名原文 | — |

**时间规范**：
- 所有时间字段均为 **ISO 8601 UTC** 字符串（带 `Z`），如 `"2026-09-18T09:00:00Z"`。
- 仅日期语义的字段（如峰会起止日）同样使用完整时间字符串，`00:00:00Z` 表示当天开始。
- **时区展示由前端负责**（本地化格式化），后端不做时区转换。

**命名规范**：
- JSON 与 API 字段统一 `camelCase`。
- 布尔字段 `is` / `has` 前缀。**唯一例外**：例会矩阵单元格 `present` 采用直陈式（`true` = 出席），因它是矩阵值而非实体属性。
- 数组字段使用复数名词（`tags`、`outcomes`）。
- 计数字段使用具体名词而非 `count` 后缀堆叠（`pullRequests`、`requirements`）。
- `personId` **一经创建不可变更**：重命名只改 `displayName`，避免已建立的认领边失效。来源账号以 `source` + `accountKey` 指称，与 `personId` 解耦。

---

## 3. 实体定义

### 3.1 `Organization`（组织档案）

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `orgId` | string | ✅ | 主键，kebab-case |
| `name` | string | ✅ | 展示名称 |
| `logoUrl` | string | ✅ | Logo 地址，对应 GitHub `avatar_url`；为空字符串时前端降级为首字母色块 |
| `homepageUrl` | string | ✅ | 主页地址，对应 GitHub `html_url` |
| `type` | `'tsc' \| 'participant' \| 'operation' \| 'individual'` | ✅ | 组织类型：**TSC 成员单位** / **参与单位** / **运营单位** / **独立开发者**。`individual` 是**伪组织** `unattributed` 专用的哨兵值（非业务类别），不参与任何组织计数；`tsc` / `participant` / `operation` 均为真实组织类别。⚠️ **`partnerCount` 只计 `tsc` + `participant`**（v1.43 起 `operation` 的 LFN 与 `individual` 单列首页「其他」区块）；其余组织计数口径（如组织花名册）仍按 `type !== 'individual'`。<br>⚠️ 该枚举受 `apps/api/src/repositories/validators.ts` 的 `ORGANIZATION_TYPES` **启动期 fail-fast 校验**：写入枚举外的值会导致后端拒绝加载整份组织档案。<br>⚠️ **新增枚举值必须同步以下 5 处**，缺任一处即启动失败 / 编译失败 / 接口 400：<br>① `apps/api/src/contract/entities.ts` 的 `OrganizationType`；② `apps/web/src/types/contract.ts` 的同名类型（两侧必须逐字对齐）；③ `validators.ts` 的 `ORGANIZATION_TYPES`（漏改 → **启动期 fail-fast，后端拒绝加载**）；④ `list-organizations-query.dto.ts` 的 `@IsIn`（漏改 → 按该类型筛选返回 **400**）；⑤ `apps/web/src/components/ui/Badge.tsx` 的 `TYPE_LABEL`（`Record<OrganizationType, string>` 全覆盖，漏改 → **TS 编译失败**）。<br>（v1.23 及以前另有第 ⑥ 处 `json-organization.provider.ts` 的 `TYPE_WEIGHT` 排序权重表，**v1.24 起随综合贡献分退役被删除**——组织类型不再参与排序，全站排序统一走 `displayOrder` 展示顺序，见 ADR-0016） |
| `tags` | string[] | ✅ | 自由文本标签，如 `["独立开发者"]`；可为空数组 |
| `aliases` | Record<string, string> | ❌ | 多数据源别名映射，如 `{ "github": "OpenAN-Labs", "confluence": "OpenAN Labs" }`。**阶段三归并贡献数据的关键字段** |
| `emailDomains` | string[] | ❌ | 组织邮箱域名后缀清单（小写），用于按贡献者邮箱域名自动归属，如 `["huawei.com"]`。匹配规则见 3.2 归属判定。伪组织 `unattributed` 不配置 |
| `joinedAt` | string | ❌ | 加入社区时间，用于"新增伙伴"类统计 |
| `displayOrder` | number | ❌ | **展示顺序**（v1.24 新增，ADR-0016）：运营人工指定的整数排位，**越小越靠前**。全站组织列表（`scope=all` 与 `scope=contributing`）一律按 `displayOrder` 升序；**同值或缺失者排最后，按 `name` 升序**（`localeCompare(…, 'zh-Hans-CN')`）兜底。可选字段、校验器容忍缺失（**向后兼容**，`schemaVersion` 不变）；原 `TYPE_WEIGHT` 类型权重排序已删除，组织类型不再参与排序 |
| `description` | string | ❌ | 一句话简介，用于组织卡片悬浮提示 |

### 3.2 `OrganizationContribution`（GitHub 维度贡献）

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `orgId` | string | ✅ | 关联 `Organization.orgId` |
| `orgName` | string | ✅ | 冗余展示名（档案缺失时兜底） |
| `logoUrl` | string | ✅ | 冗余 Logo |
| `homepageUrl` | string | ✅ | 冗余主页 |
| `github.pullRequests` | number | ✅ | **已合并** PR 数 |
| `github.commits` | number | ✅ | **合并 PR 内**的提交数（逐 PR 累加 `commits.totalCount`，口径见下方声明） |
| `github.issues` | number | ✅ | 提出或参与的 Issue 数 |
| `github.linesChanged` | number | ✅ | **PR 级** `additions + deletions` 汇总（口径见下方声明） |
| `github.repos` | number | ✅ | 参与仓库数（**去重**）。⚠️ 派生时是唯一**不求和**的字段：由账号级 `repoIds` 取**并集大小**得出，见下方派生投影说明 |
| `updatedAt` | string | ✅ | 该条记录更新时间 |

> **口径声明**（必须在前端 UI 上可查）：
> - `pullRequests` 仅统计**已合并**（merged）的 PR，不含 open / closed-unmerged。
> - `linesChanged` 采用 **PR 级汇总**：直接累加每个 PR 的 `additions + deletions`，**不对文件类型做任何过滤**（源码、文档、配置、二进制、生成代码一律计入）。理由：该值取自 PR 级字段，与 GitHub PR 页面显示的 `+N −M` 逐条一致、可直接对账；若做文件级过滤则须逐 PR 拉取 files 详情，配额与耗时不可接受。
> - `commits` 采用 **PR 级汇总**：逐条累加已合并 PR 的 `commits.totalCount`（PR 内提交总数），**不含未经 PR 直接推送到分支的提交**。理由：与 `pullRequests` / `linesChanged` 同源同一批已合并 PR，口径一致，且 `totalCount` 与 `additions` / `deletions` 在同一层嵌套查询获取，**不产生任何额外请求**；若统计仓库全部提交则须逐仓库翻页遍历提交历史，配额与耗时不可接受。
> - 统计范围限定为 OpenAN 组织下的仓库，且通过 `GITHUB_REPOS` 白名单可进一步收窄。
>
> **派生投影（ADR-0017 → 事件明细收敛）**：本实体**不再由读路径消费落盘值**。`GET /api/contributions` 与组织卡「代码贡献量」均为读时派生——**GitHub 侧唯一原子事实是事件明细 `github-events.json`**（见 3.12），派生分两跳：
>
> ```
> 事件明细 → 账号级投影（生效归属解析：认领边优先，仓库可筛选）→ 组织级求和
> ```
>
> 第一跳 `deriveGithubFromEvents`（`common/github-event-derivation.ts`）；第二跳仍是 ADR-0017 的 `deriveOrganizationContributions`（`common/effective-org.ts`），按**生效归属 `effectiveOrgId`** 求和，**覆盖组织档案全部组织**（含伪组织 `unattributed`），未命中记 0。于是
>
> > 组织级各项 ≡ 账号级按生效归属求和 ≡ 仓库级同范围求和
>
> 由**函数形状**保证（三段共用同一个 `deriveGithubFromEvents`），不依赖任何重算时机；`updatedAt` 取 **`github-events.json`** 的**文件**时间戳（唯一原子事实的落盘时间）。落盘的 `github-organizations.json` 与 `github-accounts.json` 的 `github` 指标双双降级为**基线快照**（采集器仍写，用于漂移审计与人工核对），读路径不再依赖，理由见 4.3 / 3.7。
>
> **`repos` 是恒等式的唯一例外**（ADR-0017 决策 15）：它的语义是「参与过的仓库**去重数**」，直接求和会把跨账号共用的仓库重复计数（实测 `huawei` 求和得 51，而采集范围内仓库总数只有 13）。故派生层取**并集大小**：组织级 `repos` = |∪ 该桶内所有账号出现过的仓库|。
>
> 事件明细上线后，这个并集的来源从账号级 `repoIds` 清单**换成事件自带的 `repository` 字段**（`deriveGithubFromEvents` 遍历时逐账号累积仓库集合，`mergeRepoIds` 取并集）——事件本身就是「谁在哪个仓库做过什么」，去重语义天然成立。账号级 `repoIds`（v2 落盘，见 3.7）随之降级为**基线快照**：采集器仍写、仍可用于离线核对与回填，但不再参与任何读路径。⚠️ 接口的 `repoIds` **入参**（仓库组合筛选，缺省 ≡ 全选，见 5.3.3 / 5.3.8）与该落盘字段**同名不同义**：入参是筛选条件，落盘字段是历史清单；5.3.17 的仓库维度表**刻意不接受** `repoIds`（选仓库只是挑行，前端客户端过滤）。
>
> 修复后与落盘基线在归属未变的桶上完全一致（2026-10-30 全量实测 `huawei` 13、`cmcc` 3、`zte` 1；`huawei` 的 13 = 采集范围内**全部**仓库），归属变了的桶按生效归属重新并集（`lfn` 6、`unattributed` **9**；落盘基线的 `unattributed` 为 12，因 6 个账号已被认领走）。
>
> **组织归属判定（采集口径，按优先级从高到低，结果写入 `github-accounts.json` 的 `orgId`）**：
> 1. **登录名别名**：`Organization.aliases.github` 与贡献者 login（小写）精确匹配；
> 2. **邮箱域名**：贡献者邮箱域名命中 `Organization.emailDomains`（精确匹配优先，其次按 `.域名` 后缀匹配子域，如 `mail.huawei.com` 命中 `huawei.com`）。邮箱信号优先取 **PR 首个提交的作者邮箱**（`commits.nodes[0].commit.author.email`，企业邮箱的主要来源），缺失时退化为账户**公开资料邮箱**（`User.email`）；同一贡献者的全部记录（含其 Issue）共用同一邮箱信号；
> 3. **未归属**：以上均未命中 → `orgId = null`。
>
> 归属判定补充说明：`@users.noreply.github.com` 等非组织域名自然不命中；邮箱**仅用于内存判定，不写入任何数据文件**；账号级 `orgId` 每轮采集按上述规则重算（`github-accounts.json` 为纯自动采集产物，v3 起不再支持人工覆盖，ADR-0023）；多个组织配置相同域名时按 `organizations.json` 档案顺序先到先得并输出 `WARN` 提示修订。
>
> ⚠️ 上述判定产出的是**采集口径**，不是对外口径。对外一律用**生效归属**（人工认领优先）：
>
> ```
> effectiveOrgId = 认领边派生的 Person.orgId ?? orgId ?? 'unattributed'
> orgSource      = 'claim' | 'collection' | 'unattributed'
> ```
>
> 认领边以 **`githubId`**（数字账号 ID）为匹配键，**不用 login、不做展示名模糊匹配**（同名会静默错归）；认领到的自然人若无 `Person.orgId`，则**回落**采集口径而非清零。改认领 / 改 `Person.orgId` 后**下一个请求即生效**，无需重跑采集器（`JsonRepository` 按文件 mtime 失效缓存）。与 Confluence 侧 `effectiveOrgId`（ADR-0010）**同构**，两平台共用一套兜底链语义。
>
> **未归属贡献（独立开发者）**：生效归属落到伪组织 `orgId = "unattributed"` 者即独立开发者：
> - `organizations.json` 登记一条 `{ "orgId": "unattributed", "name": "独立开发者", "type": "individual", "logoUrl": "", "tags": ["独立开发者"] }`；
> - 其**贡献量**为该伪组织桶的求和值（读时派生，不再读 `github-organizations.json`）；其**人数**为 `externalDeveloperCount`（读时派生，见 3.4）；
> - **机器账号只从人物口径排除**（人数、组织卡 top3、个人排行），其 commits / PRs 等**量仍计入**生效归属桶，以保持求和恒等式与 `data/.snapshots/` 历史快照可比。判定为纯函数 `isBotAccount`，取三信号并集：`githubId === 0`、`avatarUrl` 含 `avatars.githubusercontent.com/in/`（GitHub App 头像路径，人类是 `/u/`）、`contributorId` 匹配 `/bot/i`；
> - 该伪组织**不计入**伙伴单位数：首页「贡献组织」区块按 `type` 为 `tsc` / `participant` 统计，「其他」区块按 `operation` / `individual` 统计（`HomePage.tsx`），它在「其他」区块展示；`type=tsc` / `participant` / `operation` 的筛选也不会返回它。

### 3.3 `OrganizationWiki`（wiki 维度贡献，来源 Confluence）

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `orgId` | string | ✅ | 关联 `Organization.orgId` |
| `orgName` | string | ✅ | 冗余展示名 |
| `logoUrl` | string | ✅ | 冗余 Logo |
| `confluence.requirements` | number | ✅ | 需求条数：`Requirement Proposal` 页（`Release Planning` 之下）需求表格 `Contacts` 列的 @ 提及数（每个提及各 1 条） |
| `confluence.topicShares` | number | ✅ | 议题分享次数：会议纪要页 `Agenda` 段**内**的 @ 数（段落与表格行都算，同一期同一账号去重） |
| `confluence.edits` | number | ✅ | 编辑量：空间内页面的**版本作者条数**（按版本记录的作者计，**含页面创建那一次**），覆盖空间内全部页面、不做单页封顶（见 ADR-0011） |
| `updatedAt` | string | ✅ | 该条记录更新时间 |

> **派生投影**（ADR-0008 / ADR-0010）：本实体不再独立计算，其 `confluence` 计数由账号级 `ConfluenceAccount`（见 3.11）按**生效归属 `effectiveOrgId`**（人工认领优先）求和派生，**覆盖组织档案全部组织**（含伪组织 `unattributed`），未命中记 `0`；账号级是唯一原子事实。桶序按 `displayOrder`（`common/org-order.ts` 的 `sortOrganizations`，与 GitHub 侧派生投影共用同一实现）。
>
> **口径与版本**：三个维度中，`requirements` / `topicShares` 按**账号 × 维度的提及数**计数（组织级为求和派生），`edits` 按**账号的页面版本作者条数**计数；选页用**结构选择器**（标题 + 祖先链，非标签、非标题关键字，ADR-0009）。`schemaVersion` 已升至 **3**：v2 为不兼容字段改名（`bestPractices → topicShares`，ADR-0009），v3 新增 `edits`（ADR-0011）；读侧对不匹配版本 **fail-fast**。

### 3.4 `HomeSummary`（首页概览）

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `partnerCount` | `MetricValue` | ✅ | 伙伴单位数量 = 组织档案中 `type` 为 `tsc` / `participant` 者（TSC 成员单位 + 参与单位）。**不含运营单位（LFN）与独立开发者**——二者单列在首页「其他」区块，均不计入本值（v1.58 起；此前口径为 `type !== 'individual'`，含 LFN 与运营单位）。人工维护，但取值**必须等于**「贡献组织」区块的实时计数（以 `data/organizations.json` 的实际档案为准，`npm run check:organizations` 校验 logo / 顺序 / 计数一致性；v1.24 新增参与单位 China Unicom `unicom`、v1.48 新增参与单位 GSMA `gsma` 后均已同步）；**新增 / 移除 TSC 或参与单位时必须手工同步该值与 `home.json` 的 `updatedAt`**；历史 10 vs 11 冲突及裁定过程见 `README §9` v1.19，LFN 移出伙伴单位的变更见 v1.58 |
| `externalDeveloperCount` | `MetricValue` | ✅ | 独立开发者数量。**字段名沿用旧称**（改名会波及契约 / 校验 / 前端引用），对外文案已统一为「独立开发者」。**值改读时派生（ADR-0017）**：生效归属为伪组织 `unattributed` 且**非机器人**的 GitHub 账号数（`isIndependentDeveloper`），**不再来自 `home.json`**（该字段已从落盘结构删除，见 3.6），采集器也不再回填。**恒不带 `delta` / `deltaDirection`**——环比须基于历史快照（07 §2.1 H1 待办 ②），不得由「当前值 − 上次值」伪造；`StatCard` 对 `delta` 判空，趋势药丸自动隐藏 |
| `summitCount` | `MetricValue` | ✅ | 参加的峰会总数 |
| `useCaseCount` | `MetricValue` | ✅ | 已提供的应用案例数 |
| `nextSummit` | `SummitSummary \| null` | ✅ | 下一次峰会；无未来峰会时为 `null` |
| `githubUpdatedAt` | string \| null | ✅ | **GitHub 数据刷新时间**：`github-events.json` 信封 `updatedAt`（最近一次采集落盘时刻）。文件尚未生成（首次采集前）为 `null`，首页显示「待采集」（v1.49） |
| `confluenceUpdatedAt` | string \| null | ✅ | **Confluence 数据刷新时间**：`confluence-accounts.json` 信封 `updatedAt`（最近一次采集落盘时刻）。文件尚未生成时为 `null`（v1.49）。单个来源缺失不阻断首页其余内容 |
| `updatedAt` | string | ✅ | 整体数据更新时间，**取 `home.json` 的文件时间戳**。⚠️ 该时间由人工维护、**不代表采集新鲜度**，故首页不展示；两个来源的新鲜度改由 `githubUpdatedAt` / `confluenceUpdatedAt` 分别给出（v1.49 起） |

> **来源分层（ADR-0017）**：四项指标中 `partnerCount` / `summitCount` / `useCaseCount` 来自 `home.json`（人工维护），`externalDeveloperCount` 与 `nextSummit` 均为**读时派生**（前者由账号级 + 认领边派生，后者由 `summits.json` 推导）。**出参形状不变**——`HomeSummary` 仍是 `HomeFileData`（去 `nextSummitId`）+ `externalDeveloperCount` + `nextSummit` + `updatedAt`；v1.49 追加 `githubUpdatedAt` / `confluenceUpdatedAt` 两个只读时间字段。

`MetricValue` 结构：

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `value` | number | ✅ | 指标数值 |
| `unit` | string | ❌ | 单位，如 `"家"`、`"人"`、`"场"`、`"个"` |
| `delta` | number | ❌ | 环比变化量（正负均可） |
| `deltaDirection` | `'up' \| 'down' \| 'flat'` | ❌ | 变化方向，用于颜色与箭头。缺失时前端不展示角标 |

### 3.5 `SummitSummary` 与 `SummitDetail`

`SummitSummary`：

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `id` | string | ✅ | 主键 |
| `name` | string | ✅ | 峰会名称 |
| `startDate` | string | ✅ | 开始时间（ISO 8601） |
| `endDate` | string | ✅ | 结束时间（ISO 8601） |
| `location` | string | ✅ | 地点，格式 `城市 · 场馆` |
| `websiteUrl` | string | ✅ | 官网地址 |
| `isUpcoming` | boolean | ✅ | 是否未结束 |

`SummitDetail` 在 `SummitSummary` 基础上扩展：

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `description` | string | ✅ | 一句话峰会简介（时间线卡片副标题） |
| `hostOrgId` | string | ❌ | 主办组织，关联 `Organization.orgId`；有值时前端跳转组织档案 |
| `host` | string | ✅ | 主办方展示名；`hostOrgId` 缺失或无效时的兜底展示 |
| `attendeeCount` | number | ✅ | 参会人数 |
| `attendingOrganizations` | string[] | ✅ | 参会组织名称列表 |
| `agendaHighlights` | string[] | ✅ | 议程要点 |
| `outcomes` | string[] | ✅ | 峰会成果 |
| `minutesUrl` | string | ❌ | 峰会纪要链接；缺失时前端展示 `—` |
| `reportUrl` | string | ❌ | 社区报道 / 展会详情页外链；前端卡片的「查看详情」按钮指向它，缺失时不显示按钮 |

### 3.6 `HomeFileData`（`home.json` 的 `data` 结构）

`home.json`（**`schemaVersion: 2`**）只存**人工维护**的指标数值与下一次峰会**引用**，不存峰会对象本体，避免数据双份维护：

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `partnerCount` | `MetricValue` | ✅ | 见 3.4 |
| `summitCount` | `MetricValue` | ✅ | 见 3.4 |
| `useCaseCount` | `MetricValue` | ✅ | 见 3.4 |
| `nextSummitId` | string \| null | ✅ | 指向 `summits.json` 中的峰会 `id`；`Service` 据此组装 `nextSummit` |

> **`nextSummit` 的推导规则**：优先使用 `nextSummitId`；若未配置或指向的峰会已结束，则自动从 `summits.json` 中取 `endDate` 最晚且仍在未来的峰会。两者都无则返回 `null`。此规则在 `SummitService` 中实现，保证"下一次峰会"随数据更新自动纠正。

> **`externalDeveloperCount` 已于 v2 移除（ADR-0017，破坏性变更）**：独立开发者人数可由账号级事实派生，落盘一份即成第二份真相（正是「首页 13 vs 实际 7」这个 bug 的成因）。移除后：
> - `home.json` 只剩**无法派生**的人工指标，采集器**不再写这个文件**（`github-collector.service.ts` 自此不依赖 `HOME_REPOSITORY`）；
> - 期望版本升到 **2** 并在 `repositories.module.ts` 声明：遗留的 v1 文件在启动自检即记「数据结构版本不兼容（期望 v2）」，`GET /api/home/summary` 返回 `50001`，**不静默读旧数字**（自检本身不阻断启动，见 §1.1）；
> - 校验器对多余字段一律放行，故历史文件残留该字段不会 fail-fast，但残留值**不再被任何读路径使用**；
> - 出参 `HomeSummary.externalDeveloperCount` 保留（形状不变），值由 `HomeService` 注入 `CONTRIBUTOR_CONTRIBUTION_PORT` 派生，见 3.4 / 5.3.1。

### 3.7 `Contributor`（个人贡献者）

以 **GitHub 账号**为维度的个人贡献者档案。部分贡献者隶属某个组织，部分为独立贡献者。

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `contributorId` | string | ✅ | 主键，kebab-case，与 GitHub login 小写对齐 |
| `githubId` | number | ✅ | GitHub 数字账号 ID（稳定不变），采集归并与去重的键 |
| `name` | string | ✅ | 展示名称；取 GitHub profile name，为空时前端回退展示 `contributorId` |
| `orgId` | string | ❌ | **采集口径**归属（`aliases.github` → `emailDomains` → `null`），每轮采集重算。关联 `Organization.orgId`；**为空只表示采集未能归属，不等于「独立开发者」**——是否独立以**生效归属**为准（ADR-0017，见下方定位说明）。人工认领的归属**优先于**本字段 |
| `avatarUrl` | string | ❌ | GitHub 头像；为空时前端降级为首字母色块 |
| `github` | object | ❌ | ⚠️ **基线快照，读路径不消费**（事件明细上线后降级）。GitHub 协作指标（`pullRequests`/`commits`/`issues`/`linesChanged`/`repos`，结构见 3.2）**+ `repoIds`**（v2 新增，见下）；仍**由采集器按轮回填**（full 模式重算，增量在既有指标上叠加），供离线核对与回填脚本使用；无采集记录时可能缺失该字段 |
| `github.repoIds` | string[] | ✅（当 `github` 存在时） | ⚠️ 同上，**读路径不消费**（组织级 `repos` 的去重并集现由事件自带的 `repository` 字段得出，见 3.2）。参与过的仓库全名（`owner/repo`）**去重升序**清单（ADR-0017 决策 15），`github.repos` 恒等于其长度。历史用途：组织级由账号级求和派生时，只存计数会让跨账号共用的仓库被重复计数（实测 `huawei` 曾算出 51，而采集范围内仓库总数只有 13），故落清单以便派生层取**并集大小**。个人维度的增量基线也自此持仓库集合，不再依赖采集器元信息 `.sync-state.json` 的 `personRepos` |

> **定位说明（事件明细上线后已变更；ADR-0023 起收敛为纯自动采集产物）**：本实体是 **GitHub 账号维度**的纯自动采集产物（唯一写入方为 GitHub 采集器，档案字段本轮采集结果覆盖旧值；原人工字段 `joinedAt`、`description` 已于 v3 删除），`github` 指标由采集器写入基线快照。**它不再是 GitHub 侧的原子事实**——原子事实已下沉为事件级明细 `github-events.json`（见 3.12），本实体降级为**账号档案**：读路径只取它的展示与归属字段（`name` / `avatarUrl` / `githubId` / 采集口径 `orgId`），`github` 指标由事件**读时派生**。档案缺失的账号由事件 `author` 快照兜底合成（`name` 回落 login，`avatarUrl` 回落空串），故新增贡献者不必等运营补档案。
>
> 只读接口为 `GET /api/contributor-contributions`（见 5.3.8），出参是 `ContributorContributionView` = 账号档案字段 + **事件派生**的 `github`（且恒有值）**追加**读时派生的 `effectiveOrgId` / `orgSource` / `personId`；这三个派生字段与 bot 标记**一律不落盘**（`isBotAccount` 是读时纯函数）。落盘结构版本：ADR-0017 决策 15 升到 **v2**（`github` 下新增必填 `repoIds`，存量由 `npm run backfill:github-repo-ids` 一次性回填）；ADR-0023 升到 **v3**（删除人工字段 `joinedAt` / `description`，存量由 `npm run migrate:github-accounts-v3` 只抬信封，现网实测两字段均为 0 次出现）；事件明细上线本身不再提升版本。派生规则见 3.2 的生效归属公式。
>
> **独立开发者人数不再写回 `home.json`**（该字段已删，见 3.6），改为 `HomeService` 注入同一端口按 `isIndependentDeveloper` 计数——口径只有一处定义，且改认领边后下一个请求即变。

### 3.8 `MeetingAttendanceMatrix`（例会参会矩阵）

> **独立实体**：与峰会、组织、贡献者**无任何关联**（ADR-0005）。定位是「把人 × 日期的二维台账**照搬**进 JSON」，**刻意不做规范化**。

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `columns` | string[] | ✅ | 列头，即人名**原文**（照搬 Excel 表头，保留原序与原文，含空格）。**非主键**，重名 / 改名 / 空格差异会产生重复列 |
| `rows` | `MeetingAttendanceRow[]` | ✅ | 每次例会一行，**存储保持 Excel 原序**（展示行序由前端决定，例会页为最新在上，见 ADR-0005 后续修订） |
| `updatedAt` | string | ❌ | 台账最后同步时间，由采集器写入 |

`MeetingAttendanceRow`：

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `date` | string | ✅ | 例会日期，`YYYY-MM-DD` |
| `attendance` | boolean[] | ✅ | 出席标记，**与 `columns` 等长、同序**；`true` = 出席，`false` = 缺席 |
| `participantCount` | number \| null | ❌ | 该场**全场实到人数**（含非成员列席者），由运营在台账「出勤人数」列维护（ADR-0022）；缺省 / 未填视为 `null`。**与 `attendance` 中 `true` 的计数不是同一口径**，系统不校验二者关系 |

> **口径声明**（必须在前端可查，见 02 §6.3）：
> - **空白 = 缺席**：台账中未标记的格子一律解析为 `false` 并计入出席率分母。因此**成员加入前的历史空白同样计入缺席**，会系统性拉低后加入者的出席率——这是 ADR-0005 明知并接受的负债。
> - **不含会议元信息**：无时长、主持人、议程、地点等字段（ADR-0005 明确放弃）。
> - **不含派生聚合字段**：个人出席率（`present / rows.length`）与每场出席人数（`attendance` 中 `true` 的计数）均由**前端**派生，接口不返回；平均 / 最大出勤人数同理由前端对 `participantCount` 点集派生（ADR-0022）。`participantCount` 本身是台账**原子数据**（逐场维护的实到人数），不是聚合值，故由接口透传。

### 3.9 `Person`（自然人）

> **身份根**：跨来源被认定为同一个人的最小单位，是 `IdentityClaim` 的唯一锚点。由身份匹配控制台（`/admin/identity`）维护，不从任何采集链路写入。**点与边分离**：自然人（点）与认领边（见 3.10）分文件存放。

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `personId` | string | ✅ | 主键，可读 slug，**一经创建不可变更**；重名时末尾追加 `-2`、`-3` |
| `displayName` | string | ✅ | 展示名，可改；改名不影响任何认领关系 |
| `orgId` | string \| null | ✅ | 归属组织，关联 `Organization.orgId`；`null` = 未归属。**归属的唯一真相**：组织花名册由本字段派生（见 5.3.13），组织档案上**不存成员清单** |
| `avatarUrl` | string | ❌ | 展示用头像，通常回填其首个 GitHub 账号头像；缺失时前端降级为首字母色块 |
| `createdAt` | string | ✅ | 创建时间（ISO 8601 UTC） |
| `updatedAt` | string | ✅ | 最后变更时间（ISO 8601 UTC） |

**口径声明**：

- 归属组织**不收录**伪组织 `unattributed`（`type = 'individual'`）；未归属一律以 `orgId = null` 表达，前端在组织视图归入「独立开发者」分组。
- 自然人**不复用** `Contributor`：`Contributor` 是 GitHub 账号维度档案（见 3.7），一个自然人可以认领多个来源账号，二者非一一对应。
- 自然人**不含**邮箱等敏感身份字段；邮箱仅用于内存判定，不写入任何数据文件（见 07 文档 §3.2）。

### 3.10 `IdentityClaim`（身份认领边）

> **边**：一条记录 = 一次「把某来源账号判定为某自然人」的人工认领。与 `Person` 分文件存放，使认领 / 解除可独立发生，避免每次绑定重写整个自然人档案。

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `claimId` | string | ✅ | 主键，服务端生成（`clm_` + 顺序号） |
| `personId` | string | ✅ | 外键 → `Person.personId`；目标必须是已存在的自然人（不存在则 `40403`） |
| `source` | `'github' \| 'confluence' \| 'meeting'` | ✅ | 来源类型：GitHub 账户 / Confluence 账户 / 例会（Zoom）参会人名。**未来新增来源只需扩展该枚举**，不改 `Person`。⚠️ 例会已移出认领范围（2026-12-18）：**不再新建** `meeting` 边（见 5.3.14 ④），枚举与落盘校验保留只为兼容历史数据（存量 8 条 `meeting` 边已于 2026-12-19 在部署机清空） |
| `accountKey` | string | ✅ | **来源内稳定标识**：GitHub 取 `githubId`（数字账号 ID 的字符串形式）；Confluence 取 `accountId`；例会取 `columns` 中的**人名原文** |
| `displayName` | string | ❌ | 认领时的来源展示名**快照**，仅作渲染兜底（来源文件缺失时仍可展示） |
| `createdAt` | string | ✅ | 认领时间（ISO 8601 UTC） |
| `createdBy` | string | ❌ | 操作者标识（本期写入固定值，预留多操作者） |

**口径声明**：

- **不做唯一性校验**：同一 `source` + `accountKey` 可存在多条边。前端对「同一账号被多人引用」显示冲突提示，服务端仅记 `WARN` 不阻断。
- **解除匹配 = 物理删除该边**（不是置状态位）。**未认领池**定义为「没有被任何边引用的来源账号」，见 5.3.11。
- 自然人**一经创建即长存**：仅支持改名与调整归属，不提供归档。删除自然人 = **物理删除**（不可逆，仅限误建 / 候选池重复提取，见 5.3.14）。
- 认领**不改变**任何历史贡献数据：贡献指标挂在来源账号（`Contributor.githubId`、例会矩阵列名）上，删边只回池，不影响归因口径。

**审计**：认领 / 解除 / 删除 / 归属变更均向 `data/.identity-audit.jsonl` 追加一条记录（append-only，非契约），字段见 5.3.15。

---

### 3.11 `ConfluenceAccount`（Confluence 账号级事实）

> **平台账号级原子事实**（ADR-0008）：主体是 Confluence 账号（`accountId`），**不是自然人**。未认领前只到账号级；`personId` 是由认领边派生的值，**不是键**。落盘于 `data/confluence-accounts.json`，写入方为 Confluence 采集器（`npm run collect:wiki`），与组织级 `confluence-organizations.json` **同轮整体替换**。

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `accountId` | string | ✅ | 稳定键：Confluence `accountId`；取不到时退化为 `displayName:<展示名>` |
| `displayName` | string | ✅ | 展示名（兜底顺序：**渲染视图 `body.view`** → 正文 `ri:username` → 页面创建者展示名 → `GET /rest/api/user` → accountId）。**不参与计数与归属**（只参与 `aliases.confluence` 的可读名匹配），故各档失败只降级、不报错。**实测（2026-09-28）**：正文 mention 只有 `ri:account-id` / `ri:local-id`（`ri:username` 永不命中）、`/rest/api/user` 返回 403，但渲染视图已带出展示名（`<a … data-account-id="…">FeiGuo</a>`），故首采 15 个账号全部为真名（引入编辑量后账号集扩至 **21 个**，仍全部为真名、0 个降级，见 07 A3） |
| `orgId` | string \| null | ✅ | **采集口径**的所属组织（`aliases.confluence` → 空间兜底）；`null` = 采集器未归属。**不是接口对外值**，对外用读时派生的 `effectiveOrgId`（见 5.3.16、ADR-0010） |
| `orgSource` | `'alias' \| 'space' \| 'unattributed'` | ✅ | 采集口径 `orgId` 的来源。认领命中的 `'claim'` **不落盘**，由读时派生层覆写（故本字段只有三个取值） |
| `personId` | string \| null | ✅ | 认领到的自然人；`null` = 尚未认领 |
| `confluence.requirements` | number | ✅ | 该账号在需求页表格 `Contacts` 列被 @ 的次数（每个提及各 1 条，含同页多次） |
| `confluence.topicShares` | number | ✅ | 该账号在会议纪要 `Agenda` 段**内**被 @ 的**期数**（段落与表格行都算，同一期去重） |
| `confluence.edits` | number | ✅ | 该账号作为**页面版本作者**的版本条数（**含创建那次**，版本号从 1 起不做扣减），覆盖空间内全部页面、不做单页封顶（ADR-0011） |
| `updatedAt` | string | ✅ | 该条记录更新时间 |

**口径声明**：

- 文件内每条记录**至少满足一项**：在需求页被 @ 过、在会议纪要 `Agenda` 段被 @ 过、或作为页面版本作者编辑过（采集器按这三类事实聚合）。故不存在"零贡献账号"，但**存在三个指标并非全非零的账号**——例如只编辑、从未被 @ 的账号为 `edits > 0` 而 `requirements = topicShares = 0`；只有档案、三类事实都没有的账号不会出现。
- `requirements` / `topicShares` 统计的是**账号被 @ 的次数 / 期数**，不是页面数；`edits` 统计的是**版本作者条数**，同样不是页面数（一页被同一人编辑多次即计多条）。选页口径见 ADR-0009，与组织级完全同源（见 07 §3.2.1）。
- `orgId` 是**采集器自动归属**的结果（`aliases.confluence` → 空间兜底 → 伪组织 `unattributed`），**只作落盘兜底与审计**；对外**生效归属**为读时派生的 `effectiveOrgId = 认领边派生的 Person.orgId ?? orgId ?? 'unattributed'`（人工认领优先，见 ADR-0010）。本实体已**不含**认领边裁决，`personId` 仅为落盘快照，接口以读时派生为准。
- **不变式**：`OrganizationWiki.confluence`（3.3）的 `requirements` / `topicShares` / `edits` 分别恒等于本实体对应字段按 **`effectiveOrgId`** 求和（含伪组织 `unattributed`）——`GET /api/wiki` 读时派生，不读 `confluence-organizations.json`，从构造上消除双写与时机漂移。

### 3.12 `GithubContributionEvent`（GitHub 事件级明细，**唯一原子事实**）

> ⚠️ 本实体**取代**「账号级汇总是 GitHub 侧原子事实」的旧定位：一条事件 = 一个**已合并** PR 或一条 Issue，落盘在 `data/github-events.json`（`schemaVersion` = **2**，ADR-0018 决策 4 由 1 抬升——唯一变化是 `timestamp` 由可空升为必填；存量数据用 `npm run migrate:github-events-v2` 抬信封版本，记录逐条不动）。组织级（3.2）、账号级（3.7 出参 / 5.3.8）、仓库级（5.3.17）三段数字**全部由它读时派生**，恒等式「组织级 ≡ 账号级按生效归属求和 ≡ 仓库级同范围求和」由函数形状保证（`common/github-event-derivation.ts` 的 `deriveGithubFromEvents` 单点定义，三处共用）。⚠️ 本文件**恒存全量**：区间口径是**读时切片**（`filterEventsByRange`，ADR-0018 决策 1），事件本身不带任何区间属性。

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `kind` | `'pullRequest' \| 'issue'` | ✅ | 事件类型。`pullRequest` 只收**已合并**的 PR（open / closed-unmerged 不落盘），`linesChanged` / `commitCount` 仅此类有意义 |
| `repository` | string | ✅ | 仓库全名 `owner/repo`。**仓库维度筛选与 `repos` 去重的唯一来源**（组织级 / 账号级 `repos` = 桶内事件的 `repository` 并集大小） |
| `number` | number | ✅ | PR / Issue 编号，幂等键的一部分 |
| `author` | object \| null | ✅ | 作者**展示与归属快照**（字段见下）。已注销账号（GitHub 返回空 author）为 **`null`**：其量进不了人物口径，只进仓库级 |
| `author.login` | string | ✅ | **小写** login；账号级分组键，与 `github-accounts.json` 的 `contributorId` 同源 |
| `author.githubId` | number \| null | ✅ | GitHub 数字账号 ID，**认领边匹配键**。⚠️ Bot（GitHub App）没有该值 → `null`（不是缺键，见下方 ⚠️） |
| `author.name` | string \| null | ✅ | 展示名。⚠️ Bot / 未设置 profile name 者为 `null`，出参回落 `login` |
| `author.avatarUrl` | string | ✅ | 头像 URL，缺失为 `''`。是 `isBotAccount` 三信号之一（GitHub App 头像走 `avatars.githubusercontent.com/in/` 路径，人类是 `/u/`） |
| `linesChanged` | number | ✅ | **PR 级** `additions + deletions`（口径同 3.2，不做文件类型过滤）；`issue` 为 `0` |
| `timestamp` | string | ✅ | **事件时间戳**：PR 取 `mergedAt`，Issue 取 `createdAt`（ISO 8601 **时刻**，须匹配 `ISO_INSTANT_PATTERN` 且可被 `Date.parse` 解析）。⚠️ 自 ADR-0018 起为**必填且不可空**——它是区间口径的唯一切片依据（`from <= timestamp < to`，见 5.3.3）。缺时间的记录在**采集期整条拒绝**：不落盘、不进聚合，记 `WARN` 并把累计数写进 `.sync-state.json` 的 `untimedEvents`（见下方 ⚠️） |
| `commitCount` | number | ✅ | PR 内提交数（`commits.totalCount`，口径同 3.2）；`issue` 为 `0` |

> **幂等键** = `kind + repository + number`（每仓每号一条）。**full 模式整体替换**；**增量模式按键跳过已存在的事件**，故 ⚠️ **增量修不了已落盘的坏记录**——一旦某个事件的结构写坏了，只能重跑 `collect:github:full` 覆盖，或离线修文件。
>
> **⚠️ 缺 `timestamp` 的记录在采集期整条拒绝**（ADR-0018 决策 4）。`GithubCollectorService.splitByTimestamp()` 把本轮记录分成 timed / untimed，`persistEvents()` 与聚合**都只吃 timed**。理由：一个 `timestamp` 缺失的事件在**区间口径**下只能被丢弃（`isWithinRange` 对不可解析时间返回 `false`），却在**全量口径**下会被计入——同一份文件两种读法给出两个总量，恒等式当场破产，且破在**默认视图**上最难发现。真通道结构上产不出这种记录（PR 只查 `states: MERGED` ⇒ `mergedAt` 必存在，Issue 必有 `createdAt`），故拒绝是**回归护栏**而非日常路径；护栏必须**响**：一条 `WARN` 给出本轮拒绝数 + `.sync-state.json` 的 `untimedEvents` **累计数** + 前 3 条样例（`kind repository#number`），`logSummary` 输出「本轮接受 N / M 条」，CLI 同样打印。守卫见 05 文档 §5.4 场景 8。
>
> **⚠️ 敏感字段一律剥离**：采集管道内部的 `GithubContributionRecord` 带 `author.email` / `commitEmail` / `author.url`，**仅用于采集时**的组织归属判定（邮箱域名命中 `Organization.emailDomains`，见 3.2 归属判定），**不落盘**。落盘事件里不得出现任何邮箱；`validators.ts` 对多余字段放行，故这条约束靠采集器 `toEvent()` 的字段裁剪保证（离线自检有专项断言）。
>
> **⚠️ 键必须齐全：缺失字段落 `null`，绝不允许「省略键」**（曾致线上故障）。GitHub GraphQL 的 `AUTHOR_FIELDS` 把 `databaseId` / `name` / `email` 放在 `... on User` 内联片段里，而 **Bot（`dependabot` 等 GitHub App）不匹配该片段**，响应中这三个键**根本不存在**（运行时 `undefined`，不是 `null`）。原样透传时 `JSON.stringify` 会**丢键**，落盘文件随即被 `isGithubContributionEvent` 判为非法——而校验是**整文件级**的 fail-fast，一个坏事件就让**所有** GitHub 派生接口（首页汇总 / 组织列表 / 个人排行 / 仓库维度）连带返回 `50001`。修复落在两处：**采集源边界** `GithubGraphqlSource.toAuthor()`（`githubId/name/email → null`、`avatarUrl/url → ''`、login 缺失 → `author: null`；search 与逐仓库 PR / Issue **三条**构造路径全部走它），以及**落盘层** `GithubCollectorService.toEvent()`（逐字段 `?? null` 兜底，保证形状不依赖上游）。守卫见 05 文档 §5.4 场景 7（离线自检直接 import 编译产物的校验器逐条校验，并带「缺键必须被判非法」的负向对照）。
>
> **写读必须同源**：`JsonRepository` fail-fast（`50001`，不静默降级、不静默为 0），所以改本实体字段时，`contract/entities.ts`（类型）+ `repositories/validators.ts`（校验器）+ 采集器 `toEvent()`（写侧）+ `scripts/collector-check.mjs`（断言）+ 本文档须**同批**改动。
>
> ⚠️ 本文件**刻意不在** `apps/api/scripts/fixtures/seed-data/` 中：离线自检由自造 fixture 驱动，真实磁盘上它在首次 `collect:github:full` 之前**不存在**（启动自检只 WARN 不阻断，见 §1.1）。

### 3.13 `GithubReleaseEvent`（GitHub Release 原子事实）

> 版本发布页（`/releases`，ADR-0019）的落盘实体：一条记录 = 一个 **非 draft** 的 GitHub Release，`data/github-releases.json`（`schemaVersion` = **1**）。draft 不采集；缺 `tag` / `publishedAt` 的异常节点在**采集期跳过** + `WARN`（回归护栏，非日常路径）。全量枚举、整体替换：Release 量级小，无增量语义。

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `repository` | string | ✅ | 仓库全名 `owner/repo` |
| `tag` | string | ✅ | tag 名，**原样落盘**（如 `v2.1.0`）——版本展示的权威字段 |
| `name` | string | ✅ | 发布名称（GitHub release name）；为空落 `''`，展示以 `tag` 为准 |
| `publishedAt` | string | ✅ | 发布时间（ISO 8601 **时刻**，须匹配 `ISO_INSTANT_PATTERN` 且可解析）——**「最新版本 / 近 90 天」口径的唯一切片依据** |
| `url` | string | ✅ | Release 页面地址 |

> **写读必须同源**：`contract/entities.ts`（类型）+ `repositories/validators.ts`（`isGithubReleasesFileData`）+ 采集器两个源（`GithubGraphqlSource.fetchReleases` / `GithubFixtureSource.fetchReleases`）+ 本文档须**同批**改动。文件缺失 ≡ GitHub 侧接口返回 `50001`（首次采集前为预期状态，启动自检只 WARN，同 `github-events.json`）。

### 3.14 `GithubReleasesFileData`（`github-releases.json` 的 data）

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `repositories` | `string[]` | ✅ | 采集范围内**全部仓库**（白名单 / 组织枚举的解析结果，采集时固化）。⚠️ 它是「无 Release 仓库 / 总数」口径的**唯一分母**——不能由 `releases` 反推（有 Release 才有记录） |
| `releases` | `GithubReleaseEvent[]` | ✅ | Release 原子事实（draft 不采集） |

### 3.15 `RepoReleasesData`（`GET /api/repo-releases` 出参，读时派生）

> 全部由 `github-releases.json` 读时派生（`JsonRepoReleaseProvider`），**不落盘**。

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `repos` | `RepoReleaseSummary[]` | 仅含**有 Release** 的组件（`releaseCount > 0`），按 `latest.publishedAt` 倒序；`RepoReleaseSummary = { repoId, releaseCount, latest, releases }`（ADR-0024）——`latest` 取该仓库 `publishedAt` 最新一条；`releases` 为该组件**全部版本历史**（`RepoReleaseRef = { tag, name, publishedAt, url }`），恒按 `publishedAt` 倒序（最新在前），且 `latest ≡ releases[0]`、`releaseCount ≡ releases.length` 由派生函数形状保证 |
| `totalInScope` | number | 采集范围内仓库总数 = `repositories.length` |
| `reposWithoutReleases` | `string[]` | 无 Release 的仓库（repoId 升序）——页面「仅列出有 Release 的组件」的声明行数据 |
| `recent90dCount` | number | 近 90 天发布次数：「自今起 N 天」同口径（窗口左边界 = 今天零点 UTC − 89 天，宽松含边界当天） |
| `latestRelease` | object \| null | 最近一次发布 `{ repoId, tag, publishedAt }`；全社区无 Release 时为 `null` |
| `avgDaysBetweenReleases` | number \| null | 平均发布周期（天，保留 1 位小数）：**各组件内部**相邻发布间隔的均值（`span / (count-1)`），再按**组件等权**平均；无任一组件 ≥2 次发布时为 `null` |
| `updatedAt` | string | 数据文件信封的 `updatedAt`（供前端「数据更新于」） |

### 3.16 `ConfluenceRequirementEvent`（Confluence 需求级原子事实，ADR-0021）

> 由 `collect:wiki` 从 **Requirement Proposal** 页正文表格两阶段提取（见 ADR-0021 与 collector 实现）：表格「Contacts」列的 `@accountId` 提及 × 所在需求行，一行一条。

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `accountId` | string | 提及的 Confluence 账号（`@` 提及；纯文本联系人不产事实，只进 `unresolvedContacts`） |
| `requirementTitle` | string | 需求行标题（行首单元格去空白） |
| `pageId` | string | 所在页 id（URL 派生与幂等键的组成部分） |
| `pageTitle` | string | 所在页标题（冗余落盘，明细展示用） |
| `release` | string \| null | ancestor chain 中位于 **“Release Planning” 之下的一级**；解析不到为 `null`（事实照常落盘，明细给「—」供人工核对，不做 guess） |
| `rowIndex` | number | 需求行在页内表格中的行号（排序键 + 幂等键组成部分） |

**幂等键**：`pageId+rowIndex+accountId`——同一页同一行同一账号重复提及只记一条；**页面整体替换语义**：重采时以 `factKeys` 去重后整体落盘。写入前校验恒等式：`requirementFacts` 条数 ≡ 采集期解析出的有效提及数（不等即拒绝写盘）。

### 3.17 `CodeLinesFileData`（`code-lines.json` 的 data，代码行数静态快照）

> 由 `collect:code-lines` 落盘（docs/13-code-lines-metric.md）；**快照按固定 commit 冻结**，不随 GitHub 采集器每 6 小时更新。`schemaVersion` **2**（v1 无 `authors`，结构不兼容）。

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `snapshotAt` | string (ISO 8601) | 快照时间；同一文件内所有仓库共用 |
| `repos` | `CodeLinesRepo[]` | 每仓库 `{ repoId, commit, nonTestLines, testLines, totalLines, files, authors }` |
| `repos[].nonTestLines` | number | 非测试物理行（含空行/注释；锁文件与 >100KB 的 JSON 生成数据不计，阈值由 `--json-max-kb` 控制；测试目录中的非代码文件不计） |
| `repos[].testLines` | number | 测试物理行（`test/`、`tests/` 下的代码语言文件） |
| `repos[].totalLines` | number | 恒等于 `nonTestLines + testLines`（落盘校验器断言） |
| `repos[].files` | number | 参与统计的文件数 |
| `repos[].commit` | string | 快照提交 SHA |
| `repos[].authors[]` | `CodeLinesAuthor[]` | **`git blame -w -C -C` 归属**（当前行归最后修改者）：`{ authorKey, login, githubId, emailDomain, lines }`——**不落完整邮箱**（ADR-0017 D3）；恒有 `Σ lines === totalLines`（落盘校验器断言，不一致即拒收） |

**出参派生**：`GET /api/code-lines` 在落盘数据之上追加 `totals`、每仓库 `share` 与组织维度 `byOrg`（见 §5.3.24）；落盘不存占比 / 合计 / 组织归属，避免双写漂移。

---

## 4. 数据文件样例

以下样例即为**本阶段的硬编码数据源**，实现时直接以此结构创建文件。所有样例数据均为示意值，可在维护时替换。

### 4.1 `data/home.json`

> `schemaVersion` 为 **2**（ADR-0017）：`externalDeveloperCount` 已从落盘结构中**删除**，独立开发者人数改读时派生（见 3.6）。本文件自此只承载人工指标，采集器不再写它。

```json
{
  "schemaVersion": 2,
  "updatedAt": "2026-09-18T09:00:00Z",
  "data": {
    "partnerCount": { "value": 28, "unit": "家", "delta": 3, "deltaDirection": "up" },
    "summitCount": { "value": 17, "unit": "场", "delta": 1, "deltaDirection": "up" },
    "useCaseCount": { "value": 63, "unit": "个", "delta": 5, "deltaDirection": "up" },
    "nextSummitId": "openan-summit-2026"
  }
}
```

### 4.2 `data/organizations.json`

```json
{
  "schemaVersion": 1,
  "updatedAt": "2026-09-18T09:00:00Z",
  "data": [
    {
      "orgId": "openan-labs",
      "name": "OpenAN Labs",
      "logoUrl": "https://avatars.githubusercontent.com/u/0000001?v=4",
      "homepageUrl": "https://github.com/openan-labs",
      "type": "tsc",
      "tags": ["核心维护"],
      "aliases": { "github": "openan-labs", "confluence": "OpenAN Labs" },
      "emailDomains": ["openan.dev"],
      "joinedAt": "2023-03-01T00:00:00Z",
      "displayOrder": 10,
      "description": "OpenAN 社区发起方与核心仓库维护者。"
    },
    {
      "orgId": "nova-silicon",
      "name": "NovaSilicon",
      "logoUrl": "https://avatars.githubusercontent.com/u/0000002?v=4",
      "homepageUrl": "https://github.com/nova-silicon",
      "type": "tsc",
      "tags": ["芯片", "驱动"],
      "aliases": { "github": "nova-silicon", "confluence": "NovaSilicon 技术团队" },
      "emailDomains": ["novasilicon.com"],
      "joinedAt": "2023-06-15T00:00:00Z",
      "displayOrder": 20,
      "description": "提供 NPU 驱动与算子库适配，主导异构算力接入方案。"
    },
    {
      "orgId": "harbor-cloud",
      "name": "HarborCloud",
      "logoUrl": "https://avatars.githubusercontent.com/u/0000003?v=4",
      "homepageUrl": "https://github.com/harbor-cloud",
      "type": "participant",
      "tags": ["云原生", "调度"],
      "aliases": { "github": "harbor-cloud", "confluence": "HarborCloud 云原生组" },
      "emailDomains": ["harborcloud.io"],
      "joinedAt": "2024-01-20T00:00:00Z",
      "displayOrder": 30,
      "description": "参与编排引擎与资源调度模块共建，贡献多集群部署实践。"
    },
    {
      "orgId": "lumen-dev",
      "name": "Lumen Dev",
      "logoUrl": "https://avatars.githubusercontent.com/u/0000004?v=4",
      "homepageUrl": "https://github.com/lumen-dev",
      "type": "participant",
      "tags": ["文档"],
      "aliases": { "github": "lumen-dev", "confluence": "Lumen" },
      "emailDomains": ["lumen.dev"],
      "displayOrder": 40,
      "description": "参与单位，长期贡献中文文档与快速上手指南。"
    },
    {
      "orgId": "unattributed",
      "name": "独立开发者",
      "logoUrl": "",
      "homepageUrl": "",
      "type": "individual",
      "tags": ["独立开发者"],
      "displayOrder": 50,
      "description": "未归属到任何组织的独立贡献者聚合（伪组织）。"
    }
  ]
}
```

### 4.3 `data/github-organizations.json`

> **已降级为基线快照（ADR-0017）**：本文件仍由 GitHub 采集器按轮整体重写，但**读路径不再依赖**——`GET /api/contributions` 与组织卡「代码贡献量」改为按**生效归属**读时派生（见 3.2 / 5.3.3），与 `confluence-organizations.json` 的状态对齐（ADR-0010 遗留债 2 的处置方式）。
>
> 落盘值与派生值**会有差异**，且差异不代表数据损坏：① 落盘按**采集口径**分桶、派生按**生效归属**分桶（人工认领可改写归属）；② 落盘为**部分覆盖**（只有采集到贡献的组织才有条目），派生为**全覆盖**（组织档案内每个 `orgId` 恒有一行，未命中记 0）。实测本仓库存量数据（2026-10-30 全量，798 条事件）：落盘只有 **4** 个桶、派生 **13** 个；`commits` **合计两边都是 1813**（归属只改分桶、不改总量），但按桶看 `huawei` 1504 → **1578**（+74）、`unattributed` 157 → **58**（−99）、`lfn` 无条目 → **25**（+25，新桶）、`cmcc` 148 与 `zte` 4 不变。+74 / +25 可拆成两类：**认领边搬家 70**（`unattributed → huawei` 45 = `wangyanlin1996` 40 + `eiedty` 5；`unattributed → lfn` 25 = `wrathwolf`）与**快照自身归属解析与账号档案不一致 29**（`huang2001junjie-rgb`：快照记 `unattributed`、档案 `orgId` 为 `huawei`）。前者是设计使然（生效归属**就该**盖过采集口径），后者才是需要告警的真漂移——这也是漂移告警必须能区分两类的原因（否则长期噪音化）。**切勿把本文件当权威**；比对用途与漂移告警待办见 ADR-0017 遗留债 2。
>
> ⚠️ **`repos` 是唯一不能求和的字段**：它的语义是「参与过的仓库**去重数**」，账号级只存计数时派生层无法还原并集，求和会把跨账号共用的仓库重复计数——`huawei` 曾算出 **51**，而采集范围内仓库总数只有 13（前端「N 个仓库」一列随之失真）。已于 ADR-0017 决策 15 修复：`github-accounts.json` 升 **v2**、`github` 下新增必填 `repoIds`（仓库全名清单，存量数据由 `npm run backfill:github-repo-ids` 从采集器元信息 `personRepos` 一次性回填，无需重跑采集器），派生层改取**并集大小**。修复后实测与落盘基线在归属未变的桶上完全一致：`huawei` **13**、`cmcc` **3**、`zte` **1**；归属变了的桶按生效归属重新并集：`lfn` **6**（落盘无该桶）、`unattributed` **9**（落盘 **12**，因 6 个账号被认领走）。

```json
{
  "schemaVersion": 1,
  "updatedAt": "2026-09-18T09:00:00Z",
  "data": [
    {
      "orgId": "openan-labs",
      "orgName": "OpenAN Labs",
      "logoUrl": "https://avatars.githubusercontent.com/u/0000001?v=4",
      "homepageUrl": "https://github.com/openan-labs",
      "github": { "pullRequests": 486, "commits": 1420, "issues": 212, "linesChanged": 318420, "repos": 24 },
      "updatedAt": "2026-09-18T09:00:00Z"
    },
    {
      "orgId": "nova-silicon",
      "orgName": "NovaSilicon",
      "logoUrl": "https://avatars.githubusercontent.com/u/0000002?v=4",
      "homepageUrl": "https://github.com/nova-silicon",
      "github": { "pullRequests": 173, "commits": 512, "issues": 68, "linesChanged": 142880, "repos": 9 },
      "updatedAt": "2026-09-18T09:00:00Z"
    },
    {
      "orgId": "harbor-cloud",
      "orgName": "HarborCloud",
      "logoUrl": "https://avatars.githubusercontent.com/u/0000003?v=4",
      "homepageUrl": "https://github.com/harbor-cloud",
      "github": { "pullRequests": 121, "commits": 348, "issues": 54, "linesChanged": 96540, "repos": 7 },
      "updatedAt": "2026-09-18T09:00:00Z"
    },
    {
      "orgId": "lumen-dev",
      "orgName": "Lumen Dev",
      "logoUrl": "https://avatars.githubusercontent.com/u/0000004?v=4",
      "homepageUrl": "https://github.com/lumen-dev",
      "github": { "pullRequests": 37, "commits": 96, "issues": 19, "linesChanged": 21460, "repos": 3 },
      "updatedAt": "2026-09-18T09:00:00Z"
    },
    {
      "orgId": "unattributed",
      "orgName": "独立开发者",
      "logoUrl": "",
      "homepageUrl": "",
      "github": { "pullRequests": 15, "commits": 28, "issues": 9, "linesChanged": 6800, "repos": 3 },
      "updatedAt": "2026-09-18T09:00:00Z"
    }
  ]
}
```

### 4.4 `data/confluence-organizations.json`

```json
{
  "schemaVersion": 3,
  "updatedAt": "2026-09-18T09:00:00Z",
  "data": [
    {
      "orgId": "openan-labs",
      "orgName": "OpenAN Labs",
      "logoUrl": "https://avatars.githubusercontent.com/u/0000001?v=4",
      "confluence": { "requirements": 42, "topicShares": 18, "edits": 310 },
      "updatedAt": "2026-09-18T09:00:00Z"
    },
    {
      "orgId": "nova-silicon",
      "orgName": "NovaSilicon",
      "logoUrl": "https://avatars.githubusercontent.com/u/0000002?v=4",
      "confluence": { "requirements": 26, "topicShares": 11, "edits": 143 },
      "updatedAt": "2026-09-18T09:00:00Z"
    },
    {
      "orgId": "harbor-cloud",
      "orgName": "HarborCloud",
      "logoUrl": "https://avatars.githubusercontent.com/u/0000003?v=4",
      "confluence": { "requirements": 17, "topicShares": 7, "edits": 96 },
      "updatedAt": "2026-09-18T09:00:00Z"
    },
    {
      "orgId": "lumen-dev",
      "orgName": "Lumen Dev",
      "logoUrl": "https://avatars.githubusercontent.com/u/0000004?v=4",
      "confluence": { "requirements": 4, "topicShares": 3, "edits": 21 },
      "updatedAt": "2026-09-18T09:00:00Z"
    }
  ]
}
```

### 4.5 `data/github-accounts.json`

> **GitHub 侧唯一的账号级采集产物**（ADR-0017 / ADR-0023）：由 GitHub 采集器唯一写入，纯自动采集（v3 已删除人工字段 `joinedAt` / `description`，档案字段每轮由采集结果覆盖）。本表的 `orgId` 是**采集口径**（`aliases.github` → `emailDomains` → `null`，每轮采集重算），**不是对外口径**；`orgId = null` 也**不等于**「独立开发者」——上例的 `aria-dev` 若被人工认领到某个自然人（`identity-claims.json` 中以 `githubId` 为 `accountKey`），其对外归属即为该自然人的 `Person.orgId`。接口一律输出读时派生的 `effectiveOrgId`（见 3.7 / 5.3.8）。
>
> **本表的 `github` 指标是基线快照**（对外数字由 `github-events.json` 读时派生）；`schemaVersion` 为 **3**（v2 在 `github` 下新增必填 `repoIds`，见 3.7；v3 删除人工字段，存量用 `migrate:github-accounts-v3`；派生字段 `effectiveOrgId` / `orgSource` / `personId` 只存在于出参，不落盘）。

```json
{
  "schemaVersion": 3,
  "updatedAt": "2026-09-18T09:00:00Z",
  "data": [
    {
      "contributorId": "lin-chen",
      "githubId": 100200301,
      "name": "Lin Chen",
      "orgId": "nova-silicon",
      "avatarUrl": "https://avatars.githubusercontent.com/u/100200301?v=4",
      "github": {
        "pullRequests": 18,
        "commits": 96,
        "issues": 7,
        "linesChanged": 24310,
        "repos": 4,
        "repoIds": [
          "openanolis/cloud-kernel",
          "openanolis/coolbpf",
          "openanolis/keentune",
          "openanolis/sysak"
        ]
      }
    },
    {
      "contributorId": "aria-dev",
      "githubId": 100200302,
      "name": "Aria",
      "orgId": null,
      "avatarUrl": "https://avatars.githubusercontent.com/u/100200302?v=4"
    },
    {
      "contributorId": "kai-zhou",
      "githubId": 100200303,
      "name": "Kai Zhou",
      "orgId": "harbor-cloud",
      "avatarUrl": "https://avatars.githubusercontent.com/u/100200303?v=4"
    },
    {
      "contributorId": "solo-hacker",
      "githubId": 100200304,
      "name": "",
      "orgId": null,
      "avatarUrl": ""
    }
  ]
}
```

### 4.6 `data/summits.json`

```json
{
  "schemaVersion": 1,
  "updatedAt": "2026-09-18T09:00:00Z",
  "data": [
    {
      "id": "openan-summit-2026",
      "name": "OpenAN Summit 2026",
      "startDate": "2026-11-12T00:00:00Z",
      "endDate": "2026-11-14T00:00:00Z",
      "location": "上海 · 世博中心",
      "websiteUrl": "https://openan.example.org/summit/2026",
      "isUpcoming": true,
      "description": "OpenAN 社区年度旗舰峰会，发布年度技术路线图与共建成果。",
      "hostOrgId": null,
      "host": "OpenAN 社区委员会",
      "attendeeCount": 640,
      "attendingOrganizations": [
        "OpenAN Labs", "NovaSilicon", "HarborCloud", "Lumen Dev", "Ferro Systems", "Atlas Compute"
      ],
      "agendaHighlights": [
        "异构算力统一接入方案年度进展",
        "编排引擎 2.0 架构发布",
        "社区治理与 SIG 运作机制升级"
      ],
      "outcomes": [
        "发布编排引擎 2.0 路线图",
        "新增 6 家伙伴单位签署共建协议"
      ],
      "minutesUrl": "https://openan.example.org/summit/2026/minutes"
    },
    {
      "id": "openan-hackathon-2025",
      "name": "OpenAN Developer Hackathon 2025",
      "startDate": "2025-08-22T00:00:00Z",
      "endDate": "2025-08-24T00:00:00Z",
      "location": "深圳 · 南山科技园",
      "websiteUrl": "https://openan.example.org/hackathon/2025",
      "isUpcoming": false,
      "description": "面向开发者的 48 小时极限创作马拉松，聚焦 NPU 与调度实战。",
      "hostOrgId": "openan-labs",
      "host": "OpenAN Labs",
      "attendeeCount": 218,
      "attendingOrganizations": ["OpenAN Labs", "NovaSilicon", "HarborCloud", "Lumen Dev"],
      "agendaHighlights": [
        "NPU DRA 插件实战工作坊",
        "社区贡献者闪电演讲",
        "48 小时应用案例开发赛"
      ],
      "outcomes": [
        "产出 23 个可运行的应用案例原型",
        "12 名独立开发者成为常驻贡献者"
      ],
      "minutesUrl": "https://openan.example.org/hackathon/2025/minutes"
    },
    {
      "id": "openan-plenary-2024",
      "name": "OpenAN 社区全体峰会 2024",
      "startDate": "2024-05-16T00:00:00Z",
      "endDate": "2024-05-17T00:00:00Z",
      "location": "北京 · 国家峰会中心",
      "websiteUrl": "https://openan.example.org/plenary/2024",
      "isUpcoming": false,
      "description": "社区全体峰会，审议年度工作报告并表决 SIG 成立动议。",
      "hostOrgId": null,
      "host": "OpenAN 社区委员会",
      "attendeeCount": 386,
      "attendingOrganizations": ["OpenAN Labs", "NovaSilicon", "HarborCloud"],
      "agendaHighlights": [
        "社区年度工作报告",
        "伙伴单位共建成果汇报",
        "基础设施 SIG 成立动议"
      ],
      "outcomes": ["正式成立基础设施与调度两个 SIG"],
      "minutesUrl": "https://openan.example.org/plenary/2024/minutes"
    }
  ]
}
```

### 4.7 `data/meetings.json`

```json
{
  "schemaVersion": 1,
  "updatedAt": "2026-09-18T09:00:00Z",
  "data": {
    "columns": ["张三", "李四", "王五", "赵六"],
    "rows": [
      { "date": "2026-09-18", "attendance": [true, true, true, false] },
      { "date": "2026-09-11", "attendance": [true, false, true, true] },
      { "date": "2026-09-04", "attendance": [true, true, false, true] }
    ],
    "updatedAt": "2026-09-18T09:00:00Z"
  }
}
```

> 说明：`columns` 取自台账表头原文；新增成员追加在**末尾**，离场成员**保留列**（历史出席不可抹除）；`rows` 按台账原序排列，接口不做重排（ADR-0005）。本文件由 `apps/api/scripts/import-meetings.ts` 从 `data/source/meetings.xlsx` 生成，日常只维护 Excel（见 05 文档第 10 节）。

### 4.8 `data/persons.json`

```json
{
  "schemaVersion": 1,
  "updatedAt": "2026-09-27T09:00:00Z",
  "data": [
    {
      "personId": "zhang-san",
      "displayName": "张三",
      "orgId": "huawei",
      "avatarUrl": "https://avatars.githubusercontent.com/u/22441124?v=4",
      "createdAt": "2026-09-27T09:00:00Z",
      "updatedAt": "2026-09-27T09:00:00Z"
    },
    {
      "personId": "casey-cain",
      "displayName": "Casey Cain",
      "orgId": null,
      "createdAt": "2026-09-27T09:00:00Z",
      "updatedAt": "2026-09-27T09:00:00Z"
    }
  ]
}
```

> 说明：**初始文件为 `"data": []`**，上例为演示数据。`orgId: null` 表示**运营尚未裁定归属**——⚠️ 不等于「独立开发者」：该自然人名下已认领账号的对外归属会**回落**到账号自身的采集口径 `orgId`（ADR-0017 决策 6），出参以 `orgSource = 'collection'` 标记这种回落。

### 4.9 `data/identity-claims.json`

```json
{
  "schemaVersion": 1,
  "updatedAt": "2026-09-27T09:06:00Z",
  "data": [
    {
      "claimId": "clm_0001",
      "personId": "zhang-san",
      "source": "github",
      "accountKey": "22441124",
      "displayName": "Chuanyu Chen",
      "createdAt": "2026-09-27T09:05:00Z"
    },
    {
      "claimId": "clm_0002",
      "personId": "zhang-san",
      "source": "meeting",
      "accountKey": "张三",
      "displayName": "张三",
      "createdAt": "2026-09-27T09:06:00Z"
    }
  ]
}
```

> 说明：**初始文件为 `"data": []`**。`source` + `accountKey` 指向来源侧账号；`meeting` 的 `accountKey` 是人名**原文**（可能重名，故不做唯一性校验）。

### 4.10 `data/confluence-accounts.json`

```json
{
  "schemaVersion": 4,
  "updatedAt": "2026-09-29T03:44:11.583Z",
  "data": [
    {
      "accountId": "5da66d619810cf0c3ce3a7ff",
      "displayName": "Yijun Yu",
      "orgId": null,
      "orgSource": "unattributed",
      "personId": null,
      "confluence": { "requirements": 0, "topicShares": 0, "edits": 218 },
      "updatedAt": "2026-09-29T03:44:11.580Z"
    }
  ]
}
```

> 说明：**初始文件为 `"data": []`**，由 Confluence 采集器（`npm run collect:wiki`）全量重算后整体替换（与 `confluence-organizations.json` 同轮写入，先写账号级、再写组织级）。`schemaVersion` 已升至 **4**：v3 新增 `orgSource`（ADR-0010），v4 在 `confluence` 下新增 `edits`（ADR-0011）。`orgId` / `personId` 为 `null` 表示该账号尚未归属 / 尚未认领；`orgSource` 标明采集口径归属的来源。`requirements` / `topicShares` 均为该账号被 @ 的次数 / 期数（见 ADR-0009），`edits` 为其页面版本作者条数（见 ADR-0011）——上例即一个**只编辑、从未被 @** 的账号。**组织级 `confluence-organizations.json` 由本表求和派生（采集器写入、退化为基线快照）；接口对外一律按 `effectiveOrgId` 读时派生（见 ADR-0010）。**

### 4.11 `data/github-events.json`

> ⚠️ 与其它文件不同，本文件**没有「初始空文件」形态**：它不在 `seed-data/` 里，首次 `npm run collect:github:full -w @openan/api` 之前磁盘上**不存在**（启动自检只 WARN，GitHub 侧接口返回 `50001`，见 §1.1 / 3.12）。

```json
{
  "schemaVersion": 2,
  "updatedAt": "2026-10-30T07:45:20.198Z",
  "data": [
    {
      "kind": "pullRequest",
      "repository": "openanolis/cloud-kernel",
      "number": 5311,
      "author": {
        "login": "chuanyuchen",
        "githubId": 33269553,
        "name": "Chuanyu Chen",
        "avatarUrl": "https://avatars.githubusercontent.com/u/33269553?v=4"
      },
      "linesChanged": 182,
      "timestamp": "2026-09-16T02:11:57Z",
      "commitCount": 3
    },
    {
      "kind": "pullRequest",
      "repository": "openanolis/openanolis.github.io",
      "number": 104,
      "author": {
        "login": "dependabot",
        "githubId": null,
        "name": null,
        "avatarUrl": "https://avatars.githubusercontent.com/in/29110?v=4"
      },
      "linesChanged": 4,
      "timestamp": "2026-09-17T06:40:12Z",
      "commitCount": 1
    },
    {
      "kind": "issue",
      "repository": "openanolis/cloud-kernel",
      "number": 4802,
      "author": null,
      "linesChanged": 0,
      "timestamp": "2026-08-30T09:04:33Z",
      "commitCount": 0
    }
  ]
}
```

> 说明：三条样例正好覆盖 author 的**三种合法形态**——
>
> 1. **普通人类账号**：四键齐全（`login` / `githubId` / `name` / `avatarUrl`）；
> 2. **Bot（GitHub App，如 `dependabot`）**：`githubId` 与 `name` 为 **`null`**（键必须存在！见 3.12 的 ⚠️），`avatarUrl` 走 `/in/` 路径——这是 `isBotAccount` 的判定信号之一，故其量**计入**组织桶但**不进**人物口径；
> 3. **已注销账号**：`author` 整体为 **`null`**，事件仍落盘（仓库级计数照常，人物口径自然缺席）。
>
> ⚠️ **`timestamp` 恒有值**（v2 起必填，见 §1.1 / 3.12）：它是区间口径的唯一切片依据，缺时间的记录在**采集期整条拒绝**，压根进不了这个文件。本文件**恒存全量原子事实**——区间筛选是读时切片（`filterEventsByRange`），事件本身不带任何区间属性（ADR-0018 决策 1）。
>
> 采集器由 `npm run collect:github:full`（整体替换）/ `collect:github:incremental`（按 `kind + repository + number` 幂等键追加）写入；`updatedAt` 是**文件**时间戳，组织级投影的 `updatedAt` 直接取它（见 3.2）。**邮箱与 `author.url` 不落盘**（仅用于采集时归属判定），故 `author` 恒为上述四键。

### 4.12 `data/github-releases.json`

> `schemaVersion` 为 **1**（ADR-0019 新文件）。本文件与 `github-events.json` 同为首次采集前可能**不存在**的文件：启动自检只 WARN，GitHub 侧版本发布接口在缺失时返回 `50001`。

```json
{
  "schemaVersion": 1,
  "updatedAt": "2026-10-31T02:00:00Z",
  "data": {
    "repositories": [
      "openan-labs/core",
      "openan-labs/cli",
      "openan-labs/dashboard"
    ],
    "releases": [
      {
        "repository": "openan-labs/core",
        "tag": "v2.1.0",
        "name": "Core 2.1",
        "publishedAt": "2026-10-12T08:30:00Z",
        "url": "https://github.com/openan-labs/core/releases/tag/v2.1.0"
      },
      {
        "repository": "openan-labs/core",
        "tag": "v2.0.0",
        "name": "",
        "publishedAt": "2026-07-01T10:00:00Z",
        "url": "https://github.com/openan-labs/core/releases/tag/v2.0.0"
      },
      {
        "repository": "openan-labs/cli",
        "tag": "v1.4.2",
        "name": "",
        "publishedAt": "2026-09-20T03:12:00Z",
        "url": "https://github.com/openan-labs/cli/releases/tag/v1.4.2"
      }
    ]
  }
}
```

> 说明：采集器逐仓库**全量枚举** Releases 后**整体替换**本文件（draft 不采集；每次 `collect:github:*` 均刷新，含增量轮）。`repositories` 是采集范围的解析结果（白名单 / 组织枚举），它固化「无 Release 仓库」的分母——上面的样例里 `openan-labs/dashboard` 无 Release，会出现在接口出参的 `reposWithoutReleases` 而非 `repos`。

### 4.13 `data/confluence-requirements.json`

> `schemaVersion` 为 **1**（ADR-0021 新文件）。与 `github-events.json` / `github-releases.json` 同为首次采集前可能**不存在**的文件，但**缺失语义不同**：它不是错误，而是「待采集」态——读侧（5.3.21）降级为空数组 + `updatedAt=null`，前端渲染「待采集」空态（提示运行 `collect:wiki`），启动自检只 WARN。

```json
{
  "schemaVersion": 1,
  "updatedAt": "2026-11-03T02:30:00Z",
  "data": [
    {
      "accountId": "acct-rf-1",
      "requirementTitle": "Support Multiple UPFs",
      "pageId": "900101",
      "pageTitle": "OpenAN 26.4 Requirement Proposal",
      "release": "26.4",
      "rowIndex": 3
    },
    {
      "accountId": "acct-rf-2",
      "requirementTitle": "UL CL enhancement",
      "pageId": "900102",
      "pageTitle": "OpenAN 27.1 Requirement Proposal",
      "release": null,
      "rowIndex": 5
    }
  ]
}
```

> 说明：记录按 `pageId → rowIndex → accountId` 排序落盘（读侧二分 / 调试 diff 友好）；`release` 解析不到时为 `null`（事实照常落盘，见 3.16）。⚠️ 采集期**不落盘页面 URL**：需求行的 Confluence 深链由读时派生端点按 `confluence.baseUrl + pageId` 拼出（5.3.21），baseUrl 未配置时 `url` 为空串、前端退化为纯文本。

---

## 5. REST 接口契约

### 5.1 通用约定

| 项 | 约定 |
| --- | --- |
| 基地址 | 同域部署为 `/api`；开发期由 Vite 代理 `/api` → `http://localhost:3000` |
| 版本策略 | 路径中暂不带版本号。发生不兼容变更时改为 `/api/v2/...`，旧路径保留一个迭代周期 |
| 请求方法 | 看板接口全部为 `GET`（只读）；身份匹配控制台另有 `POST` / `PATCH` / `DELETE` 写接口，**仅存在于 `/api/identity/*` 下**（见 5.3.14）。既有看板接口的路径、方法与响应行为不变 |
| 鉴权 | **仅写接口**需要：请求头 `X-Admin-Token: <令牌>`，令牌取自环境变量 `ADMIN_TOKEN`。读接口不鉴权。未配置 `ADMIN_TOKEN` 时所有写接口整体禁用并返回 `40301` |
| 内容类型 | 响应 `application/json; charset=utf-8` |
| 响应信封 | 统一 `{ code, message, data }`，`code = 0` 表示成功 |
| 时间格式 | **响应**中的时间均为 ISO 8601 UTC 字符串。**请求**中的 `from` / `to` 是 ISO 8601 **时刻**（可带 `Z` 或 `±HH:MM` 偏移，后端一律解析成 epoch 毫秒后比较）：日期框的「一天」由**前端**按 `Asia/Shanghai` 翻成时刻（`rangeStartInstant` / `rangeEndInstant`），后端不解析时区、不认识「日期」（ADR-0018 决策 3，见 5.3.3） |
| 分页 | 仅 `GET /api/summits` 预留分页参数，其余接口数据量小、一次性返回 |
| 排序 | 由后端给出业务默认排序（见各接口说明），前端可再对已获取数据做本地排序 |
| 未知参数 | 返回 `40001`（`forbidNonWhitelisted`），避免拼写错误被静默忽略 |
| 缓存头 | **看板只读接口**响应包含 `Cache-Control: private, max-age=60`；数据陈旧时附加 `X-Data-Stale: true`。**`/api/identity/*` 的全部响应（含只读 GET）与全部写接口一律 `no-store`**——该控制台数据可被写接口即时改变，必须禁用浏览器 HTTP 缓存，否则会出现"刚创建的自然人数分钟内不显示、强刷才出现" |
| 幂等性 | 全部 `GET` 天然幂等；身份认领写接口**不幂等**（重复认领会新增边），前端须禁用重复提交 |

### 5.2 接口清单

| # | 方法 | 路径 | 用途 | 主要使用页面 |
| --- | --- | --- | --- | --- |
| 1 | GET | `/api/home/summary` | 首页概览（四项指标 + 下一次峰会） | 首页 |
| 2 | GET | `/api/organizations` | 组织档案列表 | 首页（贡献组织）、社区活跃度（筛选） |
| 3 | GET | `/api/contributions` | 组织 GitHub 维度贡献 | 社区活跃度（明细表 / 排行榜 / 组织贡献分布环形图） |
| 4 | GET | `/api/wiki` | 组织 wiki 维度贡献（Confluence，按生效归属读时派生） | 社区活跃度（Confluence 视图） |
| 5 | GET | `/api/contributions/summary` | 贡献聚合总量 | 社区活跃度（页头更新时间等） |
| 6 | GET | `/api/summits` | 峰会列表（可含详情） | 社区参展 |
| 7 | GET | `/api/summits/:id` | 单场峰会详情 | 社区参展（预留跳转） |
| 8 | GET | `/api/contributor-contributions` | 个人 GitHub 维度贡献 | 社区活跃度（个人贡献排行） |
| 9 | GET | `/api/meetings` | 例会参会矩阵（人 × 日期） | 例会参会情况 |
| 10 | GET | `/api/identity/persons` | 自然人列表（含归属与已认领数） | 身份匹配控制台（自然人 ↔ 账号） |
| 11 | GET | `/api/identity/claims` | 身份认领边全量列表 | 身份匹配控制台 |
| 12 | GET | `/api/identity/candidates` | 候选池（按来源派生，含已归属标记） | 身份匹配控制台（自然人 ↔ 账号） |
| 13 | GET | `/api/identity/org-roster` | 组织花名册（派生）+ 未归属分组 | 身份匹配控制台（组织 ↔ 开发者） |
| 14 | POST | `/api/identity/persons` | 新建自然人 | 身份匹配控制台 |
| 15 | PATCH | `/api/identity/persons/:personId` | 重命名 / 调整归属组织 | 身份匹配控制台 |
| 16 | DELETE | `/api/identity/persons/:personId` | 物理删除自然人（不可逆，仅限误建/重复提取） | 身份匹配控制台 |
| 17 | POST | `/api/identity/claims` | 认领来源账号 | 身份匹配控制台 |
| 18 | DELETE | `/api/identity/claims/:claimId` | 解除认领（账号回池） | 身份匹配控制台 |
| 19 | GET | `/api/confluence-accounts` | 账号级 Confluence 贡献（个人维度，生效口径，ADR-0010） | 服务端候选池取数源 + Confluence 视图账号榜 |
| 20 | GET | `/api/repo-contributions` | **仓库维度** GitHub 贡献（按仓库并列，量 / 人数 / 组织数由事件明细派生） | 仓库视角贡献榜（新增，见 5.3.17） |
| 21 | GET | `/api/repo-releases` | **组件版本发布**汇总（Release 次数 / 最新版本 / 近 90 天 / 发布周期，由 `github-releases.json` 派生） | 版本发布页 `/releases`（ADR-0019，见 5.3.18） |
| 22 | GET | `/api/person-contributions` | **自然人跨来源统一画像**（GitHub 聚合 + Confluence 全历史 + 名下账号分解，全部读时派生） | 社区活跃度 · 个人模式（ADR-0020，见 5.3.19） |
| 23 | GET | `/api/person-github-events` | **GitHub 事件明细**下钻（自然人名下账号并集 / 单账号；半开区间 + `truncated`） | 社区活跃度 · 个人模式（ADR-0020，见 5.3.20） |
| 24 | GET | `/api/person-confluence-requirements` | **Confluence 需求级事实**明细（恒全历史；文件缺失降级「待采集」） | 社区活跃度 · 个人模式（ADR-0020/0021，见 5.3.21） |
| 25 | GET | `/api/person-candidates` | 个人模式**候选池**（有任一来源贡献的自然人 + 全部账号，供选择器） | 社区活跃度 · 个人模式（ADR-0020，见 5.3.22） |
| 26 | GET | `/api/person-rank` | **自然人跨来源排行榜矩阵**（GitHub 五项随区间，含 `repos`；Confluence 三项恒全历史；前端按指标排序切片） | 社区活跃度 · 个人模式（ADR-0025 / ADR-0027，见 5.3.23） |
| 27 | GET | `/api/contributions/daily` | **日粒度贡献序列**（按日分桶的 PR / 提交 / Issue / 代码行；日界偏移由调用方给） | 首页「今日脉冲」（见 5.3.24） |

> 第 10～13 项为**只读**（不鉴权，但响应为 `no-store`，见 5.1 缓存头）；第 14～18 项为**写接口**，统一位于 `/api/identity/*`，需要 `X-Admin-Token`（见 5.1 与 5.3.14）。第 19 项为普通只读接口（缓存策略同 5.1 看板接口），已由 Confluence 视图账号榜直接调用（`useConfluenceAccounts` → `ConfluenceAccountRankCard`），其数据同时由 `CandidateService` 在服务端直接读取（见 5.3.11）。第 4、19 两项均按**生效归属 `effectiveOrgId`** 读时派生（人工认领优先，ADR-0010）。第 3、8、20 三项同属 **GitHub 事件明细派生族**（原子事实 `github-events.json`，见 3.12），三段数字恒等；它们与第 1 项的 `externalDeveloperCount` 一样，在事件文件缺失 / 结构非法时一并返回 `50001`。第 21 项同属 **GitHub Release 派生族**（原子事实 `github-releases.json`，见 3.13），文件缺失 / 结构非法时返回 `50001`。第 22～26 项为**个人模式（ADR-0020/0023）只读端点**：第 22、23、26 项属 GitHub 事件派生族（23、26 与 5.3.3 / 5.3.8 / 5.3.17 同区间口径），第 24 项读 ADR-0021 新增的需求级事实文件（缺失降级「待采集」而非 `50001`）；自然人不存在统一返回 `40403`（`PERSON_NOT_FOUND`）。

### 5.3 接口详细定义

#### 5.3.1 `GET /api/home/summary`

**用途**：首页一次性获取全部概览数据。

**请求参数**：无。

**响应 `data`**：`HomeSummary`（见 3.4），其中 `nextSummit` 为 `SummitSummary`：

> **数据来源分层（ADR-0017）**：`partnerCount` / `summitCount` / `useCaseCount` 直读 `home.json`（`schemaVersion: 2`）；`externalDeveloperCount` 与 `nextSummit` 为**读时派生**。`externalDeveloperCount` 由 `HomeService` 注入 `CONTRIBUTOR_CONTRIBUTION_PORT`（即 5.3.8 的同一份出参）按 `isIndependentDeveloper` 计数：**生效归属为伪组织 `unattributed` 且非机器人**。出参形状不变（仍是 `MetricValue`），但**恒不带 `delta` / `deltaDirection`**，前端趋势药丸自动隐藏（`StatCard` 对 `delta` 判空）。
>
> 该端口已排除机器账号，`HomeService` 仍复用同一判定函数，使「独立开发者」口径全库**只有一处定义**。改认领边 / 改 `Person.orgId` 后**下一个请求即生效**，无需重跑采集器或重启进程（`JsonRepository` 按文件 mtime 失效缓存）。
>
> **数据刷新时间（v1.49）**：`HomeService` 另注入 `DATA_FRESHNESS_PORT`（`JsonDataFreshnessProvider`），分别读 `github-events.json` / `confluence-accounts.json` 信封的 `updatedAt` 作为 `githubUpdatedAt` / `confluenceUpdatedAt`。两个来源**各自独立降级**：文件缺失或损坏时对应字段为 `null`（前端显示「待采集」），**不阻断**首页其余内容。

```json
{
  "code": 0,
  "message": "ok",
  "data": {
    "partnerCount": { "value": 28, "unit": "家", "delta": 3, "deltaDirection": "up" },
    "externalDeveloperCount": { "value": 412, "unit": "人" },
    "summitCount": { "value": 17, "unit": "场", "delta": 1, "deltaDirection": "up" },
    "useCaseCount": { "value": 63, "unit": "个", "delta": 5, "deltaDirection": "up" },
    "nextSummit": {
      "id": "openan-summit-2026",
      "name": "OpenAN Summit 2026",
      "startDate": "2026-11-12T00:00:00Z",
      "endDate": "2026-11-14T00:00:00Z",
      "location": "上海 · 世博中心",
      "websiteUrl": "https://openan.example.org/summit/2026",
      "isUpcoming": true
    },
    "updatedAt": "2026-09-18T09:00:00Z"
  }
}
```

**失败场景**：`50001`（`home.json` 结构损坏，**或 `schemaVersion` ≠ 2** —— 遗留的 v1 文件会在此 fail-fast，而非静默返回旧的 `externalDeveloperCount`）。派生 `externalDeveloperCount` 还依赖 **`github-events.json`**（唯一原子事实，见 3.12）/ `github-accounts.json`（档案）/ `identity-claims.json` / `persons.json`，四者任一**缺失或损坏**同样报 `50001`——⚠️ 这意味着首次 `collect:github:full` 之前**首页汇总也会 500**（不只是社区活跃度页），排障时先跑一次全量采集。

---

#### 5.3.2 `GET /api/organizations`

**用途**：获取组织档案。首页用于渲染组织墙（API 返回**全量组织**，前端按 `type` 分成「贡献组织」= `tsc` / `participant` 与「其他」= `operation` / `individual` 两个平行区块，各按运营人工指定的**展示顺序 `displayOrder`** 排列；v1.49 起每卡再按平台拆两区块：GitHub 代码量 / 提交数 / 贡献人数，Confluence 编辑次数 / 贡献人数，各带 top3，见 ADR-0016）；社区活跃度页用于组织筛选下拉。

**请求参数**：

| 参数 | 类型 | 必填 | 默认 | 说明 |
| --- | --- | --- | --- | --- |
| `scope` | `'all' \| 'contributing'` | 否 | `all` | `contributing`：返回**全部**组织并附带 `commits` / `linesChanged` / `githubContributorCount` / `confluenceEdits` / `confluenceContributorCount` / `topContributors`（首页使用；**不过滤**零贡献组织）。⚠️ 历史语义"有贡献记录者"已由 ADR-0001 废止，"按综合贡献分降序"已由 ADR-0016 废止（参数名沿用不改） |
| `type` | `'tsc' \| 'participant' \| 'operation' \| 'individual'` | 否 | — | 按组织类型过滤。校验点：`ListOrganizationsQueryDto` 的 `@IsIn(['tsc','participant','operation','individual'])`，传枚举外的值返回 400 |
| `keyword` | string | 否 | — | 按 `name` 模糊匹配，大小写不敏感 |

**响应 `data`**：`Organization[]`；`scope=contributing` 时为 `OrganizationCard[]`，每项额外附带以下派生字段（仅接口层计算，不落盘；无贡献记录时指标为 `0`、`topContributors` 对应维度为空数组）。v1.49 起卡片按平台拆两区块，故新增 `linesChanged` / `githubContributorCount` / `confluenceContributorCount` 三个字段（既有 `commits` / `confluenceEdits` 口径不变）：

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `commits` | number | **提交数**：已合并 PR 内提交总数（不含无 PR 的直推提交，口径见 §3.2）。**读时派生（ADR-0017）**：由 **GitHub 事件明细 `github-events.json`**（见 3.12）派生的账号级 `commits` 按**生效归属 `effectiveOrgId`** 求和，**不再读** `github-organizations.json`（该文件已降级为基线快照，见 §4.3）；机器人的量**计入**其归属桶；无贡献为 `0` |
| `linesChanged` | number | **代码变更量**：已合并 PR 的新增 + 删除行数之和（`github.linesChanged`，与 `GET /api/contributions` 同一派生来源，**累计流水**）；无贡献为 `0`（v1.49） |
| `codeLines` | number \| null | **代码行数（存量归属，docs/13）**：固定快照上按 `git blame -w -C -C` 归到该组织的**当前行数**；由 `code-lines.json` 的 `authors[]` 读时派生（见 §5.3.24 的 `byOrg`）。⚠️ 与 `linesChanged` **不是同一口径、不可相加**；快照缺失 / 损坏时为 `null`（前端显示「—」，**不用 0 冒充**） |
| `codeLinesSnapshotAt` | string \| null | 代码行数快照时间（ISO 8601）；快照不可用时为 `null` |
| `githubContributorCount` | number | **GitHub 贡献人数**：生效归属桶内**有任一 GitHub 贡献记录**（`pullRequests` / `commits` / `issues` 任一 > 0）的非机器账号**去重数**；无贡献为 `0`。机器账号只从人物口径排除，其量仍计入 `commits` / `linesChanged`（ADR-0017 决策 5 / 11） |
| `confluenceEdits` | number | **Confluence 编辑次数**：编辑量（`confluence.edits`，账号级按 `effectiveOrgId` 求和的读时派生值，ADR-0010 / ADR-0011）；无记录为 `0` |
| `confluenceContributorCount` | number | **Confluence 贡献人数**：生效归属桶内**有任一 Confluence 贡献记录**（`edits` / `requirements` / `topicShares` 任一 > 0）的账号**去重数**；无记录为 `0`（v1.49） |
| `topContributors` | `{ github: OrganizationTopContributor[]; confluence: OrganizationTopContributor[] }` | **各维度 top3 贡献者**（ADR-0016，服务端聚合、随本接口一次下发，前端**不得**逐组织另行请求）：`github` 栏按账号级 `commits` 降序、`confluence` 栏按 `edits` 降序，**两栏归属一律按 `effectiveOrgId` 分组**（GitHub 侧口径由 ADR-0016 决策 3 的 `orgId ?? 'unattributed'` 改为生效归属，ADR-0017 修订；与 §5.3.8 分桶口径一致）；**剔除 `value = 0` 的条目**后各取前 3，并列稳定排序（保持文件原序）。**机器账号不占人物位**（§5.3.8 的端口已排除，ADR-0017 决策 5），故 bot 不会出现在任何 top3 里。每项 `OrganizationTopContributor = { name, avatarUrl?, value }`：GitHub 取账号档案的 `name` / `avatarUrl`（**档案缺失时回落事件 `author` 快照**：`name` → `login`、`avatarUrl` → 空串，见 3.12），`value = commits`；Confluence 取 `displayName`、`value = edits`，**无头像字段**（前端首字母色块降级） |

```json
{
  "code": 0,
  "message": "ok",
  "data": [
    {
      "orgId": "nova-silicon",
      "name": "NovaSilicon",
      "logoUrl": "https://avatars.githubusercontent.com/u/0000002?v=4",
      "homepageUrl": "https://github.com/nova-silicon",
      "type": "tsc",
      "tags": ["芯片", "驱动"],
      "aliases": { "github": "nova-silicon", "confluence": "NovaSilicon 技术团队" },
      "emailDomains": ["novasilicon.com"],
      "joinedAt": "2023-06-15T00:00:00Z",
      "displayOrder": 20,
      "description": "提供 NPU 驱动与算子库适配，主导异构算力接入方案。",
      "commits": 128,
      "linesChanged": 8420,
      "githubContributorCount": 5,
      "confluenceEdits": 0,
      "confluenceContributorCount": 0,
      "topContributors": {
        "github": [
          { "name": "张伟", "avatarUrl": "https://avatars.githubusercontent.com/u/0000010?v=4", "value": 61 },
          { "name": "王强", "avatarUrl": "https://avatars.githubusercontent.com/u/0000011?v=4", "value": 40 },
          { "name": "李芳", "avatarUrl": "https://avatars.githubusercontent.com/u/0000012?v=4", "value": 15 }
        ],
        "confluence": []
      }
    }
  ]
}
```

**排序（两个 scope 一致，ADR-0016）**：按 `displayOrder` 升序；同值或缺失 `displayOrder` 者排最后，按 `name` 升序（`localeCompare(…, 'zh-Hans-CN')`）兜底（稳定可预测）。原 `scope=all` 的 `TYPE_WEIGHT` 类型梯队与 `scope=contributing` 的 `contributionScore` 降序均已删除（v1.21 修正笔误权重表的历史记录见 `README §9` 与 `06-known-issues.md` 头部「已移除条目清单」）。

> ⚠️ 排序在 **provider 层**（`json-organization.provider.ts`）一处完成，`OrganizationService.listOrganizations()` 对两个 scope 均直接透传已排序结果、自身不做排序；勿在 Service 或前端重复排序。排序实现统一收敛在 `common/org-order.ts`（`byDisplayOrder` / `sortOrganizations`），**GitHub 与 Confluence 两侧的组织级派生投影都复用它**——`organizations.json` 的物理顺序 ≠ `displayOrder` 顺序（实测 `lfn` 的 `displayOrder = 120` 却排在文件首位），故任何按文件顺序出行的实现都会与组织墙错序（ADR-0017 顺带修正）。

> **全覆盖派生（ADR-0017）**：`commits` / `linesChanged` / `githubContributorCount` / `confluenceEdits` / `confluenceContributorCount` / `topContributors` 一律按组织档案**全量**出行，未命中记 `0` / 空数组，故 `scope=contributing` 的行数恒等于组织档案条数（现 **14** 条，含伪组织 `unattributed`），**不会因某组织无贡献而缺行**。由此「组织卡 `commits` ≡ `GET /api/contributions` 同 `orgId` 的 `github.commits`」由同一派生函数保证，不可能再出现「commits = 0 但 top3 有人」的自相矛盾（旧实现按落盘组织级文件部分覆盖，正是该矛盾的成因）。

**失败场景**：`50001` —— `organizations.json` 结构损坏 / `schemaVersion` 不匹配，**或 `scope=contributing` 时任一派生依赖不可读**：GitHub 侧的 **`github-events.json`**（缺失或结构损坏，见 3.12）+ `github-accounts.json`（档案）+ `identity-claims.json` + `persons.json`，Confluence 侧的 `confluence-accounts.json`（ADR-0010）。⚠️ `scope=all` 只读组织档案，**不碰**派生依赖，故事件文件缺失时 `scope=all` 仍可用、`scope=contributing` 报 `50001`（实测日志：`GET /api/organizations?scope=contributing → 500 (50001) github-events.json 数据结构校验未通过`）——前端组织墙与首页卡片走 `contributing`，会整卡失败（失败卡见 02 文档）。

---

#### 5.3.3 `GET /api/contributions`

**用途**：社区活跃度页的贡献排行榜与明细表数据源（GitHub 维度）。

**请求参数**：

| 参数 | 类型 | 必填 | 默认 | 说明 |
| --- | --- | --- | --- | --- |
| `orgIds` | string（逗号分隔） | 否 | — | 组织 ID 白名单，如 `openan-labs,nova-silicon` |
| `repoIds` | string（逗号分隔） | 否 | — | **仓库组合筛选**（任意仓库子集，缺省 / 空 ≡ 全选）：只统计 `repository` 命中集合的事件，`github` 五项与 `repos` 均在筛选范围内重算（见 5.3.17 的同名入参） |
| `from` | string (ISO 8601 **时刻**) | 否 | — | **区间下界（含）**。⚠️ 契约是**半开区间** `from <= 事件时间 < to`（ADR-0018 决策 3）；缺省 ≡ 该侧无界，两侧都缺省 ≡ **全量口径**（与激活前逐位相同）。后端只比 **epoch 毫秒**、不解析时区——「用户眼里的一天」由**前端**按 `Asia/Shanghai` 翻成时刻（`rangeStartInstant` = 当日零点），见下方说明 |
| `to` | string (ISO 8601 **时刻**) | 否 | — | **区间上界（不含）**。⚠️ 前端把结束日期翻成**次日零点**（`rangeEndInstant`）；若翻成当日零点，「1 月 1 日 ～ 12 月 31 日」会整天吞掉 12 月 31 日 |
| `sortBy` | `'pullRequests' \| 'commits' \| 'issues' \| 'linesChanged' \| 'repos'` | 否 | `pullRequests` | 排序字段 |
| `order` | `'asc' \| 'desc'` | 否 | `desc` | 排序方向 |
| `limit` | number | 否 | — | 仅返回前 N 条，用于排行榜 Top N；不传返回全部 |

**响应 `data`**：`OrganizationContribution[]`，字段见 3.2。

> **数据来源（ADR-0017 → 事件明细收敛）**：本接口**不读** `data/github-organizations.json`，而是**读时派生**——原子事实是 **`github-events.json`**（事件级明细，见 3.12），叠加 `github-accounts.json`（**只取档案字段**：姓名 / 头像 / `githubId` / 采集口径 `orgId`）+ `identity-claims.json` + `persons.json` + `organizations.json`，按**生效归属 `effectiveOrgId`**（人工认领优先）聚合 `github` 五项（四项求和、`repos` 取并集，见下），**覆盖组织档案全部组织**（含伪组织 `unattributed`），未命中记 0。与 `GET /api/wiki`（ADR-0010）**同构**，两平台自此共用一套归属语义。
>
> - **响应形状不变**（仍是 `OrganizationContribution[]`，字段一模一样），变的只是**桶数与数值**：桶数 = 组织档案条数（现 **14**，旧实现读落盘文件只有 **4** 桶），`updatedAt` 取 **`github-events.json`** 的**文件**时间戳（唯一原子事实的落盘时间）；
> - **默认排序**按 `sortBy`（默认 `pullRequests`）降序，在 `ActivityService` 完成；派生层**不排序**，桶序即组织档案顺序（已按 `displayOrder` 排好）；
> - **机器人的量计入**其生效归属桶（人物口径才排除，见 5.3.8），故 `commits` 合计恒等于事件明细的 `commitCount` 合计，与 `data/.snapshots/` 历史快照可比；
> - ⚠️ **`repos` 是唯一不求和的字段**：语义为「参与过的仓库**去重数**」，故取桶内事件的 `repository` **并集大小**（ADR-0017 决策 15 的并集口径不变，来源由账号级 `repoIds` 清单换成事件字段，见 3.2）。求和会重复计数跨账号共用的仓库（`huawei` 曾算出 51，而范围内仓库总数只有 13），前端「N 个仓库」一列会失真；2026-10-30 全量实测 `huawei` **13**（= 采集范围内全部仓库）、`cmcc` **3**、`zte` **1**、`lfn` **6**、`unattributed` **9**，与落盘基线在归属未变的桶上完全一致（基线 `unattributed` 为 12，差值来自 6 个账号被认领走）。注意它因此**不满足**「组织级 ≡ 账号级求和」（账号级 `repos` 之和 ≥ 组织级 `repos`），核对时须排除该字段；
> - 认领 / 解除 / 改 `Person.orgId` 后**下一个请求即生效**，无需重跑采集器或重启进程（`JsonRepository` 按文件 mtime 失效缓存）；落盘的组织级文件与账号级 `github` 指标均降级为**基线快照**，仅供离线核对（见 4.3 / 3.7）。

```json
{
  "code": 0,
  "message": "ok",
  "data": [
    {
      "orgId": "openan-labs",
      "orgName": "OpenAN Labs",
      "logoUrl": "https://avatars.githubusercontent.com/u/0000001?v=4",
      "homepageUrl": "https://github.com/openan-labs",
      "github": { "pullRequests": 486, "commits": 1420, "issues": 212, "linesChanged": 318420, "repos": 24 },
      "updatedAt": "2026-09-18T09:00:00Z"
    }
  ]
}
```

**校验规则**：`from` 晚于 `to` → `40002`；⚠️ `from` **等于** `to` **合法**（半开区间的空区间，命中 0 条、各桶记 0，不报错——ADR-0018 决策 3）；`orgIds` 含未知 ID 时**忽略该项并继续**（记 `WARN`），不整体报错；`repoIds` 含未知仓库名时**不报错也不告警**——它只是筛选集合，命中不到任何事件即该仓库无贡献（结果里体现为各桶数值下降）。
**失败场景**：`50001`（**`github-events.json`** / `github-accounts.json` / `identity-claims.json` / `persons.json` / `organizations.json` 任一**缺失**、结构损坏或 `schemaVersion` 不匹配）。⚠️ ADR-0017 后本接口的依赖面从「1 个组织级文件」扩为「4 个原子事实文件」，事件明细上线后再加 1 个（共 **5** 个），任一损坏都会连带本接口不可用（旧实现只依赖 `github-organizations.json`）。⚠️ 事件文件是**整文件级** fail-fast：一条坏事件（如 author 缺键，见 3.12）就让整个文件不可读；首次 `collect:github:full` 之前它压根不存在，此时本接口与首页汇总、组织列表、个人排行、仓库维度**一起**返回 `50001`。

> **未归属贡献**：伪组织 `unattributed` 作为一条记录出现在结果中（**恒存在**，即使无人落入也记 0），前端按独立开发者卡片渲染（见 02 文档 3.6 节）。

> **时间区间筛选（ADR-0018，已激活）**：`from` / `to` **生效**，语义为**区间口径**——只统计事件时间戳落在半开区间 `from <= timestamp < to` 内的事件。实现是**读时切片**：`common/time-range.ts` 的 `toTimeRangeFilter()` 把字符串解析成 epoch 毫秒，`common/github-event-derivation.ts` 的 **`filterEventsByRange()`（唯一谓词）** 在 `deriveGithubFromEvents` **之前**切一刀，三个 GitHub provider（组织级 / 账号级 / 仓库级）共用它，故恒等式在**任意区间**下依然成立（`repos` 除外，仍取并集）。
>
> - **缺省 ≡ 全量口径**：两侧都不传时 `filterEventsByRange` **原数组同引用返回**（不遍历、不复制），结果与激活前逐位相同（实测 `pullRequests` 618 / `commits` 1813 / `issues` 180 / `linesChanged` 1445781）。
> - **日界按 `Asia/Shanghai`，由前端翻译**：后端只比 epoch 毫秒、不解析时区、不认识「日期」。前端 `rangeStartInstant()` = 开始日在 `+08:00` 的零点，`rangeEndInstant()` = 结束日的**次日**零点。
> - **不可解析的时间戳一律不命中**（`isWithinRange` 返回 `false`），脏数据不会让聚合变 `NaN`；而 `timestamp` 必填 + 采集期整条拒绝（3.12）让这种记录压根进不了文件。
> - **Confluence 侧不适用**：`/api/wiki`（5.3.4）、`/api/confluence-accounts`（5.3.16）接受 `from` / `to` 但**恒不过滤**，该侧无时间维度明细（遗留债见 06 / ADR-0018 决策 5）。
> - ⚠️ **不要另写过滤逻辑**：任何新端点或脚本想按时间筛事件，必须调 `filterEventsByRange`。在它之外另写一份 `events.filter(...)` 会让恒等式在两个实现之间悄悄分叉，而这类分叉**不会让任何测试变红**。

---

#### 5.3.4 `GET /api/wiki`

**用途**：社区活跃度页的 wiki（Confluence）维度数据。

**请求参数**：与 `/api/contributions` 相同（`sortBy` 可选值为 `requirements` / `topicShares`）。⚠️ **`from` / `to` 接受但恒不过滤**（ADR-0018 决策 5）：Confluence 侧落盘的是账号级累计计数，**无时间维度明细**，故本接口恒为**全量口径**。既不报错也不隐藏——前端在 Confluence 视图**禁用**区间筛选器、在 GitHub 视图给 Confluence 列打「全历史」角标，让口径差异可见。补上 Confluence 事件级事实后再开放（遗留债见 06 / ADR-0018）。

**响应 `data`**：`OrganizationWiki[]`，字段见 3.3。

> **数据来源（ADR-0010）**：本接口**不读** `data/confluence-organizations.json`，而是**读时派生**——读账号级 `confluence-accounts.json` + `identity-claims.json` + `persons.json` + `organizations.json`，按**生效归属 `effectiveOrgId`**（人工认领优先）求和，覆盖组织档案全部组织（含伪组织 `unattributed`），未命中记 0。响应形状与 `confluence` 口径均不变；认领/解除后**立即生效**，无需重跑采集器。落盘的组织级文件降级为基线快照，仅供离线核对。
>
> 桶序自 ADR-0017 起同样按 `displayOrder` 排列（`common/org-order.ts` 的 `sortOrganizations`，与 5.3.2 / 5.3.3 共用同一实现）——此前直接用组织档案的**物理顺序**，而物理顺序 ≠ `displayOrder`（实测 `lfn` 的 `displayOrder = 120` 却在文件首位），导致 Confluence 侧组织级投影错序。
>
> ⚠️ 与 5.3.3 的唯一行为差异：本接口对 `orgIds` 中的**未知 ID 静默忽略、不记 `WARN`**（`JsonWikiProvider` 未做该项检查），登记为遗留债（见 06 文档）。

---

#### 5.3.5 `GET /api/contributions/summary`

**用途**：社区活跃度页的聚合总量与数据更新时间（页头展示）。组织贡献分布环形图已改为复用 `GET /api/contributions` 按提交数统计（ADR-0003），不再依赖本接口。

**请求参数**：`repoIds`、`from`、`to`（语义同 5.3.3）。⚠️ `orgIds` 由基类 `TimeRangeQueryDto` 继承而来——DTO **接受**但 Service **忽略**（汇总恒为全量组织的合计），传了不生效；`repoIds` **仅作用于 GitHub 侧四项合计**（Confluence 三项无仓库概念，不受影响）。

> ⚠️ **`totals` 是混合口径**（ADR-0018 决策 5 / 7）：`pullRequests` / `commits` / `issues` / `linesChanged` **跟随区间**（GitHub 侧读时切片），`requirements` / `topicShares` / `edits` **恒为全量**（Confluence 侧无时间维度）。出参**不携带口径标记**，消费方须自行知晓；前端用页头文案与表头角标兜住（登记为遗留债）。`orgCount` 与 `updatedAt` 同样不受区间影响（前者恒等于组织档案条数，后者取两侧派生 `updatedAt` 的较晚者）。

**响应 `data`**：

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `totals` | object | 各类指标总量 |
| `totals.pullRequests` | number | PR 总数 |
| `totals.commits` | number | 合并 PR 内提交总数 |
| `totals.issues` | number | Issue 总数 |
| `totals.linesChanged` | number | 代码量总数 |
| `totals.requirements` | number | 需求总数（各组织求和） |
| `totals.topicShares` | number | 议题分享总数（各组织求和） |
| `totals.edits` | number | 编辑量总数（各组织求和，见 ADR-0011） |
| `orgCount` | number | 参与统计的组织数 = `GET /api/contributions` 与 `GET /api/wiki` 两侧 `orgId` 的**并集大小**。⚠️ 两侧均为**全覆盖派生**后，本值恒等于**组织档案条数**（现 `14`，含伪组织 `unattributed`），**不再是「有贡献的组织数」**——零贡献组织也在册。ADR-0017 之前 GitHub 侧读落盘文件（部分覆盖），实测并集仅 `4` |
| `updatedAt` | string | 数据更新时间 = 两侧派生结果 `updatedAt` 的**较晚者**。⚠️ 两侧语义**不同源**：GitHub 侧 = **事件文件 `github-events.json` 的信封时间戳**（唯一原子事实的落盘时间，见 3.12；不再是账号档案的时间戳）；Confluence 侧 = `confluence-accounts.json` 的**记录级最大** `updatedAt`（`latestAccountUpdatedAt`，**不是**信封值）。现测分别 `2026-10-30T07:45:20.198Z` 与 `2026-09-30T02:17:14.380Z` ⇒ 取 GitHub 侧 |

```json
{
  "code": 0,
  "message": "ok",
  "data": {
    "totals": {
      "pullRequests": 618,
      "commits": 1813,
      "issues": 180,
      "linesChanged": 1445781,
      "requirements": 38,
      "topicShares": 24,
      "edits": 680
    },
    "orgCount": 13,
    "updatedAt": "2026-10-30T07:45:20.198Z"
  }
}
```

> **口径**：环形图自 ADR-0003 起按**组织提交数**（`github.commits`）统计，自 [ADR-0013](./adr/0013-org-distribution-lists-all-orgs.md) 起**列出全部参与组织**（不再并入「其他」），数据复用 `GET /api/contributions`；本接口的 `totals` 仅作聚合参考，`linesChanged` 单独在排行榜中展示。
>
> **`totals` 随派生口径变化（ADR-0017 + 事件明细收敛）**：GitHub 四项改由**事件明细**派生后，`totals` 恒等于**账号级合计**、也恒等于**仓库级合计**（5.3.17），不再受落盘组织级文件的部分覆盖影响。2026-10-30 全量实测（798 条事件）：`commits` **1813** / `pullRequests` **618** / `issues` **180** / `linesChanged` **1445781**，与 `data/.snapshots/` 历史快照可比；机器账号的量**计入**总量（只从人物口径排除），故剔除 bot 会破坏该可比性。⚠️ 事件文件缺失 / 非法时本端点返回 `50001`（见 3.12），不是「汇总为 0」。

---

#### 5.3.6 `GET /api/summits`

**用途**：社区参展页的时间线数据；`includeDetail=true` 时一并返回详情表格数据。

**请求参数**：

| 参数 | 类型 | 必填 | 默认 | 说明 |
| --- | --- | --- | --- | --- |
| `year` | number | 否 | — | 按开始年份过滤，范围 2000–2100，越界 → `40003` |
| `includeDetail` | boolean（字符串 `'true'`/`'false'`） | 否 | `false` | 是否返回 `SummitDetail` 完整字段 |
| `upcomingOnly` | boolean | 否 | `false` | 仅返回未结束的峰会（首页底部横幅可用） |
| `page` | number | 否 | `1` | 页码，最小 1 |
| `pageSize` | number | 否 | `20` | 每页数量，最大 100 |

**响应 `data`**：

- `includeDetail=false` → `{ items: SummitSummary[], total, page, pageSize }`
- `includeDetail=true` → `{ items: SummitDetail[], total, page, pageSize }`

```json
{
  "code": 0,
  "message": "ok",
  "data": {
    "items": [
      {
        "id": "openan-summit-2026",
        "name": "OpenAN Summit 2026",
        "startDate": "2026-11-12T00:00:00Z",
        "endDate": "2026-11-14T00:00:00Z",
        "location": "上海 · 世博中心",
        "websiteUrl": "https://openan.example.org/summit/2026",
        "isUpcoming": true,
        "description": "OpenAN 社区年度旗舰峰会，发布年度技术路线图与共建成果。",
        "hostOrgId": null,
        "host": "OpenAN 社区委员会",
        "attendeeCount": 640,
        "attendingOrganizations": ["OpenAN Labs", "NovaSilicon", "HarborCloud"],
        "agendaHighlights": ["异构算力统一接入方案年度进展"],
        "outcomes": ["发布编排引擎 2.0 路线图"],
        "minutesUrl": "https://openan.example.org/summit/2026/minutes"
      }
    ],
    "total": 3,
    "page": 1,
    "pageSize": 20
  }
}
```

**默认排序**：`startDate` **降序**（最近的峰会在最上），符合"时间线回顾"的阅读习惯。前端按年份分组渲染。

---

#### 5.3.7 `GET /api/summits/:id`

**用途**：单场峰会详情（本期由前端锚点跳转实现，此接口为后续独立详情页预留）。

**路径参数**：`id`（峰会主键）。

**响应 `data`**：`SummitDetail`。

**失败场景**：`40402`（峰会不存在）。

---

#### 5.3.8 `GET /api/contributor-contributions`

**用途**：社区活跃度页「个人贡献排行」卡（见 02 §4.1 与 ADR-0004）。按**个人维度**返回 GitHub 协作指标，回答「社区里谁投入最多」，与组织维度接口（5.3.3）互补。

**请求参数**：

| 参数 | 类型 | 必填 | 默认 | 说明 |
| --- | --- | --- | --- | --- |
| `orgIds` | string | 否 | — | 组织筛选，逗号分隔（语义同 5.3.3）；⚠️ 匹配键是**生效归属 `effectiveOrgId`**（ADR-0017），不再是采集口径 `orgId`——`orgIds=huawei` 会包含被人工认领到华为、但采集未能归属的账号 |
| `repoIds` | string | 否 | — | **仓库组合筛选**（逗号分隔，缺省 / 空 ≡ 全选，语义同 5.3.3 / 5.3.17）：账号指标与出参 `github.repoIds` 均在筛选范围内重算 |
| `from` | ISO 8601 **时刻** | 否 | — | **区间下界（含）**；语义同 5.3.3（半开区间、缺省 ≡ 全量口径、日界按 `Asia/Shanghai` 由前端翻译，ADR-0018）。账号指标与出参 `github.repoIds` 均在区间内**重算** |
| `to` | ISO 8601 **时刻** | 否 | — | **区间上界（不含）**；同上 |
| `sortBy` | string | 否 | `commits` | 可选 `pullRequests` / `commits` / `issues` / `linesChanged` / `repos` |
| `order` | string | 否 | `desc` | `asc` / `desc` |
| `limit` | number | 否 | — | 1–200；不传返回全部 |

**响应 `data`**：`ContributorContributionView[]`——即 `Contributor`（字段见 3.7）**且 `github` 恒有值**，**追加**三个读时派生字段（ADR-0017）。⚠️ 事件明细上线后，出参里**只有档案字段来自 `github-accounts.json`**（`name` / `avatarUrl` / `githubId` / `orgId`），`github` 五项与 `repoIds` 一律由 `github-events.json` 读时派生（`deriveGithubFromEvents`）：

| 追加字段 | 类型 | 说明 |
| --- | --- | --- |
| `effectiveOrgId` | string | **生效归属**：认领边派生的 `Person.orgId` → 采集口径 `orgId` → `'unattributed'`。**对外展示一律用它**；`orgId` 仅作为兜底保留在出参中 |
| `orgSource` | `'claim' \| 'collection' \| 'unattributed'` | 生效归属的来源，用于**审计与排查**（`claim` = 人工认领优先，`collection` = 采集判定兜底，`unattributed` = 两者皆无） |
| `personId` | string \| null | 认领到的自然人 `Person.personId`；无认领边为 `null`。⚠️ 只留**首条**认领边（ADR-0017 决策 4），多认领账号另一个人不在此字段里 |
| `claimedBy` | `{ personId, displayName }[]` | **认领该账号的全部自然人**（ADR-0027，读时派生）：按认领边顺序、同 `personId` 去重；未认领为**空数组**。与 `personId` 是两个口径——展示用 `claimedBy`，归属判定仍用首条 |

> 返回的是**在事件明细中出现过的账号**（即本轮采集范围内有已合并 PR / Issue 者）：有档案但无事件记录的账号不会出现在结果中；反之，**档案缺失的新账号也不会缺席**——由事件 `author` 快照兜底合成一条（`name` 回落 `login`、`avatarUrl` 回落空串、采集口径 `orgId` 为 `null`），故账号档案不再是出参的前置条件。**派生结果一律不落盘**（`github-accounts.json` 不新增 `personId` / `isBot` / `isIndependent` 等字段）——机器人排除与独立开发者判定均在读路径的纯函数中完成（`common/effective-org.ts` / `common/github-event-derivation.ts`），口径只有一处定义。
>
> 出参的 `github` 含 `repoIds`（仓库全名清单）：它现在**由事件的 `repository` 字段派生**（不再透传落盘值），既是组织级 `repos` 取并集的输入，也随出参一并返回（不裁剪，避免出参与落盘结构出现第二套形状）。⚠️ 传了 `repoIds` 入参时，出参的 `github.repoIds` 只含筛选范围内的仓库。
>
> **失败场景**：`50001`——依赖 **`github-events.json`**（缺失 / 结构损坏，见 3.12）+ `github-accounts.json` + `identity-claims.json` + `persons.json`；事件文件损坏会连带本接口、5.3.1 首页汇总、5.3.2 组织列表、5.3.3 组织贡献、5.3.17 仓库维度**一起**不可用。

```json
{
  "code": 0,
  "message": "ok",
  "data": [
    {
      "contributorId": "zhoujie628",
      "githubId": 1234567,
      "name": "Jie Zhou",
      "orgId": null,
      "avatarUrl": "https://avatars.githubusercontent.com/u/1234567?v=4",
      "github": {
        "pullRequests": 127,
        "commits": 548,
        "issues": 78,
        "linesChanged": 198930,
        "repos": 2,
        "repoIds": ["openanolis/cloud-kernel", "openanolis/coolbpf"]
      },
      "effectiveOrgId": "huawei",
      "orgSource": "claim",
      "personId": "zhiqiang-tang",
      "claimedBy": [{ "personId": "zhiqiang-tang", "displayName": "唐志强" }]
    }
  ]
}
```

**默认排序**：按 `sortBy`（默认 `commits`）**降序**，排序在服务端完成；前端在返回数据上按所选指标二次排序并**分页**展示（每页条数可选 5 / 10 / 20、默认 10，ADR-0027——不再截断 Top 8、**保留零值**，不传接口 `limit`，避免与页面筛选参数形成第二套口径）。

> **口径说明**：
>
> - 个人指标与组织指标（5.3.3）、仓库指标（5.3.17）由**同一批事件明细**（`github-events.json`）经**同一个** `deriveGithubFromEvents` 派生，且**同按 `effectiveOrgId` 分桶**，故三者合计恒等（个人之和 = 组织之和 = 仓库同范围之和，含伪组织 `unattributed` 行），可互相核对。**这是 ADR-0017 的核心不变量**（事件明细上线后从「组织级是账号级的求和投影」强化为「三段同源于事件」），由函数形状保证，不依赖重算时机；
> - **机器账号不占人物位**（ADR-0017 决策 5）：`isBotAccount` 取三信号并集——`githubId === 0`、`avatarUrl` 含 `avatars.githubusercontent.com/in/`（GitHub App 头像路径，人类是 `/u/`）、`contributorId` 匹配 `/bot/i`。⚠️ 实测存量 **40** 个派生账号视图中**只有 `dependabot` 命中**（三信号同时成立；出参 39 条 = 40 − 1），无显式名单（ADR-0017 遗留债 3：出现误判再落 `data/bot-accounts.json`）；bot 的量仍计入其生效归属桶（见 5.3.3），以保持求和恒等式与历史快照可比。⚠️ **`null` 与 `0` 的对齐是隐式耦合**：事件明细里 Bot 的 `author.githubId` 是 **`null`**（GitHub App 在 GraphQL 下没有 `databaseId`，见 3.12），而 `isBotAccount` 判的是 **`=== 0`**——两者靠派生层 `githubId: authorRef?.githubId ?? 0` 对齐（档案缺失、用事件快照兜底合成的账号同样得 `0`），与采集器写账号档案的口径一致；改任一侧都必须同步另一侧，否则 Bot 会漏进人物口径（排行 / 人数 / top3）；
> - `orgIds` 命中规则：**生效归属**为 `unattributed` 者按伪组织参与筛选，因此可单独查看该人群。注意**「未归属」≠「独立开发者」**——人数口径还要再排除机器账号（见 5.3.1）；
> - `from` / `to` **生效**（ADR-0018）：派生前先经**唯一谓词** `filterEventsByRange` 读时切片，与 5.3.3 / 5.3.17 共用同一实现，故「个人之和 = 组织之和 = 仓库同范围之和」在**任意区间**下依然成立；缺省 ≡ 全量口径。⚠️ 区间内无事件的账号**整行不出参**（榜单是枚举，不是桶——与 5.3.3 组织级恒全覆盖组织档案不同），前端个人排行卡底部据此给出「按当前区间统计」提示；
> - 仅使用 GitHub 公开数据（`name` / `avatarUrl` / 协作计数），邮箱等身份信息只用于**采集时**的组织归属判定，**不落盘**——事件明细的 `author` 恒为 `login` / `githubId` / `name` / `avatarUrl` 四键（见 3.12）；
> - **不做展示名模糊匹配**：认领边以 `githubId` 为键，故 `zhiqiang-tang` 与 `tangzhiqiang` 是**两个不同账号**，不会因为名字相似而互相归属（ADR-0017 决策 6）。

#### 5.3.9 `GET /api/meetings`

**用途**：例会参会情况页（`/meetings`）的矩阵数据，**透传** `data/meetings.json`（ADR-0005）。

**请求参数**：无。

**响应 `data`**：`MeetingAttendanceMatrix`（见 3.8），**原样返回**——不排序、不聚合、不补全：

```json
{
  "code": 0,
  "message": "ok",
  "data": {
    "columns": ["张三", "李四", "王五", "赵六"],
    "rows": [
      { "date": "2026-09-18", "attendance": [true, true, true, false] },
      { "date": "2026-09-11", "attendance": [true, false, true, true] },
      { "date": "2026-09-04", "attendance": [true, true, false, true] }
    ],
    "updatedAt": "2026-09-18T09:00:00Z"
  }
}
```

**排序**：**不排序**——严格保持 `meetings.json` 中 `columns` 与 `rows` 的原序（ADR-0005）。这是对 5.1 通用约定「前端可再对已获取数据做本地排序」的**明确例外**：本接口返回的矩阵**禁止前端重排**。

**校验规则**：`attendance.length !== columns.length`，或 `date` 不匹配 `YYYY-MM-DD` → `50001`（数据文件结构损坏，语义同 5.3.1）。该校验由采集器在落盘前保证，接口层仅做防御性检查。

**失败场景**：`50001`（`meetings.json` 缺失或结构损坏）。

#### 5.3.10 `GET /api/identity/persons`

**用途**：身份匹配控制台左栏自然人花名册（自然人 ↔ 账号模式）。

**请求参数**：

| 参数 | 类型 | 必填 | 默认 | 说明 |
| --- | --- | --- | --- | --- |
| `keyword` | string | ❌ | — | 按 `displayName` / `personId` 不区分大小写模糊匹配 |
| `orgId` | string | ❌ | — | 按归属组织过滤；**特殊值 `none`** 表示只取未归属（`orgId = null`） |

**响应 `data`**：`PersonListItem[]`，按 `displayName` 升序。

```json
{
  "code": 0,
  "message": "ok",
  "data": [
    {
      "personId": "zhang-san",
      "displayName": "张三",
      "orgId": "huawei",
      "avatarUrl": "https://avatars.githubusercontent.com/u/22441124?v=4",
      "createdAt": "2026-09-27T09:00:00Z",
      "updatedAt": "2026-09-27T09:00:00Z",
      "claimCount": 2
    }
  ]
}
```

`PersonListItem` = `Person`（见 3.9）+ 派生字段：

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `claimCount` | number | 该自然人当前持有的认领边数（派生自 `identity-claims.json`） |

**失败场景**：`50001`（`persons.json` 缺失或结构损坏）。

#### 5.3.11 `GET /api/identity/candidates`

**用途**：候选池（右侧待认领来源账号）。**派生、不落盘**。

**数据来源与派生口径**：

| `source` | 来源文件 | `accountKey` | `displayName` | 备注 |
| --- | --- | --- | --- | --- |
| `github` | `github-accounts.json` | `githubId` 的字符串形式 | `name` | 头像取 `avatarUrl` |
| `confluence` | `confluence-accounts.json`（账号级，ADR-0010） | Confluence `accountId` | 账户展示名 | 按账号去重；每条带 `metrics: { requirements, topicShares, edits }`（**三类事实至少命中其一才出现**，与 3.11 同源） |
| `meeting` | —（**已移出认领范围**，2026-12-18） | — | — | **恒为空数组**：不再从 `meetings.json` 的 `columns` 派生候选；字段保留仅为兼容既有契约与前端类型 |

**请求参数**：无。

**响应 `data`**：按来源分组的对象，另附 `warnings`。

```json
{
  "code": 0,
  "message": "ok",
  "data": {
    "github": [
      {
        "source": "github",
        "accountKey": "22441124",
        "displayName": "Chuanyu Chen",
        "avatarUrl": "https://avatars.githubusercontent.com/u/22441124?v=4",
        "metrics": { "pullRequests": 12, "commits": 48, "issues": 5, "linesChanged": 9120 },
        "orgId": "huawei",
        "orgName": "Huawei",
        "claimedBy": [
          { "personId": "zhang-san", "displayName": "张三", "orgId": "orange", "orgName": "Orange" }
        ]
      }
    ],
    "confluence": [
      {
        "source": "confluence",
        "accountKey": "5da66d619810cf0c3ce3a7ff",
        "displayName": "Yijun Yu",
        "metrics": { "requirements": 0, "topicShares": 0, "edits": 218 },
        "orgId": "huawei",
        "orgSource": "alias",
        "orgName": "Huawei",
        "claimedBy": []
      }
    ],
    "meeting": [],
    "warnings": []
  }
}
```

`IdentityCandidate` 为**来源判别联合**（按 `source` 收窄，避免出现「confluence 候选却带 github 字段」的非法组合）：

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `source` | `'github' \| 'confluence' \| 'meeting'` | ✅ | 来源类型（判别字段） |
| `accountKey` | string | ✅ | 来源内稳定标识（语义同 3.10） |
| `displayName` | string | ✅ | 展示名 |
| `avatarUrl` | string | ❌ | 仅 `github` 有值 |
| `metrics` | `GithubMetrics \| ConfluenceMetrics` | ❌ | `github` → `{ pullRequests, commits, issues, linesChanged }`；`confluence` → `{ requirements, topicShares, edits }`；`meeting` 无此字段 |
| `orgId` | string \| null | ✅（`github` / `confluence`） | **采集口径**归属（`github-accounts.json` / `confluence-accounts.json` 落盘 `orgId`，ADR-0014）；`null` = 未归属 / 独立贡献者；`meeting` 无此字段 |
| `orgSource` | `'alias' \| 'space' \| 'unattributed'` | ✅（仅 `confluence`） | 采集口径 `orgId` 的来源（与 3.11 落盘一致） |
| `orgName` | string \| null | ✅（`github` / `confluence`） | 组织展示名（读时解析 `organizations.json`）；未归属或档案缺失时为 `null` |
| `claimedBy` | `{ personId, displayName, orgId, orgName }[]` | ✅ | **空数组 = 待认领**；长度 > 1 表示冲突（同一账号被多人引用）。`orgId` / `orgName` 为该认领自然人的归属（`Person.orgId` 读时 join，ADR-0014），未归属为 `null` |

**口径声明**：

- ⚠️ **例会已移出认领范围（2026-12-18）**：`meeting` 分组**恒为空数组**，不再从 `meetings.json` 的 `columns` 派生候选；字段、`IdentitySource` 枚举与落盘校验一律**保留**，存量 8 条 `source = 'meeting'` 认领边已于 2026-12-19 在部署机清理完毕（现为 0 条），写侧 `POST /api/identity/claims` 拒绝新建（见 5.3.14 ④）。**动因**：候选键是台账列名**原文**，台账列名一改（如「人名(组织)」→「组织(人名)」）存量边就再也对不上任何候选，候选池会把已认领的人名重新显示成「待认领」（2026-12-18 实测：8 条存量边全部对不上当前 8 个列名）。
- **不返回**邮箱、令牌等敏感身份字段。
- `claimedBy` 由 `identity-claims.json` 与 `persons.json` 关联派生。
- `confluence` 分组来自**账号级** `confluence-accounts.json`（ADR-0010），每条记录**至少满足一项**：在需求表格被 @、在会议纪要 `Agenda` 段被 @、或是页面版本作者（ADR-0011 起 `metrics` 含 `edits`，三者可同时为 0）；`github` 的 `metrics` 取自 `github-accounts.json` 的 `github` 基线快照（采集器写入，读路径不消费；无采集记录时缺失）。
- `orgId` / `orgSource` 恒为**采集口径**（「采集器看到了什么」），**不随认领变化**；Confluence 的对外展示口径仍为 `effectiveOrgId`（ADR-0010，见 5.3.16），两者用途不同、互不替代。前端以此做认领前的归属冲突比对（ADR-0014）。
- 组织档案（`organizations.json`）缺失 / 损坏时**降级**：`orgName` 一律为 `null`（`orgId` 照常返回）并在 `warnings` 中说明。
- 任一**来源文件**（`github-accounts.json` / `confluence-accounts.json`）缺失或为空时**降级为空数组**并在 `warnings` 中说明，**不阻断**整个接口。

**失败场景**：`50001`（`persons.json` 或 `identity-claims.json` 缺失/损坏）。

#### 5.3.12 `GET /api/identity/claims`

**用途**：认领边全量列表，供前端做「账号 → 自然人」关联与冲突提示。

**请求参数**：无。

**响应 `data`**：`IdentityClaim[]`（见 3.10），按 `createdAt` 升序、原样返回（不聚合、不去重）。

**失败场景**：`50001`（`identity-claims.json` 缺失/损坏）。

#### 5.3.13 `GET /api/identity/org-roster`

**用途**：组织 ↔ 开发者模式的组织列表与花名册。**派生、不落盘**。

**请求参数**：无。

**响应 `data`**：

```json
{
  "code": 0,
  "message": "ok",
  "data": {
    "organizations": [
      {
        "organization": { "orgId": "huawei", "name": "Huawei", "logoUrl": "/logos/huawei.png", "homepageUrl": "https://www.huawei.com", "type": "tsc", "tags": [] },
        "memberCount": 3,
        "members": [{ "personId": "zhang-san", "displayName": "张三" }]
      }
    ],
    "unassigned": [{ "personId": "casey-cain", "displayName": "Casey Cain" }],
    "updatedAt": "2026-09-27T09:00:00Z"
  }
}
```

`OrgRosterEntry`：

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `organization` | `Organization` | 组织档案（见 3.1），**只读直读** `organizations.json` |
| `memberCount` | number | 归属该组织的自然人数（派生自 `Person.orgId`） |
| `members` | `PersonRef[]` | 成员清单，按 `displayName` 升序 |

`PersonRef` = `Pick<Person, 'personId' | 'displayName' | 'avatarUrl'>`。

**口径声明**：

- 组织清单**只读**取自 `organizations.json`；本期**不提供**组织写接口。
- 排除伪组织 `unattributed`（`type = 'individual'`），因此 **`organizations[].memberCount` 之和 + `unassigned.length` = 自然人总数**（可自检）。
- 归属写入的**唯一入口**是 `PATCH /api/identity/persons/:personId { orgId }`（见 5.3.14）；组织档案上**不存**成员清单，避免两份真相。
- `unassigned` = `orgId` 为 `null` 的自然人。

**失败场景**：`50001`（`persons.json` 或 `organizations.json` 缺失/损坏）。

#### 5.3.14 写接口（`/api/identity/*`）

**通用约定**：

| 项 | 约定 |
| --- | --- |
| 鉴权 | 请求头 `X-Admin-Token: <令牌>`，与 `ADMIN_TOKEN` 环境变量**定长比较**；缺失 → `40101`，不匹配 → `40102`，服务端未配置 → `40301` |
| 请求体 | `application/json`；字段须在 DTO 中完整声明，未知字段 → `40001` |
| 响应 | 成功统一返回受影响实体的最新形态（不裸返回 `null`） |
| 日志 | 认领 / 解除 / 删除 / 归属变更记 `log` 级并带 `personId`、`source`、`accountKey`、`orgId`；**令牌与邮箱不得入日志** |
| 缓存 | `Cache-Control: no-store` |

**① `POST /api/identity/persons`** —— 新建自然人

请求体：

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `displayName` | string | ✅ | 展示名，1～64 字符（trim 后非空） |

- `personId` 由服务端从 `displayName` 生成 slug（小写、非字母数字转 `-`、去首尾 `-`）；**无法生成 ASCII slug 时退化为 `person`**，冲突时统一追加顺序号（`person-2`、`person-3`）。
- 响应 `data`：`Person`（见 3.9；不含 `claimCount`）。

**② `PATCH /api/identity/persons/:personId`** —— 重命名 / 调整归属

请求体（**至少提供一项**，否则 `40000`）：

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `displayName` | string | ❌ | 新展示名（1～64 字符） |
| `orgId` | string \| null | ❌ | 归属组织；`null` = 置为未归属 |

- `orgId` 非 `null` 时必须是 `organizations.json` 中存在的组织，且 `type !== 'individual'`；不存在 → `40401`，为伪组织 → `40004`。
- 响应 `data`：`Person`。

**③ `DELETE /api/identity/persons/:personId`** —— 物理删除（不可逆）

- **先删除该自然人的全部认领边、再删除自然人本体**；仅用于误建 / 候选池重复提取，记 `WARN` 日志。
- 响应 `data`：`{ personId, removedClaims }`（`removedClaims` = 一并解除的边数）。
- 目标不存在 → `40403`。

**④ `POST /api/identity/claims`** —— 认领来源账号

请求体：

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `personId` | string | ✅ | 目标自然人 |
| `source` | `'github' \| 'confluence'` | ✅ | 来源类型。⚠️ 例会（`meeting`）已移出认领范围（2026-12-18），**不再接受新建**：传 `meeting` → `40001`（存量 `meeting` 边已于 2026-12-19 清空，见 5.3.11 口径声明） |
| `accountKey` | string | ✅ | 来源内稳定标识 |
| `displayName` | string | ❌ | 展示名快照 |

- 目标自然人不存在 → `40403`。
- 同一 `source` + `accountKey` + `personId` 已存在 → `40901`（防止界面重复点击产生重复边）。
- **同一账号指向不同自然人**允许创建并记 `WARN`（前端显示冲突提示）。
- 响应 `data`：`IdentityClaim`（见 3.10）。

**⑤ `DELETE /api/identity/claims/:claimId`** —— 解除认领

- **物理删除该边**；账号自动回到候选池（未被任何边引用）。
- 边不存在 → `40404`。
- 响应 `data`：`{ claimId, personId, source, accountKey }`。

**跨文件顺序（重要）**：涉及 `persons.json` 与 `identity-claims.json` 的操作一律**先改边、后改点**。任一步失败时数据处于「人还在、边已解」的**可重试安全态**，不出现半成品。仅改归属（`orgId`）只写 `persons.json` 单文件，天然原子。

**失败场景汇总**：

| 场景 | 错误码 |
| --- | --- |
| 请求体字段缺失/超长/未知字段 | `40001` |
| 请求体未提供任何可改字段 | `40000` |
| `orgId` 指向伪组织 `unattributed` | `40004` |
| 缺少 `X-Admin-Token` | `40101` |
| `X-Admin-Token` 不匹配 | `40102` |
| 服务端未配置 `ADMIN_TOKEN`（写功能未启用） | `40301` |
| 组织不存在 | `40401` |
| 自然人不存在 | `40403` |
| 认领边不存在 | `40404` |
| 重复认领（同人同账号） | `40901` |
| 数据文件写入失败 | `50002` |

#### 5.3.15 审计流水 `data/.identity-audit.jsonl`

**定位**：**非契约**、接口不返回、不参与结构校验（先例同 `data/.sync-state.json`）。仅追加（append-only），不修改既有行。

**写入时机**：新建 / 重命名 / 归属变更 / 物理删除自然人；认领 / 解除认领。

**单行结构**（JSON Lines，每行一个对象）：

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `at` | string | ✅ | 操作时间（ISO 8601 UTC） |
| `action` | `'person.create' \| 'person.update' \| 'person.delete' \| 'claim.create' \| 'claim.delete'` | ✅ | 动作 |
| `personId` | string | ✅ | 涉及的自然人 |
| `claimId` | string | ❌ | 仅 `claim.*` |
| `source` | string | ❌ | 仅 `claim.*` |
| `accountKey` | string | ❌ | 仅 `claim.*` |
| `detail` | object | ❌ | 变更摘要，如 `{ "orgId": "huawei" }` |

> 审计**只记标识与结构变化**，**不得**写入令牌、邮箱等个人信息。写审计失败**不使主操作失败**（仅记 `WARN`），保证归属数据优先落盘。

---

#### 5.3.16 `GET /api/confluence-accounts`

**用途**：Confluence 维度的**账号级**贡献明细（ADR-0008），回答「谁在 Confluence 提交了需求 / 议题分享 / 编辑」，与组织维度接口（5.3.4）互补。直接调用方为社区活跃度页的 Confluence 视图账号榜（`useConfluenceAccounts` → `ConfluenceAccountRankCard`，见 02 §4.1）；其数据同时由 `CandidateService` 在服务端直接读取，供身份匹配控制台候选池取数（见 5.3.11）。**出参为生效口径**（ADR-0010）。

**请求参数**：与 `/api/wiki` 相同，唯 `sortBy` 可选值为 `requirements` / `topicShares` / `edits`（**v1.24 新增 `edits`**，ADR-0016——与首页组织卡「Confluence 贡献量」及该维度 top3 口径对齐；既有取值行为不变），默认 `requirements`；`order` 默认 `desc`；`limit` 1–200。前端账号榜当前仍为客户端 `edits` 排序（见 02 §4.1），不受本参数扩展影响。

**响应 `data`**：`ConfluenceAccount[]`，字段见 3.11，另附读时派生的 `effectiveOrgId`、`orgSource` 与**认领人 `claimedBy`**（`{ personId, displayName }[]`，ADR-0027，多认领全并、未认领为空数组）。仅返回采集器落盘的账号级事实——每条记录**至少满足一项**：在需求表格被 @、在会议纪要 `Agenda` 段被 @、或是页面版本作者（故 `requirements` / `topicShares` / `edits` 三者可同时有 0）。

```json
{
  "code": 0,
  "message": "ok",
  "data": [
    {
      "accountId": "5da66d619810cf0c3ce3a7ff",
      "displayName": "Yijun Yu",
      "orgId": null,
      "orgSource": "unattributed",
      "effectiveOrgId": "unattributed",
      "personId": null,
      "claimedBy": [],
      "confluence": { "requirements": 0, "topicShares": 0, "edits": 218 },
      "updatedAt": "2026-09-29T03:44:11.580Z"
    }
  ]
}
```

**默认排序**：按 `sortBy`（默认 `requirements`）**降序**，排序在服务端完成。

**校验规则**：`from` 晚于 `to` → `40002`；`orgIds` 含未知 ID 时**忽略该项并继续**（记 `WARN`），不整体报错。

> **口径说明**：
>
> - `orgIds` 命中规则：`effectiveOrgId` 为 `unattributed` 的未归属账号按伪组织参与筛选（与 5.3.8 同构）；筛选基于**生效归属**；
> - `from` / `to` 接受但**恒不过滤**（ADR-0018 决策 5）：账号级记录是累计计数、无时间维度可切，故本接口恒为**全量口径**，与 5.3.4 一致。⚠️ 这与 5.3.8（GitHub 侧个人排行，区间**生效**）不同——前端因此在 Confluence 视图**禁用**区间筛选器、并给 Confluence 个人榜卡标注「本榜为全历史累计」；
> - **不变式**：本接口 `requirements` / `topicShares` / `edits` 之和分别恒等于 `GET /api/wiki`（5.3.4）的组织级对应字段之和（含伪组织 `unattributed`）——`/api/wiki` 正是由本接口的同源账号级事实读时求和，可互相核对（ADR-0010）。

#### 5.3.17 `GET /api/repo-contributions` —— 仓库维度贡献

**语义**：按**仓库**并列展示 GitHub 贡献，与按组织并列（5.3.3）、按人并列（5.3.8）构成**同一批事件明细的三种视角**。⚠️ **不落盘、不新增数据文件**：结果完全由 `github-events.json`（3.12，唯一原子事实）读时聚合（`common/github-event-derivation.ts` → `JsonRepoContributionProvider`），无对应的采集器产物。

**请求参数（Query）**：

| 参数 | 类型 | 必填 | 默认 | 说明 |
| --- | --- | --- | --- | --- |
| `sortBy` | `'pullRequests' \| 'commits' \| 'issues' \| 'linesChanged' \| 'contributors' \| 'orgs'` | 否 | `commits` | 排序字段（前四项在 `github` 下，后两项在顶层） |
| `order` | `'asc' \| 'desc'` | 否 | `desc` | 排序方向 |
| `limit` | number | 否 | — | 取前 N 个仓库（1～200） |
| `orgIds` | string（逗号分隔） | 否 | — | **组织组合筛选**（任意组织子集，缺省 / 空 ≡ 全选）：按**生效归属**把事件收窄到所选组织的账号后再聚合，故**行与行指标都只含这些组织的贡献**；选中单个组织时「合计（当前视图）」≡ 该组织在 5.3.3 的四项合计 |
| `from` | string (ISO 8601 **时刻**) | 否 | — | **区间下界（含）**；语义同 5.3.3（半开区间、缺省 ≡ 全量口径，ADR-0018）。⚠️ 本端点**必须**跟随区间：与 5.3.3 / 5.3.8 同源于事件，只让两段切片会让「组织级 ≡ 账号级 ≡ 仓库级求和」在同一页面上对不上 |
| `to` | string (ISO 8601 **时刻**) | 否 | — | **区间上界（不含）**；同上。筛选后无事件的仓库**整行不出现**（前端据此把已勾选但失效的仓库保留为候选并标注「当前筛选内无活动」，见 02 §4.1） |

> ⚠️ **刻意不接受 `repoIds`**：选仓库只是「挑哪几行看」，筛选交给前端客户端过滤即可；这与 5.3.3 / 5.3.8 不同（那两处的 `repoIds` 会**重算**数值）。将来若需要「某仓库集合内的合计」，应新增端点或走 5.3.3，而不是给本端点加筛选——否则行指标会随仓库筛选自我矛盾。
>
> ⚠️ **`orgIds` 生效（v1.41 修正）**：它与区间一样是**口径**而非「挑行」——只按 `orgs` 是否含某组织过滤行而不筛事件，会让行指标仍含其他组织在同一仓库的贡献，选中单个组织时「合计（当前视图）」仍是全部组织的量。实现上先按生效归属解析出所选组织的账号，再把事件收窄到这些账号重新派生（`JsonRepoContributionProvider`），使「所选组织级合计 ≡ 所选组织的仓库级求和」成立。

**响应 `data`**：`RepoContribution[]`（`contract/entities.ts`；**出参实体，不落盘**）：

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `repoId` | string | 仓库全名 `owner/repo`（即事件的 `repository`）。⚠️ 它是**仓库名**而非档案 slug，与组织 / 自然人的 `orgId` / `personId` 命名不同源，前端不要拿它去查组织档案 |
| `github` | object | 该仓库的量：`pullRequests`（已合并 PR 数）/ `commits`（PR 内提交数合计）/ `issues` / `linesChanged`（口径同 3.2）。类型是 `Omit<GithubMetrics, 'repos'>`——**不含 `repos`**（仓库维度自身就是去重单位，恒为 1 没有意义），也**不含 `repoIds`**（账号级专有，见 3.7） |
| `contributors` | number | **人物口径**贡献者数：该仓库出现过的去重 login 数，**排除机器账号**（`isBotAccount`，同 5.3.8）；`author === null`（已注销账号）的事件不进人物口径 |
| `orgs` | number | 参与组织数：该仓库贡献者按**生效归属 `effectiveOrgId`** 去重（含伪组织 `unattributed`） |
| `updatedAt` | string | 取**事件文件**时间戳（`github-events.json` 的 `updatedAt`），逐行相同 |

**排序与截断**：默认 `commits` 降序，**同值按 `repoId` 字典序升序**（稳定 tie-break，避免同分仓库在两次请求间乱序）；`limit` 在排序后截断。⚠️ 排序与截断都在 **Provider** 内完成（字段跨 `github.*` 与顶层 `contributors` / `orgs`，`ActivityService` 的通用排序不适用），与 5.3.3 / 5.3.8「Service 排序」不同。

> **口径与不变量**：
>
> - **三段同源**：`Σ 仓库四项 ≡ Σ 组织四项（5.3.3）≡ Σ 账号四项（5.3.8，含 bot）`——同一个 `deriveGithubFromEvents` 单点定义，可互相核对；⚠️ 带 `orgIds` 时等式收窄为「**所选组织子集**的仓库四项合计 ≡ 同一子集的组织四项合计」（是全量等式的子集形式，不是全组织合计）；
> - **口径混合**（与组织级一致）：四项计数**含 bot**；`contributors` 是**人物口径**（排除 bot）；`orgs` 按生效归属去重（bot 的量计入其归属桶）；
> - **认领 / 解除 / 改 `Person.orgId` 后下一个请求即生效**（`JsonRepository` 按 mtime 失效缓存）：`orgs` / `contributors` 随之变化，而四项量不受归属影响；
> - 派生过程中的归属告警（如认领边指向不存在的自然人）按 `WARN` 记日志，不阻断响应。

**校验规则**：`from` 晚于 `to` → `40002`（`TimeRangeQueryDto.assertRange()`）；`sortBy` / `order` 非白名单值、`limit` 非整数或超出 1～200 → `40000`（`class-validator`）。

**失败场景**：`50001` —— **`github-events.json`** 缺失 / 结构损坏，或 `github-accounts.json` / `identity-claims.json` / `persons.json` 任一不可读（本端点同样注入账号档案仓库，用于姓名 / 头像展示与 bot 判定；档案缺失时由事件 `author` 快照兜底合成）。⚠️ 首次 `collect:github:full` 之前**必然** `50001`；且事件文件是**整文件级** fail-fast（一条坏事件即全文件不可读，见 3.12），故本端点与 5.3.1 首页汇总、5.3.2 组织列表、5.3.3、5.3.8 **同生共死**。前端按失败卡渲染（见 02 文档）。

#### 5.3.18 `GET /api/repo-releases` —— 组件版本发布

**语义**：版本发布页（`/releases`，ADR-0019）的唯一数据源。汇总采集范围内各 GitHub 仓库的 **Release 发布情况**：每个组件的最新版本 / 累计次数 / 最近发布时间 + 该组件**全部版本历史**（ADR-0024，明细表行内展开的取数面）+ 全社区口径（有 Release 组件占比、近 90 天次数、最近一次发布、平均发布周期）。⚠️ **不落盘、不新增派生文件**：结果完全由 `github-releases.json`（3.13 / 3.14）读时派生（`JsonRepoReleaseProvider`）。

**请求参数（Query）**：无（页面无筛选需求；排序 / 搜索由前端在已获取数据上本地完成，同 5.1「排序」约定）。

**响应 `data`**：`RepoReleasesData`（`contract/entities.ts`；字段逐一见 3.15）：

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `repos` | `RepoReleaseSummary[]` | 仅含**有 Release** 的组件（`releaseCount > 0`），按 `latest.publishedAt` 倒序（同值 `repoId` 升序）；每条含 `releases`（该组件全部版本历史，恒按 `publishedAt` 倒序，ADR-0024）。页面「组件发布明细」表只消费它 |
| `totalInScope` | number | 采集范围内仓库总数 |
| `reposWithoutReleases` | `string[]` | 无 Release 的仓库（升序）——页面表尾声明行（「其余 N 个仓库暂无 Release：…」）数据 |
| `recent90dCount` | number | 近 90 天发布次数（「自今起 N 天」同口径） |
| `latestRelease` | object \| null | 最近一次发布（全社区无 Release 时为 `null`，卡片回落「暂无发布」） |
| `avgDaysBetweenReleases` | number \| null | 平均发布周期（天，1 位小数）：各组件内部发布间隔均值、再按**组件等权**平均 |
| `updatedAt` | string | 数据文件信封的 `updatedAt` |

> **口径说明**：
>
> - 「最新版本」按 `publishedAt` **最新**取，**不按 tag 名字符串排序**（跨仓库命名不规范，semver 排序不可靠）；tag 原样展示；
> - 版本历史 `releases` 恒按 `publishedAt` **倒序**（最新在前），与 `latest` / `releaseCount` 同一次排序派生（`latest ≡ releases[0]`、`releaseCount ≡ releases.length`，ADR-0024）；prerelease 不标注（落盘无该字段，ADR-0024 决策 5）；
> - 「距今天数 / 天前」由前端按服务器下发的 `publishedAt` 以整日口径现算（与 `daysUntil` 同思路）；
> - 仅统计 **非 draft** Release（draft 采集期即过滤）；prerelease 不剔除（GitHub 语义上是正式发布的预发版本，次数照计）；
> - 平均发布周期需某组件 ≥2 次发布才可计算，否则该组件不参与平均、全社区无合格组件时为 `null`。

**校验规则**：无入参，无 `40000` / `40002` 场景。

**失败场景**：`50001` —— **`github-releases.json`** 缺失 / 结构损坏（`JsonFileEnvelope` / `isGithubReleasesFileData` fail-fast，见 3.13）。⚠️ 首次 `collect:github:full` 之前**必然** `50001`（启动自检只 WARN 不阻断，同 `github-events.json`）；文件为**整文件级**校验，一条非法记录即全接口失败。前端按失败卡渲染（见 02 文档）。

#### 5.3.19 `GET /api/person-contributions` —— 自然人跨来源统一画像

**语义**：个人模式（ADR-0020）的核心端点。把**一个自然人**名下的 GitHub 账号（认领边，many-to-many 全并）与 Confluence 账号合并成**一张画像**：GitHub 四项聚合 + 仓库 `repoIds` **并集**（非求和）+ 按仓库分解 + Confluence 三项（恒全历史）+ 名下账号逐个分解。⚠️ **全部数字读时派生、服务端口径唯一**（`PersonInsightService`），前端只展示、不重算；`from` / `to` 接受但**不切片任何字段**（Confluence 无时间维度，GitHub 画像恒全历史——区间只作用于 5.3.20 事件明细，避免同页两套口径，ADR-0020 决策 6）。

**请求参数（Query）**：

| 参数 | 类型 | 必填 | 默认 | 说明 |
| --- | --- | --- | --- | --- |
| `personId` | string | ✅ | — | 自然人 id（`persons.json`） |
| `from` | string (ISO 8601 时刻) | 否 | — | **接受但恒不过滤**（前向兼容占位；区间语义只存在于 5.3.20） |
| `to` | string (ISO 8601 时刻) | 否 | — | 同上 |

**响应 `data`**：`PersonContributionsData`（`contract/entities.ts`；出参实体，不落盘）：

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `person` | `Person` | 自然人档案原样（3.9） |
| `orgName` | string \| null | 生效组织名；未归属（伪组织 `unattributed`）时为 `null` |
| `effectiveOrgId` | string | 读时派生：`person.orgId ?? 'unattributed'` |
| `orgSource` | `'person' \| 'account'` | 归属口径来源：档案直取 / 档案未填组织按名下账号生效归属回落 |
| `github.metrics` | `GithubMetrics` | 名下账号四项求和（**含 bot**）+ `repos` = `repoIds` 并集大小 |
| `github.repoIds` | string[] | 名下账号 `repoIds` 的**并集**（升序）；同一仓库多人协作不重复计 |
| `github.repoBreakdown` | `PersonRepoBreakdownItem[]` | 按仓库拆分（`github` 为 `Omit<GithubMetrics,'repos'>`），按 `commits` 降序；**合计恒等于 `metrics`** |
| `github.updatedAt` | string \| null | 事件文件时间戳；名下无 GitHub 事件时为 `null` |
| `confluence.metrics` | `ConfluenceMetrics` | 名下账号三项求和（恒全历史） |
| `confluence.updatedAt` | string \| null | 名下账号档案的最新 `updatedAt`；无 Confluence 账号时为 `null` |
| `accounts` | `PersonAccountItem[]` | 名下账号逐个分解（GitHub / Confluence 可判别 union）：键、展示名、生效归属（含 `orgSource`）、bot 标记、各自来源的指标；GitHub 条目带 `repoIds` |

> **口径与不变量**：
>
> - **求和恒等**：`accounts` 中 GitHub 条目四项之和 ≡ `github.metrics` 四项（不含 `repos`——那是并集）；Confluence 同理；
> - 认领 many-to-many：一个账号可属多个自然人，其量在每个自然人下**全额计入**（不做分数拆分），端到端不做跨人物去重；
> - **认领 / 解除 / 改 `Person.orgId` 后下一个请求即生效**（`JsonRepository` 按 mtime 失效缓存），与 5.3.8 同；
> - bot 计数保留在合计里（账号条目以 `isBot` 标注），与 5.3.8 决策 11 同构。

**校验规则**：`from` 晚于 `to` → `40002`；`personId` 缺失 / 超长 → `40000`。

**失败场景**：`40403`（`PERSON_NOT_FOUND`）——自然人不存在；`50001` —— `persons.json` / `identity-claims.json` / `github-accounts.json` / `confluence-accounts.json` / `organizations.json`（解析组织名）/ `github-events.json`（GitHub 聚合）任一缺失或结构损坏。⚠️ 首次 `collect:github:full` 前 GitHub 段必然 `50001`。

#### 5.3.20 `GET /api/person-github-events` —— GitHub 事件明细下钻

**语义**：个人模式的 GitHub 明细层：自然人模式下取**名下账号（含多认领全部边）事件的并集**，账号模式下取**单账号**事件；半开区间 `[from, to)` 切片（ADR-0018 口径），按 `timestamp` 倒序，`limit` 截断并显式 `truncated` 标记。事件 `url` 为**读时派生**（PR → `…/pull/{n}`、Issue → `…/issues/{n}`），前端不再拼链。

**请求参数（Query）**：

| 参数 | 类型 | 必填 | 默认 | 说明 |
| --- | --- | --- | --- | --- |
| `personId` | string | 否 | — | 自然人 id；与 `account` **二选一**（都传 / 都不传 → `40001`） |
| `account` | string | 否 | — | 单账号键：GitHub **login 或 githubId 字符串**双键（账号档案与事件作者两条路径都能命中） |
| `from` | string (ISO 8601 时刻) | 否 | — | 下界（含）；缺省 ≡ 全量 |
| `to` | string (ISO 8601 时刻) | 否 | — | 上界（不含） |
| `limit` | number | 否 | `500` | 返回条数上限（1～1000）；命中超过上限 → `truncated=true` |

**响应 `data`**：`PersonGithubEventsData`：`events: PersonGithubEventItem[]`（3.12 条目 + 读时派生 `url`）、`total`（区间命中总数，含被截断部分）、`truncated`、`updatedAt`（事件文件时间戳）、`summary`（区间内命中事件的**合计总量**——`pullRequests` / `issues` / `commits`（`commitCount` 求和）/ `linesChanged` 求和；**对全部 matched 聚合、不受 `limit` 截断影响**，供账号下钻的事件表上方展示「总体信息」）。事件键沿用 3.12 的 `repository#number`；**多认领**账号（认领边 >1）以**首条边**归属人物口径并打 WARN（同 5.3.8 派生族规则）。

**校验规则**：`personId` / `account` 二选一违例 → `40001`；`from` 晚于 `to` → `40002`；`limit` 非整数或越界 → `40000`。

**失败场景**：`40403` —— `personId` 不存在；`50001` —— `github-events.json`（整文件 fail-fast）或 `persons.json` / `identity-claims.json` / `github-accounts.json` 任一不可读。账号模式下账号本身不存在**不是错误**：返回空 `events` + `total=0`（账号层不是可寻址实体，同 5.3.8 的空档语义）。

#### 5.3.21 `GET /api/person-confluence-requirements` —— Confluence 需求级事实明细

**语义**：个人模式的 Confluence 明细层（ADR-0021 事实文件的唯一读路径）：自然人 / 单账号名下的**需求行事实**（谁在哪页哪行作为联系人被提及）。**恒全历史**——需求行没有内在日期（页级 `createdDate` 整页共享，挂到行上会误导），故不接受 `from` / `to`；`release` 解析不到的事实**照常给出**、该列显式「—」。

**请求参数（Query）**：`personId` / `account`（Confluence `accountId`）**二选一**（同上，`40001`）；无区间参数。

**响应 `data`**：`PersonConfluenceRequirementsData`：`requirements: PersonConfluenceRequirementItem[]`（3.16 条目 + `displayName`（账号档案展示名）+ 读时派生 `url` = `{confluence.baseUrl}/wiki/pages/viewpage.action?pageId={pageId}`，baseUrl 未配置时为**空串**、前端退化为纯文本）、`total`、`updatedAt`（**文件缺失时为 `null`**——「待采集」态，非错误）、`summary`（名下/指定账号的 **wiki 三项合计**——需求/议题分享/编辑量，恒全历史；账号下钻时作为需求表上方的「基本信息」，自然人模式 ≡ 名下账号求和、与 5.3.19 画像口径一致）。排序：`pageId → rowIndex → accountId`。

**校验规则**：`personId` / `account` 二选一违例 → `40001`。

**失败场景**：`40403` —— `personId` 不存在；`confluence-requirements.json` **缺失 → 不报错**：降级为空数组 + `updatedAt=null`（前端渲染「待采集」空态，提示运行 `collect:wiki`）；文件**存在但结构非法** → `50001`（真故障，不降档）。`confluence-accounts.json` / `persons.json` / `identity-claims.json` 不可读 → `50001`。

#### 5.3.22 `GET /api/person-candidates` —— 个人模式候选池

**语义**：个人模式选择器的数据源。返回**有任一来源贡献**的自然人（`github` / `confluence` 布尔标记）+ **全部**来源账号（含未认领与多认领；认领关系 many-to-many 全列）。候选集与区间无关（GitHub 侧按全历史判定）。

**请求参数**：无。

**响应 `data`**：`PersonCandidatesData`：`updatedAt`（各来源文件时间戳的最大值）、`persons: PersonCandidateItem[]`（`personId` / `displayName` / `avatarUrl` / `orgId` / `orgName` / `github` / `confluence`）、`githubAccounts` / `confluenceAccounts: PersonAccountCandidateItem[]`（`source` / `accountKey` / `displayName` / `avatarUrl` / `isBot` / `effectiveOrgId` / `orgName` / `persons: { personId, displayName }[]`）。

> ⚠️ **GitHub 认领键是 `githubId`，候选视图按 `login` 键控**：服务读时构建 `githubId → login` 映射（账号档案为主、事件作者兜底）把认领边翻回登录名，两边对不上（档案缺失且事件无该作者）时该认领边**静默不展示**——与 5.3.8 的多认领 WARN 不同，这里是候选视图的最佳努力展示，不影响画像端点的计数口径。

**失败场景**：`50001` —— `persons.json` / `identity-claims.json` / `github-accounts.json` / `confluence-accounts.json` / `github-events.json`（GitHub 侧候选判定）/ `organizations.json`（组织名解析）任一不可读。

#### 5.3.23 `GET /api/person-rank` —— 自然人跨来源排行榜（ADR-0025）

**语义**：个人模式顶部排行榜的数据面（自然人维度，跨 GitHub + Confluence）。返回**全量自然人指标矩阵**，排序与 Top20 截断由前端按所选指标完成（与 5.3.8 组织视角个人榜同形态：契约给矩阵，前端排序切片）。入榜主体**只限自然人**：名下已认领账号的贡献全并求和；**未认领账号的贡献不归属任何自然人、不进榜**；bot 账号事件不计入（人物口径）。多认领账号按认领边首条归集并打 WARN（同 5.3.19 画像口径）。

**请求参数（Query）**：

| 参数 | 类型 | 必填 | 默认 | 说明 |
| --- | --- | --- | --- | --- |
| `from` | string (ISO 8601 时刻) | 否 | — | 下界（含）；**只作用于 GitHub 四项**，缺省 ≡ 全量 |
| `to` | string (ISO 8601 时刻) | 否 | — | 上界（不含）；同上 |

**响应 `data`**：`PersonRankData`：`rank: PersonRankItem[]`（`personId` / `displayName` / `avatarUrl` / `effectiveOrgId` / `orgName` / `github`（**五项**，ADR-0027 起含 `repos`）/ `confluence`（三项恒全历史））、`updatedAt`（各来源文件时间戳的最大值）。服务端默认序：commits 降序 + requirements 降序 + personId 升序（前端按所选指标会重排，服务端序仅保证确定性）。只列「有任一来源贡献」的自然人。

> **`github.repos`（ADR-0027）**：口径与 5.3.19 画像一致 = 名下账号 `repoIds` 的**并集**大小（绝不相加）。此前该行 `github` 为 `Omit<GithubMetrics, 'repos'>`（不含 `repos`），「参与仓库」的名次因此无法在前端算出；本次为**契约追加**，向后兼容。

**校验规则**：`from` 晚于 `to` → `40002`。

**失败场景**：`50001` —— `github-events.json`（整文件 fail-fast）/ `github-accounts.json` / `confluence-accounts.json` / `identity-claims.json` / `persons.json` / `organizations.json`（组织名解析）任一不可读。与 5.3.19 同生共死（同一派生装配）；前端按失败卡渲染。

---

#### 5.3.24 `GET /api/contributions/daily` —— 日粒度贡献序列（首页「今日脉冲」）

**语义**：把 GitHub 事件原子事实按**日**分桶，供首页回答「今天有没有人在写代码」。由 `github-events.json` **读时派生**、不落盘；口径与组织级 / 仓库级**同源**（作者缺失的事件整体跳过 = 人物口径；bot 的量照常计入），因此**所有日期求和 ≡ 同区间同筛选下的组织级合计**（实测全量 3,801，与 5.3.5 的 `totals.commits` 一致）。

**请求参数（Query）**：

| 参数 | 类型 | 必填 | 默认 | 说明 |
| --- | --- | --- | --- | --- |
| `orgIds` | string[] | 否 | — | 按**生效归属**收窄（与 5.3.3 同口径）；缺省 ≡ 不按组织收窄 |
| `repoIds` | string[] | 否 | — | 按仓库全名收窄。⚠️ 与 5.3.17 的「不收窄、只挑行」不同：本端点是聚合口径，收窄后才能让「今日」与所选仓库一致 |
| `from` | string (ISO 8601 时刻) | 否 | — | 下界（含），半开区间 `from <= timestamp < to`（ADR-0018）；缺省 ≡ 全量 |
| `to` | string (ISO 8601 时刻) | 否 | — | 上界（不含）；同上 |
| `tzOffsetMinutes` | number | 否 | `0` | **日界偏移（分钟，东为正）**。后端**不做时区解析**（ADR-0018 决策），只按该偏移做一次加法再取日期部分；前端按 Asia/Shanghai 传 `480`，缺省 `0` ≡ UTC |

**响应 `data`**：`DailyContributionsData`

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `days` | `DailyContributionBucket[]` | 只含**有事件**的日期，按 `date` 升序；无事件的日期**不补 0**（窗口由调用方决定，补 0 是前端的事） |
| `days[].date` | string | `YYYY-MM-DD`，按 `tzOffsetMinutes` 切日 |
| `days[].pullRequests` / `commits` / `issues` / `linesChanged` | number | 当日四项；`commits` = 当日已合并 PR 内提交总数，`linesChanged` = 当日新增 + 删除行数 |
| `totals` | object | 区间内四项合计（≡ `days` 求和） |
| `updatedAt` | string | `github-events.json` 信封 `updatedAt`——**「截至哪一刻的采集结果」**。⚠️ 消费方必须把它与数字成对展示：本端点不是实时流，采集停则数字停 |

**校验规则**：`from` 晚于 `to` → `40002`；`tzOffsetMinutes` 超出 `[-720, 840]` → `40001`。

**失败场景**：`50001` —— `github-events.json` 缺失 / 结构损坏（整文件 fail-fast），或按 `orgIds` 收窄时 `github-accounts.json` / `identity-claims.json` / `persons.json` 任一不可读。与 5.3.3 / 5.3.17 同生共死；前端按「整条隐藏」降级（首页不因它整页失败）。

**实现**：`providers/ports/daily-contribution.port.ts` + `providers/json/json-daily-contribution.provider.ts`（`DAILY_CONTRIBUTION_PORT`），`ActivityController` 路由 + `ActivityService.listDailyContributions`（只做 `assertRange` 与转发）。出参类型定义在端口文件内（未并入 `contract/entities.ts`，以免与并行改动冲突）；前端镜像在 `apps/web/src/types/daily-contribution.ts`。

#### 5.3.24 `GET /api/code-lines` —— 代码行数静态快照

**语义**：读取 `data/code-lines.json`（固定 commit 的快照），返回仓库维度的「非测试物理行 + 测试物理行 = 总行数」与占比。口径定义见 [13-code-lines-metric.md](./13-code-lines-metric.md)；**与 `linesChanged`（PR churn）不可相加/互换**。

**请求参数**：无。快照由采集脚本按 `snapshotAt` 冻结，接口不做区间切片。

**响应 `data`**：`CodeLinesData`

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `snapshotAt` | string (ISO 8601) | 快照时间；同一文件内所有仓库共用 |
| `repos[].repoId` | string | 仓库全名 `owner/repo` |
| `repos[].commit` | string | 快照提交 SHA |
| `repos[].nonTestLines` | number | 非测试物理行 |
| `repos[].testLines` | number | 测试物理行（`test/`、`tests/` 下的代码语言文件） |
| `repos[].totalLines` | number | 总物理行 = `nonTestLines + testLines` |
| `repos[].files` | number | 参与统计的文件数 |
| `repos[].authors` | `CodeLinesAuthor[]` | blame 作者归属（`Σ lines === totalLines`） |
| `repos[].share` | number | `totalLines / totals.totalLines`（0~1，读时派生） |
| `repos` 排序 | — | `totalLines` 降序，并列按 `repoId` 升序 |
| `totals` | `{ nonTestLines, testLines, totalLines }` | 全社区合计（三条均等于各仓库求和） |
| `byOrg` | `{ orgId, lines }[]` | **组织维度**（读时派生，lines 降序）：blame 作者 → 账号 → 认领边 → `Person.orgId` → 回落账号采集口径 `orgId` → 回落 `emailDomains` → `unattributed`；恒有 `Σ lines === totals.totalLines` |
| `updatedAt` | string | `code-lines.json` 信封 `updatedAt`（采集落盘时刻） |

**恒等式**（落盘校验器 + `code-lines:check` 双重断言）：

- 每仓库 `totalLines === nonTestLines + testLines`；
- 每仓库 `Σ authors[].lines === totalLines`（blame 归属完整）；
- `Σrepos.totalLines === totals.totalLines`；
- `ΣbyOrg.lines === totals.totalLines`（读时派生层保证：每个作者必落到唯一组织）；
- `Σrepos.share === 1`（浮点求和仅作参考，前端按行 `share` 展示）。

**失败场景**：`50001` —— `code-lines.json` 缺失 / 结构损坏（fail-fast）。首次采集前属预期状态，启动自检只 WARN；前端卡片显示「待采集」空态。

**实现**：`repositories/repository.tokens.ts` 的 `CODE_LINES_REPOSITORY`；`providers/ports/code-lines.port.ts` + `providers/json/json-code-lines.provider.ts`（`CODE_LINES_PORT`）；`modules/code-lines/code-lines.controller.ts` / `code-lines.service.ts`；采集脚本 `apps/api/scripts/collect-code-lines.mjs`（`npm run collect:code-lines`），自检 `npm run code-lines:check`。

---

## 6. 契约治理

### 6.1 变更流程

1. 先在本文档修改字段定义与接口描述；
2. 同步更新 `apps/api` 中的 DTO/端口接口与 `apps/web` 中的 `types/`；
3. 更新 `data/*.json` 种子数据（如需）；
4. **同步其余文档**：本文档是契约的唯一真相，但不是唯一*提到*该契约的地方。凡改动**枚举取值**、**对外术语**或**指标口径**，必须按 §6.1.1 逐处核对；
5. 若为不兼容变更，提升对应文件的 `schemaVersion`，并在 `README.md` §8 版本表登记。

#### 6.1.1 跨文档同步矩阵

| 改动类型 | 必须同步的位置 |
| --- | --- |
| **枚举取值**（如 `Organization.type`） | 本文档 §3 字段表 + §5 对应接口参数 + §6.2；`apps/api/src/contract/entities.ts` **与** `apps/web/src/types/contract.ts`（两侧必须逐字对齐）；`apps/api/src/repositories/validators.ts` 的 `ORGANIZATION_TYPES`（漏改 → 启动期 fail-fast）；`list-organizations-query.dto.ts` 的 `@IsIn`（漏改 → 筛选 400）；`apps/web/src/components/ui/Badge.tsx` 的 `TYPE_LABEL`（`Record<枚举, …>` 全覆盖映射，漏改 → TS 编译失败；v1.23 及以前另有第二处映射 `TYPE_WEIGHT`，v1.24 随 ADR-0016 删除，类型不再参与排序）；`03` 的 TS 接口拷贝（含 `HomeSummary` 等口径注释）；`01` 的目录树类别列举；`07` §3.1 类型表 + §1.1/§2 各指标的归类与分布；`README` §5 术语表；**前端页面口径文案**（如 `HomePage.tsx` 的 `def` 提示，用户可见）。逐项清单见 §3.1 `type` 行 |
| **对外术语**（如「独立开发者」） | `README` §5 术语表（术语的唯一来源）；`01`/`02`/`03`/`07` 正文；前端页面文案（含卡片 `label` 与 `hint`、口径说明区）；`apps/api/scripts/fixtures/seed-data/*.json` 的 `tags` 与描述文案 |
| **指标口径**（如 `partnerCount`） | 本文档 §3.4 / §3.6；`07` §2 对应指标小节；`README` §5 术语表；前端 `HomePage.tsx` 口径说明区 |
| **归属口径**（`orgId` → `effectiveOrgId`，ADR-0010 / ADR-0017） | 本文档 §3.2 / §3.7 / §5.3.2 / §5.3.3 / §5.3.8 / §6.2；`common/effective-org.ts`（**唯一实现**，两平台共用）；`apps/web/src/types/contract.ts` 的 `GithubOrgSource` / `ConfluenceOrgSource` / `ContributorContributionView`（手写镜像，编译器不报错，必须人工对齐）；前端判据与文案（`ContributorRankCard.tsx` 的独立开发者判据、`HomePage.tsx` / `OrganizationWall.tsx` 的口径说明）；`02` §3/§4；`07` §2.1/§2.2/§3；`README` §5 术语表 |
| **时间口径**（`from` / `to` 语义、区间 vs 全量，ADR-0018） | 本文档 §5.3.3（区间契约的**唯一详述处**）+ §5.3.4 / §5.3.5 / §5.3.8 / §5.3.16 / §5.3.17 各自的 from/to 行与口径说明 + §6.2；`common/time-range.ts`（日界与半开判定）+ `common/github-event-derivation.ts` 的 `filterEventsByRange`（**唯一谓词**，任何按时间筛事件的新代码必须调它）；三个 GitHub provider（切片位置）；Confluence 两个 provider 与 `confluence-account.port.ts` / `wiki.port.ts`（**恒不过滤**的契约注释）；`activity-query.dto.ts`（`assertRange` 与注释）；前端 `lib/format.ts`（`rangeStartInstant` / `rangeEndInstant`，日界 `+08:00`）+ `ActivityFilters.tsx`（预设与禁用态）+ `ActivityPage.tsx`（GitHub / Confluence 参数分离）+ `ActivityTable.tsx`（「全历史」角标）；`02` §3.2 / §4.1 / §4.2 / §4.3 / §8.2（首页恒累计、筛选器与预设、区间行为表、参数分流）；`03` §端口设计（切片位置）+ §12（测试重点用例）；`05` §3.3（Confluence 无时间维度的遗留债）+ §5.4（自检场景 [8] / [7]）；`06` #2（快照比对只在全量口径下成立）/ #5（v2 迁移的 fail-fast 面）/ #6（两套口径混排）；`07` §1.2 A6 + §2.2 A1 / A2 / A3 / A5 / A6 / A7 / A9 + §2.3 P9 + §4 待办；`CONTEXT.md` `## Language`（时间口径 / 全量口径 / 区间口径 / 事件时间戳 / 默认区间）；`README` §5 术语表 + §6 决策速查 + §9 v1.28。⚠️ **两个自检脚本各管一半**：`identity-check` 场景 7 管区间口径下的恒等式，`collector-check` 场景 8 管缺时间戳整条拒绝；而 `collector-check` 的 **D1 恒等式比对只在全量口径下成立**（基线快照不带区间），改区间语义时不要拿它当区间回归 |
| **落盘结构变更**（增删字段 / 提升 `schemaVersion`） | `entities.ts`（落盘类型）+ `validators.ts`（结构校验）+ `repositories.module.ts`（期望版本）+ `data/*.json`（信封，⚠️ 自 2026-12-16 起**只存在于部署机**，`data/` 不入 git，见 `10` §2；升版须在部署机执行迁移 / 重采，pull 带不过去）+ `apps/api/scripts/fixtures/seed-data/*.json`（离线自检合成种子）**五处同批原子切换**；采集器写路径（若该字段不再落盘，须同时摘掉注入与导入）；本文档 §1.1 版本表 + §3 + §4；`07` §2/§3；`README` §9 版本记录。⚠️ **事件明细 `github-events.json` 另有两条硬要求**：① 写侧 `GithubCollectorService.toEvent()` 必须与 `validators.ts` **逐字段同源**——可空字段缺失时一律落 `null`，**绝不省略键**（`JSON.stringify` 会丢 `undefined`，一条坏事件即让整个文件校验失败，见 §3.12 的 Bot 事故）；② 离线自检 `scripts/collector-check.mjs` 必须 `import` 编译产物的 `isGithubContributionEventArray`，对全量 / 增量 / Bot 三条路径的落盘事件**逐条**校验，并保留「缺键必被判非法」的**负向对照**（`05` §5.4 场景 7）。⚠️ 该文件**刻意不进** `seed-data/`：首次采集前不存在是预期状态（启动自检只 WARN，见 §1.1） |

> ⚠️ **历史教训**：2026-09-21 之后曾发生一次 `type` 枚举迁移（`partner` / `external` / `community` → `tsc` / `participant`），代码与数据均已改，但 `01` / `02` / `03` / `04` / `07`（数据采集目录，重编号前为 `08`）/ `README` 六篇文档集体滞留在迁移前，直到 2026-10-16 才修正。根因正是当时的变更流程只要求同步「代码 + 数据」——第 4 步就是为此新增的。取证与明细见 `README §9` v1.18（该问题已于 2026-10-16 修正，故不再登记于 `06`）。

### 6.2 字段语义速查（供 Code Review）

| 字段 | 不等于 | 正确语义 |
| --- | --- | --- |
| `github.pullRequests` | 所有 PR | **已合并**的 PR |
| `github.linesChanged` | 净增行数 / 文件级过滤后的行数 | **PR 级** `additions + deletions` 累加，含全部文件类型 |
| `github.issues` | 仅 opened | 提出或参与（含评论/被指派）的 Issue |
| `confluence.edits` | 页面数 / 去重后的编辑人数 | **页面版本作者条数**：一页被同一人编辑多次即计多条，**含页面创建那一次**，不做单页封顶（ADR-0011） |
| `type = 'tsc'` / `'participant'` / `'operation'` | 可自由填写的展示标签 | **业务类别**：TSC 成员单位 / 参与单位 / 运营单位（Badge 文案见 `Badge.tsx` 的 `TYPE_LABEL`）。三者在**所有计数口径上等价**，差异仅体现在徽章文案与配色（仅 `tsc` 用紫色强调）；**v1.24 起类型不再参与排序**——全站组织列表（`scope=all` 与 `scope=contributing`）一律按 `displayOrder` 展示顺序排列，同值/缺失按 `name` 升序兜底（ADR-0016，原 `TYPE_WEIGHT` 已删除）。枚举受 `validators.ts` 的 `ORGANIZATION_TYPES` **启动期 fail-fast 校验**：写入枚举外的值会导致后端拒绝加载整份组织档案；扩展枚举须同步 5 处，清单见 §3.1 `type` 行 |
| `type = 'individual'` | 一个真人 / 一家组织 | **伪组织** `unattributed` 专用类型，代表「未归属的独立开发者聚合」 |
| `isUpcoming` | 未开始 | **未结束**（进行中的峰会同样为 `true`） |
| `MeetingAttendanceMatrix.columns` | 主键 / 稳定标识 | 台账表头**原文**（人名），非主键，靠台账人工保持一致 |
| `attendance[i] = false` | 该人明确请假 | **未出席**（含「尚未加入」的历史空白），且计入出席率分母 |
| `Person.orgId` | 与 `Contributor.orgId` 是同一个字段 | **自然人级**归属（身份匹配控制台维护，为其唯一真相）；`Contributor.orgId` 是 **GitHub 账号级**归属（采集口径）。⚠️ 自然人**无** `Person.orgId` 时，认领**不会**清零账号的采集归属，而是**回落**到 `orgId`（ADR-0017 决策 6），故「已认领」不等于「归属一定来自认领」 |
| `Contributor.orgId` | 接口对外值 / 「为空 = 独立开发者」 | **采集口径**（`aliases.github` → `emailDomains` → `null`，每轮采集重算）；接口对外一律用 `effectiveOrgId`（ADR-0017）。`null` 只表示**采集未能归属**，是否独立开发者取决于生效归属 + 非机器人 |
| `ConfluenceAccount.orgId` | 接口对外值 / 生效归属 | **采集口径**（`aliases` → 空间兜底）；接口对外一律用 `effectiveOrgId`（ADR-0010） |
| `GithubContributionEvent.author.githubId = null` | 数据缺失 / 采集失败 | **Bot（GitHub App）本就没有 `databaseId`**：GraphQL 的 `... on User` 片段不匹配 Bot，响应里该键**缺席**，采集边界一律归一为 `null`（**键必须存在**，见 §3.12）。人物口径靠 `isBotAccount` 排除；派生层再把 `null` 归一为 `0` 以命中 bot 信号之一（见 §5.3.8） |
| `GithubContributionEvent.author = null` | 作者信息丢失 | **已注销账号**：事件照常落盘，四项量计入仓库 / 组织桶，但**不进人物口径**（无 login 可归账号） |
| `RepoContribution.repoId` | 组织 / 自然人主键 | **仓库全名** `owner/repo`（即事件的 `repository`），不是档案 slug，不可拿它查组织档案（见 §5.3.17） |
| `RepoReleasesData.repos` | 采集范围内全部组件 | **仅含有 Release** 的组件（`releaseCount > 0`）；无 Release 仓库在 `reposWithoutReleases` 声明。分母 `totalInScope` 由文件的 `repositories` 清单提供，**不能由 releases 反推**（见 §3.14 / §5.3.18） |
| `RepoReleaseSummary.latest` | tag 名最大的版本 | **publishedAt 最新**的版本——跨仓库命名不规范，禁止按 tag 字符串排序（见 §3.15） |
| `RepoReleaseSummary.releases` | 仅最新一条 / 需要二次请求 | 该组件**全部版本历史**，恒按 `publishedAt` 倒序，随汇总出参一次下发（ADR-0024）；`latest ≡ releases[0]`、`releaseCount ≡ releases.length` |
| `github-events.json` 不存在 | 数据为空 / 故障 | 首次 `collect:github:full` 之前的**预期状态**：启动自检只 WARN 不阻断，GitHub 侧**全部**派生端点（首页汇总 / 组织列表 / 组织贡献 / 个人排行 / 仓库维度）返回 `50001`（见 §1.1 / §3.12） |
| `effectiveOrgId` | 恒等于落盘 `orgId` / 仅 Confluence 侧有 | 认领边派生的 `Person.orgId` **优先**；未认领才回落到落盘 `orgId` / 伪组织 `unattributed`。**GitHub（ADR-0017）与 Confluence（ADR-0010）两侧同构**，共用 `common/effective-org.ts` 的兜底链语义；改认领后下一个请求即生效（`JsonRepository` 按 mtime 失效缓存） |
| `ConfluenceAccount.orgSource` | 只可能是 `'claim'` | 落盘仅 `'alias' \| 'space' \| 'unattributed'`；`'claim'` 只出现在接口出参（读时覆写） |
| `ContributorContributionView.orgSource` | 与 Confluence 侧同义 / 会落盘 | GitHub 侧取值 `'claim' \| 'collection' \| 'unattributed'`，**只存在于出参、不落盘**（`github-accounts.json` 无此字段）。`'collection'` 对应 Confluence 侧的 `'alias'`/`'space'`——GitHub 的采集判定不区分子来源 |
| `isBotAccount` | 落盘标志位 / 需要维护黑名单 | **读路径纯函数**，三信号并集（`githubId === 0`、头像含 `/in/`、`contributorId` 匹配 `/bot/i`）。**只从人物口径排除**（人数、组织卡 top3、个人榜），其 commits / PRs 等**量仍计入**生效归属桶，以保持求和恒等式与历史快照可比 |
| `OrganizationContribution.github.*` | 读 `github-organizations.json` 的落盘值 | **读时派生**（账号级按 `effectiveOrgId` 求和，**全覆盖**组织档案）；落盘文件已降级为基线快照（ADR-0017，见 §4.3） |
| `from` / `to` | 闭区间 / 后端按日期切日 | **半开区间** `from <= 事件时间 < to`；后端只比 **epoch 毫秒**，日界按 `Asia/Shanghai` 由**前端**翻成时刻（`to` 取结束日的**次日**零点）。`from == to` 合法（空区间，命中 0）；`from > to` → `40002`。两侧都缺省 ≡ **全量口径**（ADR-0018） |
| 缺省区间 | 「不筛选」是特例 / 需要额外标志位 | 缺省 ≡ **全量口径**，且实现上 `filterEventsByRange` 对 `undefined` **原数组同引用返回**（可被 `===` 断言）。默认区间刻意**不硬编码年份**——`ActivityFilters.tsx` 的「本年」预设按 `new Date().getFullYear()` 现算 |
| `github-events.json` 的 `timestamp` | 可空的备用字段 | **必填**（`schemaVersion` 2 起）：区间口径的唯一切片依据。缺失的记录在**采集期整条拒绝**（不落盘、不进聚合）+ `WARN` + 游标 `untimedEvents` 累计（ADR-0018 决策 4） |
| Confluence 侧的区间入参 | 会过滤 / 应报错 | **接受但恒不过滤**：该侧无时间维度明细，恒为**全量口径**。前端在 Confluence 视图**禁用**区间筛选器、在 GitHub 视图给 Confluence 列打「全历史」角标——差异必须**可见**，不靠报错也不靠隐藏（ADR-0018 决策 5） |
| 首页 / 组织卡的数字 | 跟随活跃度页区间 | **恒为累计（全量口径）**：首页没有区间筛选器，标签带「（累计）」。⚠️ 活跃度页头 `GET /api/contributions/summary` 的 `totals` 则是**混合口径**（GitHub 四项跟随区间、Confluence 三项恒全量） |
| `IdentityClaim.accountKey` | 账号对象本体 / 可跨来源复用 | **来源内**稳定标识（github=`githubId`、confluence=`accountId`、meeting=人名原文），**必须与 `source` 组合**才有意义 |
| 「解除匹配」 | 把账号标记为「未匹配」状态位 | **物理删除该条边**；账号因「不再被任何边引用」而自动回到候选池 |
| 组织花名册 `members` | 一份落盘的成员表 | 由 `Person.orgId` **派生**（组织档案上不存成员清单，避免两份真相） |
| `memberCount` | 离职者应被移出花名册 | 该组织**全部**自然人（派生自 `Person.orgId`）；人员离职不做任何处理，历史成员与贡献归因始终保留在册 |

### 6.3 契约自检清单

- [ ] 每个页面的每个展示字段，都能在本文档中找到对应定义
- [ ] `data/*.json` 中不存在本文档未定义的字段
- [ ] 所有必填字段在种子数据中均已提供
- [ ] 可选字段在前端均有降级展示策略
- [ ] API 响应信封结构全部一致，无裸返回
- [ ] 错误码全部取自第 7 节错误码表，无临时硬编码数字
- [ ] **枚举取值跨文档一致**：同一枚举在本文档、`entities.ts`、`validators.ts`、`Badge.tsx`、`03`、`07`、`README` 各处取值完全相同，无已退休取值残留（`data/.snapshots/**` 为历史备份，不参与此项）
- [ ] **对外术语全站唯一**：同一含义在首页卡片、组织墙、口径说明与 `README` §5 术语表中用词一致；口径说明中不存在两条定义指向同一个数的重复条目
- [ ] **指标口径可自洽**：手工维护值与实时统计值若不相等，差异来源已在 `07` 或 `06` 中写明
- [ ] **无断链**：`docs/` 内不存在指向已删除文件的链接或引用

