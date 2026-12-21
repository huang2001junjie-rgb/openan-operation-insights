# 05 · 数据接入演进路线

> 依赖文档：`04-data-and-api-contract.md`
> 定位：定义从「JSON 种子数据」到「真实数据源自动采集」的演进路径，确保每一步都不破坏既有契约。

---

## 1. 演进总览

```mermaid
flowchart LR
  P1["阶段一 · 静态种子数据<br/>data/*.json 人工维护<br/>✅ 本期"]
  P2["阶段二 · 落库与半自动<br/>采集脚本 + 人工校对<br/>JSON 结构固化"]
  P3["阶段三 · 自动采集<br/>定时任务 + 缓存 + 增量<br/>GitHub / Confluence"]

  P1 -->|新增采集脚本，不改契约| P2
  P2 -->|接入调度器与缓存，不改契约| P3

  style P1 fill:#DBEAFE,stroke:#2563EB
  style P2 fill:#E0F2FE,stroke:#0284C7
  style P3 fill:#CFFAFE,stroke:#06B6D4
```

### 1.1 三阶段定义

| 阶段 | 数据来源 | 触发方式 | 对契约影响 | 对前端影响 |
| --- | --- | --- | --- | --- |
| **阶段一**（本期） | `data/*.json` 人工维护 | 无（静态） | — | — |
| **阶段二** | 采集脚本写入 JSON | 手动执行 / 本地脚本 | **无**（写入同一文件结构） | **无** |
| **阶段三** | GitHub / Confluence API 采集 + 落盘缓存 | 定时任务（Cron） | **无**（采集器内映射后落盘） | **无** |

> **核心承诺**：三个阶段之间，**契约（04 文档）不变，前端代码不变**。API 侧的六个端口**始终绑定 JSON 实现**——变化的只是「谁往 `data/*.json` 写数据」：阶段一手工维护、阶段二采集脚本、阶段三定时采集任务。业务层与请求链路全程零改动。例会参会数据（见第 10 节）是这一模型的**首个真实落地样本**：`data/source/meetings.xlsx` → 采集脚本 → `data/meetings.json`，而接口与前端自始至终只读 JSON。

### 1.2 演进的关键约束

1. 采集结果必须落盘到与阶段一**完全相同**的 JSON 结构，否则阶段二无法作为阶段三的降级兜底。
2. 任何新增的采集元信息（如采集时间、ETag、游标）存放在**独立的 `data/.sync-state.json`** 中，**不污染**业务数据文件。
3. 采集失败时服务必须可用——降级返回最近一次成功落盘的数据，并标记 `X-Data-Stale: true`。
4. **采集器与 API 是两个独立的运行上下文**：采集器 `apps/api/src/collector` 不启动 HTTP 服务，API（`AppModule`）也不引用任何外部 API 客户端。因此"接入真实数据源"不体现为端口实现的替换，而是"谁负责写 `data/*.json`"的替换——三阶段的差异全部收敛在写入侧。
5. 例会参会数据的**源台账是 Excel**（`data/source/meetings.xlsx`），只有落盘产物 `data/meetings.json` 属于契约（04 §3.8）；台账本身**不是契约文件**，接口不读取、前端不可见。

---

## 2. GitHub 采集设计

### 2.1 采集目标与映射

| 目标字段 | GitHub 来源 | 说明 |
| --- | --- | --- |
| `orgId` | 配置表（组织映射） | 不由 GitHub 推导，避免组织名大小写/改名导致主键漂移 |
| `orgName` | 配置表 | 展示名由人工维护 |
| `logoUrl` | 用户/组织 `avatar_url` | 直接从 API 响应取 |
| `homepageUrl` | 用户/组织 `html_url` | 同上 |
| `github.repos` | 参与的仓库去重计数 | 由 PR/Issue 记录中的仓库集合推导；**账号级同时落清单 `github.repoIds`**（`schemaVersion` 2 起必填，`repos ≡ repoIds.length`），组织级 `repos` 由读时派生取**并集**——去重数不能靠求和得到（ADR-0017 决策 15） |
| `github.pullRequests` | Search API 或 GraphQL `search` | 仅统计 merged |
| `github.commits` | PR `commits.totalCount` | **PR 级汇总**；与 merged 口径同源，嵌套查询零额外请求 |
| `github.issues` | Search API 或 GraphQL | 提出或参与 |
| `github.linesChanged` | PR `additions + deletions` | **PR 级汇总**；GraphQL 列表响应即含该字段，无需逐文件统计 |

### 2.2 REST vs GraphQL 选型

| 维度 | REST（GitHub REST API） | GraphQL（GitHub GraphQL API） |
| --- | --- | --- |
| 获取"某组织某人的 PR 列表" | 需按仓库逐个请求，**N+1 明显** | 一次查询跨多个仓库，可精确指定字段 |
| 获取 PR 的 `additions/deletions` | 列表接口**不含**该字段，需逐个 PR 详情请求 | 列表即可返回 `additions`/`deletions` |
| 分页 | `Link` 头 + page 参数 | Cursor 分页，更稳定 |
| 限流计量 | 按请求数 | **按节点数**（成本可预估、可优化） |
| 调试成本 | 低 | 中（需维护查询语句） |

**决策**：**以 GraphQL 为主，REST 为补充**。

- GraphQL 用于：按组织/仓库批量拉取 PR 与 Issue 列表**并同时取到 `additions`/`deletions`**，一次请求覆盖多个仓库，彻底消除 N+1。
- REST 用于：GraphQL 不便表达的场景（如需要 `Search API` 的复杂限定符组合），以及获取用户/组织基本信息。

**通道分工（规避搜索结果上限）**：

| 场景 | 通道 | 理由 |
| --- | --- | --- |
| 日常**增量** | `search`（限定 `mergedAt > lastSyncAt`） | 结果量小，一次覆盖全部仓库，成本低 |
| 每周**全量对账** | **逐仓库遍历** `repository.pullRequests(states: MERGED)` | 搜索类接口存在**单查询最多返回 1000 条结果**的硬上限，且该上限**与账号权限/等级无关**（换高权限账号、GitHub App、企业账号均不提高）；逐仓库翻页无此限制 |

> 增量侧仍用 `search` 的 `total_count` 作为**安全阀**：当 `total_count ≥ 1000` 时记录告警，提示"增量结果可能被截断，应改用逐仓库遍历"。

```mermaid
flowchart TB
  Q["采集任务启动"] --> LIST["获取参与仓库列表<br/>（配置 GITHUB_REPOS 或按组织列举）"]
  LIST --> BATCH["按仓库分批（每批 ≤ 10 个仓库）"]
  BATCH --> GQL["GraphQL 查询：<br/>PR(merged, additions, deletions, commits, author) + Issue(author)"]
  GQL --> MAP["按 author 归属 → orgId<br/>（登录名 aliases.github → 邮箱域名 emailDomains）"]
  MAP --> AGG["聚合：sum / count / 去重仓库集合 repoIds"]
  AGG --> PERSIST["原子写 data/github-accounts.json（账号级原子事实，读路径的唯一来源）<br/>+ data/github-organizations.json（基线快照，读路径不用）<br/>+ 缺则补伪组织 unattributed 到 organizations.json"]
  PERSIST --> STATE["更新 data/.sync-state.json<br/>（游标、ETag、时间戳）"]
```

### 2.3 代码量统计口径

`linesChanged` 的口径必须在契约中锁定，避免不同实现口径漂移成为争议点：

| 决策点 | 结论 | 理由 |
| --- | --- | --- |
| 取数口径 | **PR 级汇总**：直接累加 PR 的 `additions + deletions` | 与 GitHub PR 页面 `+N −M` 逐 PR 可对账；GraphQL 列表响应即含该字段 |
| 是否包含删除行 | **包含**（`additions + deletions`） | 反映真实改动规模 |
| 是否排除二进制/生成代码 | **不排除** | PR 级字段无法区分文件类型；文件级过滤须逐 PR 拉取 files 详情，配额与耗时不可接受 |
| 是否排除文档 | **不排除** | 文档贡献同样属于社区贡献 |
| 是否按 merge commit 去重 | **是** | 以 PR 为唯一计数单位，一个 PR 只在其 `mergedAt` 时点计入一次 |
| 增量策略 | 按 `mergedAt > lastSyncAt` 拉取 | 避免每次全量重算 |

**提交数（`github.commits`）口径**：与 `linesChanged` 同源——逐条累加**已合并 PR** 的 `commits.totalCount`（PR 内提交总数），**不含未经 PR 直接推送到分支的提交**。理由：① 与 `pullRequests` / `linesChanged` 口径一致（同属同一批已合并 PR，可互相印证）；② `totalCount` 与 `additions` / `deletions` 在同一层嵌套查询一并返回，**不产生任何额外请求**；③ 若统计仓库全部提交，须逐仓库翻页遍历提交历史（`defaultBranchRef.target.history`），配额与耗时不可接受，且直推提交的作者多数无 login 关联、归属信号弱。

> **性能提示**：GraphQL 节点成本与返回字段数正相关。全量首采可能消耗较多配额，应安排在夜间执行并限制并发；后续增量采集仅为少量新 PR，成本极低。

### 2.4 增量采集与 ETag

| 机制 | 用途 | 实现要点 |
| --- | --- | --- |
| 时间游标 `lastSyncAt`（**单游标制**） | 只拉取新增/变更数据 | 存于 `.sync-state.json`，每次成功后推进。**全量优先**：首次采集不设时间下限、拉取全部历史；此后增量严格取 `mergedAt > lastSyncAt`。`GITHUB_LOOKBACK_DAYS` 仅在游标**缺失/损坏**时作为兜底回溯窗口 |
| `ETag` 条件请求 | REST 场景下避免返回未变更内容 | 存 `If-None-Match` → `304` 时跳过处理，**304 请求不消耗配额** |
| 全量对账 | 修正历史数据漂移 | 每周一次全量重算（或手动触发），用于纠正漏采 |
| 幂等写入 | 重复采集不产生重复记录 | 以 `(orgId)` 为唯一键整体替换该组织的贡献对象，而非追加 |

### 2.5 限流应对

GitHub 对认证请求的配额约为 **5000 请求/小时**（REST）与**5000 节点/小时**（GraphQL）。

| 层次 | 策略 |
| --- | --- |
| 请求前 | 检查 `X-RateLimit-Remaining` / GraphQL `rateLimit.remaining`，低于安全阈值（如 500）则**中止本轮采集**并保留上次数据 |
| 请求中 | 串行 + 固定间隔（如 120ms），避免瞬时并发触发二级限流 |
| 响应处理 | 遇 `403`/`429` 且 `X-RateLimit-Reset` 存在时，记录重置时间并延后重试（指数退避 + 抖动） |
| 结果上限 | 搜索类接口**单查询最多返回 1000 条**结果（**与账号权限无关**，不因刷新或升级账号而提高）。全量对账一律走**逐仓库遍历**；增量采集用 `total_count ≥ 1000` 检测并告警 |
| 请求后 | 全部结果落盘缓存，**业务请求链路绝不直接调用 GitHub**（只读本地落盘数据） |
| 兜底 | 采集失败不清空数据；响应附加 `X-Data-Stale: true` |

**关键设计**：**读写分离**——采集任务负责写，API 请求只负责读。这样即使 GitHub 完全不可用，看板依然可用（展示最后一次成功采集的数据）。

### 2.6 组织与仓库配置

```env
GITHUB_TOKEN=ghp_xxxxxxxx
GITHUB_ORGS=openan-labs,nova-silicon
GITHUB_REPOS=
GITHUB_LOOKBACK_DAYS=3650
```

| 配置项 | 语义 |
| --- | --- |
| `GITHUB_ORGS` | 组织白名单。用于自动枚举这些组织下参与过 PR/Issue 的**外部作者**，再按 `aliases.github`（登录名）或 `emailDomains`（邮箱域名）归属到 `orgId` |
| `GITHUB_REPOS` | 仓库白名单。为空时自动枚举 `GITHUB_ORGS` 下的全部仓库；配置后仅采集列表内仓库，**用于收窄统计口径** |
| `GITHUB_LOOKBACK_DAYS` | **兜底回溯窗口**：仅在 `.sync-state.json` 游标缺失/损坏时生效；正常增量以 `lastSyncAt` 为准。默认值应 ≥ 全量历史跨度（如 3650 天） |

**组织归属映射**（`data/organizations.json` 中的 `aliases.github` 与 `emailDomains`）：

```json
{
  "orgId": "nova-silicon",
  "name": "NovaSilicon",
  "aliases": { "github": "nova-silicon", "confluence": "NovaSilicon 技术团队" },
  "emailDomains": ["novasilicon.com"]
}
```

映射流程（按优先级从高到低）：

1. 从 API 响应取作者 `login`（如 `nova-silicon-bot`），并采集邮箱信号：**PR 首个提交的作者邮箱**（`commits.nodes[0].commit.author.email`）优先，缺失时退化为账户**公开资料邮箱**（`User.email`）；
2. 在 `organizations.json` 中查找 `aliases.github` 精确匹配项；
3. 未匹配到 → 用邮箱域名匹配 `emailDomains`（精确优先，其次按 `.域名` 后缀匹配子域，如 `mail.novasilicon.com` 命中 `novasilicon.com`）；
4. 仍未匹配到 → 归类为**独立开发者**（`orgId = "unattributed"` 伪组织），在首页以**独立卡片**展示（人数 + 贡献量），并把未匹配的 `login` 记入 `.sync-state.json` 的 `unattributedLogins[]`，供运营人工补充映射；
5. 匹配到 → 累加到对应 `orgId`。

> **邮箱信号的两个来源**：`@users.noreply.github.com` 等非组织域名不命中任何 `emailDomains`，自然落入独立开发者；邮箱**仅用于内存判定，不写入任何数据文件**；同一贡献者的全部记录（含其 Issue）共用同一邮箱信号（两遍聚合：先按 `login` 汇总邮箱，再统一归属）；`github-accounts.json` 的 `orgId` 每轮按上述规则重算（纯自动采集，ADR-0023；v3 起不再支持人工覆盖）；多个组织配置相同域名时按档案顺序先到先得并输出 `WARN`。

> **这是全流程中最容易出错的一环**。建议在阶段二先导出作者 login 清单，人工确认映射后再进入阶段三。

---

## 3. Confluence 采集设计

> **实施状态（2026-09-28）**：已落地并接入真实空间。当前口径见 `docs/adr/0009-confluence-two-dimension-extraction-from-page-body.md`，
> 它**取代**了 `docs/adr/0007-confluence-requirements-counting.md` 的"页面级启发式 + `bestPractices` 恒 0"。
> 原设计假设"标签与'所属组织'字段已规范化落地"，**实测不成立**；下列条目以真实数据为准。

### 3.1 采集目标与映射（ADR-0009 实测定稿）

| 目标字段 | Confluence 来源 | 说明 |
| --- | --- | --- |
| `confluence.requirements` | `Requirement Proposal` 页（`Release Planning` 之下）需求表格 `Contacts` 列的 **@ 提及数** | 每个 @ 各算 1 条（一行两位联系人则两位各 1 条）；**选页用结构选择器**，非标签、非标题关键字 |
| `confluence.topicShares` | 会议纪要页 `Agenda` 段**内**的 **@ 提及数**（段落与表格行都算，按期去重） | 同一期同一账号最多 1 次；**取代**原 `bestPractices`（wiki 内无该维度） |
| `orgId` | ① `aliases.confluence` ② 身份认领边 `source=confluence` → `Person.orgId` ③ 空间兜底 ④ 伪组织 | 页面级**无**"所属组织"字段（实测），按**被 @ 的账号**归属 |

**实测事实（空间 `OpenAN`，2026-09-28）**：

- 空间内**不存在任何需求标签**（标签全集仅 `tsc-minutes` / `pac-minutes` / `marketing-minutes`）；需求以**页面树**存在：
  `Releases / Release Planning / <release> / Requirement Proposal`。`Releases` 根目录下另有一张**同名模板页**，
  故选页**必须叠加祖先链条件**（只按标题匹配会多算）。
- **页面不是计数单位**：需求页里的需求是**表格行**（29 行），联系人写在 `Contacts` 列，且 10/29 行有**两个联系人**；
  真正与人相关的量是**提及数**（38 处），不是页数（首采 1 页）。**只取该单元格**：表外另有约 33 处 @（`Status` 等列），不得计入。
- 会议纪要页存在第二个可得维度：`Agenda` 段是「议题标题 + @分享人」的段落流（25 处 @）；
  该段唯一那张布局表格的**行内没有 @**（只看表格行会得到恒 0），分享人写在段落里，
  故口径定为「段内全部 @」。同页 `Attendees & Representation` 段的 125 处 @ 是**出席签到**
  （占全页 156 处的 80%），取错得到的是"出席次数"。
- 首次真实采集（16 期会议）：段内原始 @ 25 处 → **按期去重 21 次 / 12 个分享账号**（两维度账号并集 15）；
  其余期段内**没有可解析的 @**（正文没写分享人，或把名字写成了纯文本，见 `unresolvedContacts`），
  故该维度天然稀疏：6 月三期只有 1 期有，其后多数期有。
- 展示名实测（2026-09-28 修订）：正文 mention 标签只有 `ri:account-id` / `ri:local-id` 两个属性（**没有** `ri:username`），
  `GET /rest/api/user?accountId=` 返回 **403**（令牌无读用户资料权限）；但
  `?expand=body.storage,body.view` 的**渲染视图**里服务端已把 mention 换成了带展示名的锚点
  （`<a class="…user-mention" data-account-id="…">FeiGuo</a>`），故展示名**随正文一并取回**：
  15 个账号 **15 个全部换出真名**，不再有 accountId 兜底，也不必额外申请读用户资料权限。
  渲染视图给出 `Unknown user` 之类占位（账号停用/被删）时仍按下面的顺序继续兜底。
  （本轮修订前，这 11 个账号在需求页 `Requirement Proposal`（`pageId=1163362317`）与 8 期纪要页上呈现 accountId。）
- 页面级**没有组织概念**：只有个人账号（`creatorAccountId`，稳定可得）；组织归属只能走"人 → 组织"的既有档案通路。

### 3.2 检索方案（ADR-0009）

两段式：**先按空间取全页面元数据**（CQL 只负责"取全"，不在检索侧收敛口径），**再按结构选择器命中目标页并拉取正文**。
改口径只需重算聚合，不必重新列举全空间；正文**只对命中页拉取**（十几页），不做全空间展开 —— 正文体积远大于元数据，
全量展开是纯浪费且放大限流风险。

```text
space in ("OPENAN") and type=page order by created asc
```

> `order by` 是 CQL 的独立子句，**不能**用 `and` 连接（否则报 `Could not parse cql`）。
> 另需显式 `expand=space,version,history,metadata.labels,ancestors`：v1 search 默认不回传 `space`，
> 漏了会导致 `spaceKey` 全为空。

```mermaid
flowchart LR
  CQL["CQL 取全页面元数据<br/>space in (...) and type=page"] --> SEL{"结构选择器命中？<br/>标题 + 祖先链 / 父页模式"}
  SEL -->|否| SKIP["跳过（仅计入页面总数）"]
  SEL -->|是| BODY["按页取正文<br/>fetchPageBodies(命中页)"]
  BODY --> PARSE["纯函数解析器<br/>Contacts 列 @ / Agenda 段内 @"]
  PARSE --> RESOLVE["归属解析<br/>aliases → 认领边 → 空间兜底"]
  RESOLVE --> AGG["按 orgId 聚合<br/>requirements / topicShares"]
  AGG --> VAL{"结构 / 数值 / 空值校验"}
  VAL -->|通过| WRITE["原子写 confluence-organizations.json<br/>（+ 账号级）"]
  VAL -->|失败| KEEP["中止写入，保留旧数据"]
```

| 要点 | 设计（ADR-0009） |
| --- | --- |
| 选页口径 | **结构选择器**：需求页 = 标题 `Requirement Proposal` 且祖先链含 `Release Planning`；纪要页 = 标题匹配 `^\d{4}-\d{2}-\d{2} TSC Minutes$` 且父页匹配 `^\d{4} - TSC Minutes$`（用正则以支持跨年）。全部可经 `CONFLUENCE_REQUIREMENT_*` / `CONFLUENCE_MINUTES_*` 环境变量就地校正，改口径不必改代码 |
| 取数口径 | 需求 = `Contacts` 列**每个 @ 各 1 条**（**只取该列**，表外 @ 不计）；议题分享 = `Agenda` 段**内**每个 @（段落与表格行都算），**按期去重** |
| 空间约定 | 通过 `CONFLUENCE_SPACES` 限定空间，源层即过滤，避免误采集其他团队文档 |
| 归属解析 | 按序：页面显式归属字段 → `aliases.confluence` 精确匹配（accountId / 展示名 / 空间 key，多 token 用 `,` `;` 分隔）→ 身份认领边（`source=confluence` + `accountKey=accountId` → `Person.orgId`）→ 空间兜底 → 伪组织 `unattributed`；不按展示名模糊匹配，避免静默错归 |
| 未归属闭环 | 未归属**账号**写入状态文件 `unattributedAccounts`（accountId + 展示名 + 两个维度的量），并在日志中列出，供运营补认领边后重跑；**纯文本** `@人`（解析不出 accountId）写入 `unresolvedContacts`，`source` 区分 `requirements`（页 + 行号 + 需求标题 + handle）与 `minutes`（页 + `Agenda` 段 + handle），运营修正正文后重跑。首次真实采集：账号 15 个（全部未归属）、待修正提及 4 处 |
| 展示名 | 兜底顺序：**渲染视图 `body.view`**（随正文一并取回，零额外请求）→ 正文 `ri:username` → 页面创建者展示名 → `GET /rest/api/user` → accountId。**不参与计数与归属**，故各档失败只降级、不报错（单页取不到正文则跳过并告警，单页异常不中断整轮；全页无 `Agenda` 段、或有 `Agenda` 段却解析出 0 个分享人，都会判为口径失配而中止）。采集日志按来源分档计数（`展示名来源：渲染视图 N｜正文 username N｜创建者 N｜账号查询 N｜降级 accountId N`）。**实测（2026-09-28）**：正文 mention 只有 `ri:account-id` / `ri:local-id`（`ri:username` 永不命中），`/rest/api/user` 返回 **403**；而渲染视图已给出名字，15 个账号全部换出真名、0 个降级 |
| 增量 | **暂不做，恒全量重算**。聚合是"按 orgId 整体重写"的全量替换语义，只取增量页面会把未变更页面的计数一起洗掉；安全增量需按页账本，页面量级（数十~数百）尚不值当 |
| 认证 | Bearer PAT，存于 `CONFLUENCE_TOKEN`；日志绝不输出 token 与完整响应体 |
| 状态文件 | **独立** `data/.sync-state.confluence.json`：GitHub 的 `GithubSyncStateStore.write()` 会整体覆盖 `.sync-state.json`，复用会清掉 GitHub 游标 |
| 离线自检 | `npm run collect:wiki:check`（固定 fixture + 合成档案，91 项断言，不联网；含 ADR-0021 需求级事实） |

### 3.3 与 GitHub 采集的差异

| 维度 | GitHub | Confluence |
| --- | --- | --- |
| 限流 | 明确配额（5000/h），需主动管理 | 无公开硬配额，但仍需串行与退避 |
| 分页 | Cursor / Link 头 | `_links.next` 游标 |
| 数据形态 | 天然结构化（PR/Issue） | 半结构化，计数藏在**正文结构**（表格列名、段名、层级）中 |
| **落盘粒度** | **事件级**（`github-events.json`，一条 = 一个已合并 PR / 一条 Issue，各带 `timestamp`） | **账号级累计计数**（`confluence-accounts.json` v4：`requirements` / `topicShares` / `edits`，**无日期字段**）；**例外（ADR-0021）**：需求口径另有**需求行级原子事实** `confluence-requirements.json`（无时间戳、恒全历史，唯一读路径是个人模式需求明细） |
| **时间口径** | **可切区间**（ADR-0018 读时切片，`from` / `to` 生效） | **恒为全量口径**：`from` / `to` 接受但**恒不过滤**（见下方遗留债） |
| 主要风险 | 限流、作者归属 | **正文结构改版**（列名/段名/层级一变即解析不到）；归属依赖"人 → 组织"档案的完备度 |

> ⚠️ **遗留债：Confluence 事件级事实缺失**（ADR-0018 决策 5 / 遗留债 1，登记于 `07` §4）。**部分进展（ADR-0021，2026-11-03）**：「需求页 @」已落成**需求行级事实** `confluence-requirements.json`（恒全历史、无时间戳）并接通个人模式需求明细（04 §5.3.21）；但 A3 / A7 组织级 / 账号级口径**仍读账号级累计计数**，议题分享 / 版本作者两类事实仍缺——债未清，仅「需求」一类有了行级原子事实。
> 原始抓取的 53 页确实跨 `2026-05-29` ～ `2026-09-22`，但采集器**没有把页级时间落成事实**——ADR-0009 / 0011 的口径是「结构选页 + 正文取数 + 版本作者计数」，时间从来不在其中，落盘的是**账号级累计计数**。
> 后果：活跃度页的区间筛选**永远**只作用于 GitHub 侧，同一张表里 GitHub 列随区间变、Confluence 列不变。当前处置是让差异**可见**（Confluence 视图禁用筛选器 + GitHub 视图给 Confluence 列打「全历史」角标 + 个人榜卡注明「全历史累计」），**不报错也不隐藏**。
> 补法：把「需求页 @ / 议题分享 @ / 版本作者」三类事实落成**带时间的事件**（各一条、带页级时间），与 GitHub 侧 `github-events.json` **同构**，之后 Confluence 侧才能参与区间筛选并享受同一套读时派生。
> 成本：采集器改造 + `confluence-accounts.json` 再升一级 `schemaVersion`（或新增一个事件文件）、`07` §1.2 A3 / A7 与 §2.2 / §2.3 重写、自检 `confluence-check.mjs` 扩容；**需另立 ADR**。开工前须先回答：页级时间取**创建时间**还是**版本时间**（同一账号在多版页面上会被重复计数吗），以及需求页 `Contacts` 列的 @ 该挂哪个时间。

> **前置动作（已完成，结论与原预设不同）**：2026-09-28 已实测目标空间，标签与"所属组织"字段**均未规范化落地** ——
> 空间内没有任何需求标签，页面级也没有组织字段。采集器因此改为**结构选页 + 正文按人计数**
> （ADR-0009），并把未归属账号与未解析联系人分别输出成待补清单。
> 原判断"拿不到数据"应修正为"拿不到**按标签**的数据"。
> **遗留运营动作**：为 `aliases.confluence` 补组织别名、为未归属账号补身份认领边、把纯文本 `@人` 改成真正的提及。

---

## 4. 采集调度与缓存

### 4.1 调度策略

| 任务 | 频率 | 说明 |
| --- | --- | --- |
| GitHub 增量采集 | 每 6 小时 | 拉取 `mergedAt > lastSyncAt` 的 PR 与新增 Issue |
| GitHub 全量对账 | 每周一次（周日 02:00） | 重算全部历史，纠正漏采与口径漂移 |
| Confluence 采集 | 每 12 小时 | **恒全量重算**（聚合为全量替换语义，增量需按页账本，见 §3.2） |
| 缓存预热 | 服务启动时 | 读取全部 JSON 到内存，避免首请求冷启动延迟 |
| 例会台账导入 | 运营更新台账后手动触发 | `npm run collect:meetings`，全量重算矩阵（无游标） |

**实现方式**：本期不引入外部调度器，使用 `@nestjs/schedule` 的 `@Cron` 装饰器；后续如需横向扩展再迁移到独立 Worker。

### 4.2 缓存层次

| 层次 | 位置 | TTL | 作用 |
| --- | --- | --- | --- |
| L1 数据文件缓存 | 后端内存（`JsonRepository`） | 直到写入失效 | 消除磁盘 IO |
| L2 接口响应缓存 | 后端 `CacheModule` | 300s | 削峰，避免高频重复聚合 |
| L3 浏览器缓存 | 前端 TanStack Query | 5–30 min（按数据类型） | 减少请求数 |
| L4 HTTP 缓存 | `Cache-Control` 响应头 | 60s | 网关与浏览器层 |

**缓存键设计**：`<数据类型>:<orgIds排序后拼接>:<from>:<to>`，保证参数顺序不同时命中同一缓存。

### 4.3 并发与冲突控制

- 采集任务与 API 读取**不在同一进程内竞争**：采集通过 `JsonRepository.update()` 排队写入，API 读取命中内存缓存，互不阻塞。
- 采集任务加**互斥锁**（进程内 `boolean` 标志 + 启动时间戳），防止上一次未结束就触发下一次。
- 采集任务超时上限设为 10 分钟，超时后中止并保留上次数据。

---

## 5. 数据校验、版本与回滚

### 5.1 采集结果校验（写入前）

```mermaid
flowchart LR
  RAW["采集原始结果"] --> V1{"结构校验<br/>字段齐全 & 类型正确?"}
  V1 -->|否| ABORT["中止写入<br/>ERROR 日志 + 保留旧数据"]
  V1 -->|是| V2{"合理性校验<br/>数值非负 & 波动 < 阈值?"}
  V2 -->|否| ALERT["告警并要求人工确认<br/>（防止上游口径变化导致数据跳变）"]
  V2 -->|是| W3["原子写入"]
```

| 校验类型 | 规则 | 失败处理 |
| --- | --- | --- |
| 结构校验 | 必填字段存在、类型正确、`orgId` 在组织档案中可解析 | 中止写入 |
| 数值校验 | 所有计数 ≥ 0；`linesChanged` ≥ 0 | 中止写入 |
| 波动校验 | 与上次值相比，单次变化超过阈值（如 ±50%）时告警 | **仍然写入**但标记 `hasAnomaly`，等待人工确认 |
| 空值校验 | 全部组织贡献均为 0 → 视为采集异常 | 中止写入，保留旧数据 |
| 口径校验（Confluence） | 选到 0 个需求页 / 全部纪要页无 `Agenda` 段 / **有 `Agenda` 段却解析出 0 个议题分享人** | 中止写入，保留旧数据 |
| 矩阵校验（例会） | `attendance.length === columns.length`、`date` 匹配 `YYYY-MM-DD`、`columns` 非空 | 中止写入，保留旧数据 |

> **波动校验的意义**：GitHub/Confluence 的口径或查询条件一旦被误改，最直观的表现就是数据突然暴涨或归零。此校验是防止"错误数据污染看板"的最后一道防线。

### 5.2 版本与回滚

| 机制 | 设计 |
| --- | --- |
| 数据快照 | ⚠️ **尚未实现**：设计是「每次写入前将旧文件复制为 `data/.snapshots/<文件名>.<时间戳>.json`，保留最近 7 份」，但 `JsonRepository` 只有「临时文件 + rename 原子替换」，不写该目录（见 `10` §4.4） |
| 回滚操作 | 当前唯一手段是**部署机每日全量 `tar` 备份**（保留 14 份），恢复 = 解压覆盖 `data/` 后重启 API，见 `12` §3.5；单文件级回滚暂不可用 |
| 变更记录 | `.sync-state.json` 记录每次采集的 `startedAt`/`finishedAt`/`status`/`records`/`error` |
| schema 演进 | 结构不兼容时提升 `schemaVersion`，加载器保留对旧版本的兼容读取（至少一个迭代周期） |

### 5.3 采集状态文件

**GitHub：`data/.sync-state.json`**

```json
{
  "github": {
    "lastSyncAt": "2026-09-18T06:00:00Z",
    "lastFullSyncAt": "2026-09-14T02:00:00Z",
    "etags": { "repos/openan-labs/core": "\"a1b2c3\"" },
    "rateLimitRemaining": 4380,
    "status": "success",
    "unattributedLogins": ["some-user", "another-dev"]
  }
}
```

> ⚠️ 上面是**示意**，真实文件还含 `orgRepos` / `personRepos`（仓库全名集合）等增量游标。自 ADR-0017 决策 15 起二者语义分化：`personRepos` 降级为**审计 / 一次性回填来源**——账号级仓库集合改由业务文件 `github.repoIds`（`github-accounts.json` `schemaVersion` **3**，ADR-0023 删除人工字段后版本升 3；`repoIds` 自 v2 起存在）**自持**，增量基线由 `buildContributorSeed` 直接从中恢复，不再读状态文件（故删掉本文件只触发全量采集，**不会**让个人 `repos` 退化）；回填脚本 `npm run backfill:github-repo-ids`（脚本已执行并移除） 正是读 `personRepos` 把 v1 存量补齐的。`orgRepos` 未变，仍是组织维度增量并集的唯一来源（`github-organizations.json` 只存计数，集合缺失时退化到 `repoFloor`）。

**Confluence：独立文件 `data/.sync-state.confluence.json`（ADR-0009）**

```json
{
  "schemaVersion": 2,
  "lastSyncAt": "2026-09-28T08:22:01.228Z",
  "lastRunAt": "2026-09-28T08:22:01.228Z",
  "lastMode": "full",
  "status": "success",
  "pageCount": 53,
  "requestCount": 19,
  "accountCount": 15,
  "spaces": ["OpenAN"],
  "requirementPageCount": 1,
  "minutesPageCount": 16,
  "minutesWithoutAgenda": [],
  "unattributedAccounts": [
    { "accountId": "5e58b7c15a495e0c91a94b44", "displayName": "Chuanyu Chen", "requirements": 5, "topicShares": 5 },
    { "accountId": "712020:fd6a8616-...", "displayName": "712020:fd6a8616-...", "requirements": 3, "topicShares": 1 }
  ],
  "unresolvedContacts": [
    { "pageId": "1163362317", "pageTitle": "Requirement Proposal", "source": "requirements", "rowIndex": 29, "requirementTitle": "Registry Center Returns Only Published Agents in Semantic Search", "handles": ["syedbilalafzal"] },
    { "pageId": "1349976065", "pageTitle": "2026-09-01 TSC Minutes", "source": "minutes", "rowIndex": null, "requirementTitle": "", "handles": ["Shaowei", "Xuezhi"] }
  ],
  "unattributedCreators": [
    { "accountId": "5da66d619810cf0c3ce3a7ff", "displayName": "Yijun Yu", "pageCount": 1 }
  ],
  "matchedLabels": [],
  "matchedTitleKeywords": ["requirement"]
}
```

> **为何另立文件**：GitHub 的 `GithubSyncStateStore.write()` 是**整体覆盖**写入，若把 Confluence 状态塞进同一文件，
> 每次 GitHub 采集都会把它清掉（反之亦然）。独立文件零风险，语义等价于原设计的"多来源状态"。
>
> 两个状态文件都**不属于业务契约**，前端不可见，可随时删除。
> `unattributedAccounts` 是运营补身份认领边的**输入清单**（accountId 对 `IdentityClaim.accountKey`）；
> `unresolvedContacts` 是正文里写成纯文本 `@人`（解析不出 accountId）的清单，`source` 区分
> `requirements`（带行号与需求标题）与 `minutes`（`Agenda` 段，无行号），运营修正后重跑。
> `requirementPageCount` / `minutesPageCount` / `minutesWithoutAgenda` 是**口径自检信号**：
> 选到 0 页、全部会议页都找不到 `Agenda` 段、或有 `Agenda` 段却解析出 0 个议题分享人，
> 都说明文档结构选择器 / 取数口径与实际不符，会中止写入。

### 5.4 离线自检（无需 token）

采集器提供不依赖 `GITHUB_TOKEN` 的端到端自检：以固定记录（`apps/api/scripts/fixtures/github-records.sample.json`）作为采集源，配合**配套合成种子**（`apps/api/scripts/fixtures/seed-data/`）在系统临时目录跑**真实落盘**，校验全量替换 / 增量叠加 / 幂等 / 伪组织补齐 / 邮箱域名归属等不变量，结束后清理临时目录。

```bash
npm run build -w @openan/api
npm run collect:github:check -w @openan/api # GitHub，期望输出：76/76 通过
npm run collect:wiki:check -w @openan/api   # Confluence，期望输出：全部通过（91 项，含需求级事实）
npm run identity:check -w @openan/api       # 身份 / 认领 / 生效归属 / 区间口径，期望输出：73/73 通过
npm run person:check -w @openan/api         # 个人模式五个端点，期望输出：全部通过（81 项）
npm run release:check -w @openan/api        # 版本发布读侧派生，期望输出：全部通过（14 项）
```

> ⚠️ 期望数字随断言增删而变（ADR-0017 落地后 GitHub 由 46 → 50、身份由 38 → 50；仓库维度 / 事件明细落地后 GitHub 50 → 63、补 Bot 作者与校验器断言后 63 → 70、身份 50 → 58；**ADR-0018 区间口径落地后 GitHub 70 → `76`（新增场景 [8] 缺时间戳整条拒绝）、身份 58 → `68`（新增场景 [7] 区间口径）**；Confluence 仍 73；**ADR-0021 需求级事实落地后 Confluence 73 → `91`（新增场景：需求行事实 / 幂等折叠 / 恒等自检 / 排序 / release 解析），并新增 `person:check` 个人模式校验（`66` 项）**；**v1.41 仓库表 `orgIds` 生效后身份 68 → `71`（新增 3 项：无 orgIds 三段恒等 / orgIds 收窄后与组织级一致 / 行数随组织收缩）；v1.50 例会移出认领范围后身份 71 → `73`**；**ADR-0023 纯自动采集落地后 GitHub 76 → `79`（新增场景 [9] 旧值/人工字段被采集覆盖，3 项）**；**ADR-0025 排行榜与可搜索选择器落地后 person:check 66 → `81`（新增场景 [8] 自然人排行榜 + 事件 / 需求明细的 `summary` 总体信息）**）。数字对不上时先看脚本尾部的 FAIL 行，别只改文档。

- 合成种子刻意与仓库 `data/` 解耦：真实 `data/` 会随每次线上采集而变化，若直接作为校验输入，断言将随数据漂移而失效；脚本结尾会逐字节比对，确认真实 `data/` 与种子均未被改动。⚠️ 种子的 `schemaVersion` **必须与 `repositories.module.ts` 的期望值同步**（现 `home.json` **2**、**`github-accounts.json`（ADR-0023 起为 3）** 与 **`github-events.json`（ADR-0018 起为 2）**）：不同步**不会让断言变红**，只在启动自检日志里留 WARN「数据结构版本不兼容」，属静默劣化。
- 固定记录中的 `commitEmail`（PR 首提交作者邮箱）与 `author.email`（账户公开资料邮箱）**仅用于内存归属判定**，脚本会断言其未出现在任何落盘文件中。
- 覆盖的归属场景：登录名别名精确命中、提交邮箱子域命中（`mail.novasilicon.com` → `novasilicon.com`）、公开资料邮箱兜底、提交邮箱优先于资料邮箱、`@users.noreply.github.com` 不误判。
- 覆盖的**仓库集合**场景（ADR-0017 决策 15）：全量与增量两条路径都落盘 `github.repoIds`、`repos === repoIds.length`、组织级 `repos` 取**并集**而非求和；`collector-check.mjs` 刻意把种子的 `personRepos` **留空**，以证明增量基线已从业务文件自持恢复；`identity-check.mjs` 的「场景 5 生效归属派生」另断言认领改写归属、全覆盖桶数、`commits` 恒等式、机器账号的量计入桶、独立开发者计数，以及**缺 `repoIds` 的旧结构被拒**（`50001`）；**ADR-0023 场景 [9] 另断言旧 `name`/`orgId`/`avatarUrl` 被采集覆盖、`joinedAt`/`description` 不再落盘（本轮命中账号与无事件档案均清除）、全量模式无事件账号档案保留但指标移除**。v1.41 起另直接实例化 `JsonRepoContributionProvider`，断言 **`orgIds` 生效**：带 `orgIds` 时仓库级四项合计 ≡ 同一子集的组织级合计、行数随组织收缩（只筛结果行会让行指标仍含其他组织在同一仓库的贡献）。
- 覆盖的**事件明细**场景（`github-events.json`，GitHub 侧唯一原子事实）：`collector-check.mjs` 断言全量整体替换（9 条）与增量时间窗内落盘（7 条）、幂等键 `kind\|repository\|number` 唯一、重复增量全数跳过、基线残缺可按键补齐、事件字段已剥离 `email` / `commitEmail` / `url`，并给出「事件级 = 组织级 = 账号级」四项合计的恒等式与仓库分桶对照；`identity-check.mjs` 断言由事件派生的组织级与账号级同源（`commits` 恒等式）、`repoIds` 任意组合筛选、账号档案缺失时用事件 `author` 快照兜底。⚠️ 种子的 `seed-data/` **不含** `github-events.json`（首次增量按空基线处理），全量跑一次真实采集后 `data/` 才会生成它。
- 覆盖的**写读一致性**场景（场景 7）：`collector-check.mjs` 直接 `import` 编译产物里的 `isGithubContributionEventArray`，对全量 / 增量 / Bot 三条路径的落盘事件逐个校验，并带一条**负向对照**（缺键 author 必须被判非法），确保写侧形状与 API 读侧校验器不会静默分叉。该场景由一次线上事故反推而来：`AUTHOR_FIELDS` 把 `databaseId / name / email` 放在 `... on User` 片段内，而 **Bot（dependabot 等 GitHub App）不匹配该片段**，响应中这三键**缺席**（`undefined` 而非 `null`），透传落盘后被 `JSON.stringify` 丢键 → `github-events.json data 结构校验未通过` → **所有** GitHub 派生接口（含首页汇总、组织列表）返回 `50001`。修复落在 `github-graphql.source.ts` 的 `toAuthor()`（边界归一化为 `null`）与 `GithubCollectorService.toEvent()`（逐字段兜底），主 fixture 因**不含 Bot 记录**曾漏掉该缺陷，故场景 7 另造临时 fixture 复刻 Bot 形态。⚠️ 原「隔离性」场景在 ADR-0018 后由 **[8]** 顺延为 **[9]**（编号变更，断言未变）。
- 覆盖的**缺时间戳整条拒绝**场景（场景 **[8]**，ADR-0018 决策 4）：另造临时 fixture 三条记录（`#910` 有 `timestamp`、`#911` 为 `null`、`#912` 为空串），跑一次全量后断言 ① 只落 **1** 条事件；② 聚合值只吃 timed（`commits` **4** 而非 13、`pullRequests` **1** 而非 3、`issues` **0** 而非 1、`linesChanged` **12** 而非 15）；③ `.sync-state.json` 的 `untimedEvents === 2` 且 `recordCount === 3`（游标记的是**收到**的条数，不是接受的条数）；④ `WARN` 文案含拒绝数、累计数与前 3 条样例（`kind repository#number`）；⑤ 校验器**负向对照**（`timestamp` 为 `null` / 纯日期 / 垃圾串一律拒，`+08:00` 偏移的合法时刻放行）；⑥ 落盘事件整体过 `isGithubContributionEventArray`。作者刻意用组织账号本身（登录名别名直接命中 `openan-labs` 桶），使聚合断言不依赖归属规则。
- 覆盖的**区间口径**场景（`identity-check.mjs` 场景 **[7]**，ADR-0018，10 项）：① **半开边界**——造 4 条事件夹住 `2026-07-01T16:00:00Z`（北京 7 月 1 日零点）两侧，`15:59:59Z` 不命中、`16:00:00Z` 命中，只中 **#2、#3**；② **无区间 ≡ 全量**——`filterEventsByRange(events, undefined)` 断言**同一引用**（`===`），证明「不带区间 ≡ 全量口径」是实现事实而非语义约定；③ **单侧无界**（只给 `from` ⇒ 上界开放，命中 3）；④ **空区间**（`from == to` 命中 **0**，且不报错）；⑤ `isWithinRange` **三态**（命中 / 早于下界 / 不可解析时间一律 `false`）；⑥ 7 月窗口 `commits` **8** vs 全量 **15**；⑦ **同区间恒等式**——组织级 ≡ 账号级 ≡ 仓库级求和在同一区间下仍成立；⑧ **空区间的桶形状**——3 个 0 值桶且 `views` / `repos` 为空（枚举桶不消失，聚合结果消失）；⑨ 7 月窗口 `repos` 收缩到 `core` + `kernel`（行收缩可观测）；⑩ 校验器正负向对照（`null` / 纯日期 / 垃圾串拒，`+08:00` 通过）。
> ⚠️ **`collector-check` 的 D1 恒等式比对只在全量口径下成立**：基线快照 `github-organizations.json` 是采集器写死的累计值、不带任何区间，拿它去对区间切片后的事件合计必然「漂移」——那不是数据坏了，是口径错了。区间口径下的同一条恒等式由 `identity-check` 场景 **[7]** ⑦ 覆盖（脚本内已就地加注）。

**Confluence 自检**：固定页面记录（含 `bodies` 覆盖正文口径、`views` 覆盖渲染视图取展示名、`users` 覆盖账号查询兜底）在 `apps/api/scripts/fixtures/confluence-records.sample.json`（需求级事实场景在 `confluence-records.requirements.sample.json`，ADR-0021），空结果反例在 `confluence-records.none.json`；`scripts/confluence-check.mjs` 用 `CONFLUENCE_FIXTURE` 指向它们跑**编译产物**，**91 项断言**覆盖：

- **结构选页**：标题 + 祖先链命中 `Requirement Proposal`（且排除 `Releases` 下的同名模板页）、纪要页父页/标题正则命中；
- **两个取数口径**：`Contacts` 列每个 @ 各 1 条（含一行两位联系人）、`Agenda` 段**内** @（段落里的与表格行里的都算）按期去重，同页出席签到段与行动项的 @ 一律不计；
- **四条归属路径**（页面显式字段、`aliases.confluence`、认领边派生 `Person.orgId`、空间兜底）与兜底伪组织 `unattributed`；未归属账号写入 `unattributedAccounts`、纯文本 `@人` 写入 `unresolvedContacts`；
- **展示名兜底顺序**（渲染视图 → 正文 `ri:username` → 创建者 → 账号查询 → accountId，样例中五档各有一个账号）、渲染视图锚点抽取的单元断言（含嵌套标签取纯文本、`Unknown user` 占位与空文本跳过）、以及来源分档计数的日志断言；
- 空间白名单在源层生效（空间外页面不得进入统计）；
- 组织级 = 账号级按 `orgId` 求和的**不变式**（两个维度）；wiki 条目数与 `organizations.json` 等长（无空洞）；
- 幂等（连续两次全量重算结果一致）、`--dry-run` 不落盘；
- 空值兜底：无页命中口径 / 全部纪要页无 `Agenda` 段 / 有 `Agenda` 段却 0 个议题分享人时以非 0 退出、保留既有 `confluence-organizations.json`、状态标记 `failed`；
- 未配置 `CONFLUENCE_SPACES` 时快速失败；脚本结尾比对哈希，确认仓库真实 `data/` 未被触碰。

**个人模式自检**（`scripts/person-check.mjs`，`npm run person:check`，**81 项断言**，ADR-0020/0021/0023）：以合成种子（多认领 / org 兜底 / bot / 半开边界 / 双键账号）跑 dist + 临时 DATA_DIR，覆盖：

- **画像恒等式**：人物级四项 ≡ 名下账号求和、`repos` = `repoIds` 并集大小、仓库分解合计 ≡ 指标四项、Confluence 三项求和；
- **半开边界**：`from` 含 / `to` 不含的事件切片、`from > to` 拒 `40002`、自然人不存在 `40403`；
- **多认领**：认领边 many-to-many 全并（量在每个自然人下全额计入）、`personId` / `account` 二选一违例 `40001`、login / githubId 双键命中；
- **归属口径**：`orgSource: 'person' | 'account'`、未归属伪组织 `orgName=null`、生效归属回落；
- **明细**：事件 `url` 读时派生、截断 + `truncated`、**`summary` 总体信息**（对全部命中聚合，不受 limit 截断影响、跟随半开区间）、需求明细 **wiki `summary` 基本信息**（恒全历史，账号模式取该账号 / 人物模式 ≡ 名下求和）、需求事实 `release=null` 显式给出、baseUrl 未配置时 `url` 空串；
- **降级**：`confluence-requirements.json` 缺失 → 空数组 + `updatedAt=null`（待采集，非 500）；候选池含未认领 / 多认领账号、GitHub 认领 `githubId→login` 读时映射；
- **自然人排行榜**（场景 [8]，ADR-0025）：`/api/person-rank` 返回全量自然人矩阵、GitHub 指标跟随 from/to 切片、Confluence 指标恒全历史、入榜只限自然人且排除 bot、未认领账号不进榜、默认序 commits 降序 + requirements 降序 + personId 升序。

**版本发布自检**（`scripts/release-check.mjs`，`npm run release:check`，**14 项断言**，ADR-0019 / 0024）：以 `JsonRepository` + `JsonRepoReleaseProvider` 的读时派生跑临时 `DATA_DIR`（不联网、不改真实 `data/`），覆盖汇总口径（`totalInScope = repositories.length`）、版本历史按 `publishedAt` 倒序、`latest ≡ releases[0]` 与 `releaseCount ≡ releases.length` 的形状恒等、发布周期派生、仓库查找与字母序。

---

## 6. 安全与凭据管理

| 要求 | 措施 |
| --- | --- |
| 凭据存储 | 仅存于后端环境变量（`.env`，已 `gitignore`）；生产使用密钥管理服务注入 |
| 最小权限 | GitHub Token 仅授予 `public_repo`（公开仓库读）或按需 `repo`（私有仓库读）；Confluence Token 仅授予目标空间的读权限 |
| 前端隔离 | 前端不接触任何凭据；`VITE_` 前缀变量严禁存放密钥 |
| 日志脱敏 | 禁止打印 `Authorization` 头、Token 值、完整响应体；仅记录资源标识与状态码 |
| 传输安全 | 全部使用 HTTPS；校验 TLS 证书 |
| 数据出境 | 采集结果仅落盘到本地 JSON，不向第三方回传 |
| 审计 | `.sync-state.json` 保留采集轨迹，便于追溯数据来源与时点 |

---

## 7. 里程碑与验收标准

### M1 · 阶段一交付（本期）

| 项 | 验收标准 |
| --- | --- |
| 文档 | `docs/` 下五篇文档齐备且相互引用一致 |
| 数据 | 七个 JSON 文件结构符合 04 文档，`schemaVersion = 1` |
| 契约 | 所有接口路径、字段、错误码与 04 文档逐项对齐 |
| 可替换性 | 业务模块无任何数据源引用；API 只读本地 JSON，采集链路（`collector/`）与请求链路完全解耦 |
| 例会台账 | `data/source/meetings.xlsx` 可经 `npm run collect:meetings` 生成结构合法的 `data/meetings.json`；脚本失败时保留旧数据 |

### M2 · 实现落地（下一迭代）

| 项 | 验收标准 |
| --- | --- |
| 前端 | 四个页面按 02 文档渲染完成，全部数据来自接口，无前端硬编码业务数据 |
| 后端 | 九个接口全部可用，响应信封统一，错误码符合 03 文档 |
| 数据 | 首页四项指标、组织贡献、峰会时间线与详情、例会参会矩阵均可正常展示 |
| 质量 | 单元测试覆盖 Service 口径计算与 `JsonRepository` 并发写场景 |
| 性能 | 页面接口本地响应 P95 < 100ms（不含网络） |

### M3 · 阶段二（半自动）

| 项 | 验收标准 |
| --- | --- |
| 采集脚本 | 可手动执行，输出结构完全等于 04 文档定义的 JSON |
| 映射 | 已产出作者 login ↔ `orgId` 映射清单并经运营确认 |
| 降级 | 脚本失败时服务仍可用，展示旧数据 |

### M4 · 阶段三（自动采集）

| 项 | 验收标准 |
| --- | --- |
| 调度 | GitHub 每 6 小时、Confluence 每 12 小时自动采集成功 |
| 限流 | 连续 7 天无因限流导致的采集中断 |
| 缓存 | 采集结果落盘并可被 API 读取；浏览器端无重复请求 |
| 校验 | 结构/数值/波动三类校验生效，异常时保留旧数据并告警 |
| 回滚 | 可在 5 分钟内用部署机 `tar` 备份恢复到任意一天的 `data/` 状态（`12` §3.5） |
| 前端 | **前端与阶段一代码完全一致，无任何改动** |

---

## 8. 风险登记表

| # | 风险 | 影响 | 概率 | 应对措施 | 责任方 |
| --- | --- | --- | --- | --- | --- |
| R1 | 组织在 GitHub / Confluence 命名不一致，贡献无法归并 | 数据失真 | 高 | `aliases` 映射表 + 未匹配贡献归入独立开发者伪组织 + 阶段二人工作业 | 后端 + 运营 |
| R2 | Confluence 标签与"所属组织"字段未规范落地 | 采集结果为空 | 高 | 进入阶段三前先完成标签规范；采集器对空结果告警 | 运营 |
| R3 | GitHub 限流导致采集中断 | 数据不更新 | 中 | 增量采集 + 配额预检 + 读写分离（API 只读落盘数据） | 后端 |
| R4 | 上游口径变更导致数据跳变 | 看板误导决策 | 中 | 波动校验 + 备份恢复（`12` §3.5）+ UI 标注数据更新时间 | 后端 |
| R5 | `linesChanged` 全量采集成本高 | 首采耗时长/耗配额 | 中 | 分仓库分批 + 夜间执行 + PR 级汇总（不做文件级过滤） | 后端 |
| R6 | JSON 文件被并发写损坏 | 服务不可用 | 低 | 原子写 + 串行队列 + 启动校验 + 降级只读 | 后端 |
| R7 | 数据文件未持久化，容器重启丢失更新 | 数据回退 | 中 | 部署强制挂载持久化卷 + 每日全量 `tar` 备份（`10` §4） | 运维 |
| R8 | 组织贡献含敏感商业信息 | 合规风险 | 低 | 仅采集公开仓库与公开页面；私有数据不入库 | 运营 + 安全 |
| R9 | 搜索结果超 1000 条被静默截断（与账号权限无关） | 数据少算 | 中 | 全量对账改逐仓库遍历；增量侧 `total_count ≥ 1000` 告警 | 后端 |
| R10 | 例会台账列名不一致（改名 / 重名 / 空格）产生重复列 | 出席率静默算错；接 Zoom 需重建映射 | 中 | 运营保证列名一致；ADR-0005 标记为已知负债；接 Zoom 前先补 `personId` | 运营 + 后端 |

---

## 9. 附录：演进决策速查

| 决策 | 结论 | 核心理由 |
| --- | --- | --- |
| 前端是否硬编码数据 | 否，全部走后端接口 | 避免阶段三前端全面返工 |
| 存储选型 | JSON 文件 + Repository 抽象 | 规模小、零依赖、可平滑替换 |
| 后端框架 | NestJS | DI 容器让实现可替换；读写分离让采集与请求解耦 |
| GitHub 主用 API | GraphQL 为主、REST 为辅 | 消除 N+1，一次拿到 `additions/deletions` |
| 采集与读取关系 | 读写分离（采集写、接口读） | 上游不可用时看板仍可用 |
| 增量策略 | 全量优先 + 单游标（`lastSyncAt`）+ 每周全量对账；`LOOKBACK_DAYS` 仅兜底 | 兼顾成本、时效与准确性 |
| 采集通道 | 增量 `search` + 全量逐仓库遍历 | 规避单查询 1000 条结果硬上限（与账号权限无关） |
| `linesChanged` 口径 | PR 级 `additions + deletions`，不过滤文件类型 | 可与 GitHub PR 页逐条对账，成本可接受 |
| 未匹配贡献 | 伪组织 `unattributed`，前端以「独立开发者」卡片展示人数与贡献 | 个体开发者规模本身是重要运营指标 |
| 数据异常处理 | 结构校验中止写入，波动校验告警放行 | 既防污染，又不因阈值误判阻断更新 |
| 契约变更入口 | 先改 04 文档，再改代码 | 保证文档是唯一事实来源 |
| 例会参会数据 | Excel 台账 → 采集脚本 → 矩阵 JSON（无主键、不规范化） | 极简交付优先，明知并接受人事稳定性负债（ADR-0005） |

---

## 10. 例会参会数据接入（Excel 台账 → JSON）

> 这是「阶段一 → 阶段二」的第一个**真实落地样本**：数据形态是二维矩阵（见 04 §3.8、ADR-0005），但采集链路完全遵循本文件的读写分离模型。

### 10.1 链路

```mermaid
flowchart LR
  X["data/source/meetings.xlsx<br/>（运营手工维护）"] --> S["apps/api/scripts/import-meetings.ts<br/>（Node + exceljs）"]
  S --> V{"结构校验<br/>行列对齐 & 日期格式?"}
  V -->|否| ABORT["中止写入<br/>ERROR 日志 + 保留旧数据"]
  V -->|是| J["data/meetings.json<br/>（原子写）"]
  J --> A["GET /api/meetings<br/>（只读透传）"]
```

### 10.2 脚本约定

| 项 | 约定 |
| --- | --- |
| 位置 | `apps/api/scripts/import-meetings.ts`（与 `scripts/fixtures/` 同级） |
| 依赖 | `exceljs`（加入 `apps/api` 依赖） |
| 输入 | `data/source/meetings.xlsx`（可用 `MEETINGS_SOURCE_PATH` 或 `--source=` 覆盖；该文件缺失时回退到 `data/source/` 下唯一的 `.xlsx`，以便直接吃用现有中文名台账） |
| 输出 | `data/meetings.json`（信封结构见 04 §1.1，原子写） |
| 调用 | `npm run collect:meetings -w @openan/api` |
| 读取方式 | 首个工作表；第 1 行为表头（`A1` 为日期列标签，`B1..` 为人名），第 2 行起每行一场例会；表头中字面量「出勤人数」的一列**不是成员列**，逐行解析为该场全场实到人数（`participantCount`，可空，ADR-0022） |
| 日期解析 | 兼容 Excel 日期序列号与 `YYYY-MM-DD` / `YYYY/MM/DD` 文本，统一归一化为 `YYYY-MM-DD` |
| 出席判定 | **宽容匹配**：`√` / `✓` / `Y` / `y` / `1` / `是` / `x` / `X` / `出席` → `true`；空与其他值 → `false`（记号以实现时实际台账为准校准，见 10.4）。「出勤人数」列**不参与**出席判定；该列非负整数 → `participantCount`，空 / 非整数 → `null`（非整数告警，不中止导入，ADR-0022） |
| 列序 | 严格保留表头原序；新增成员**追加在末尾**，离场成员**保留列** |
| 行序 | 保留台账原序，**不排序**（ADR-0005） |
| 失败处理 | 行列长度不一致、日期不可解析 → 中止写入并保留旧数据，不生成半成品 |

### 10.3 与其它采集器的异同

| 维度 | GitHub / Confluence 采集 | 例会台账导入 |
| --- | --- | --- |
| 数据源 | 外部 API | 本地 Excel 文件 |
| 认证 | Token（`GITHUB_TOKEN` / `CONFLUENCE_TOKEN`） | 无 |
| 增量 | `lastSyncAt` 游标 + ETag | **全量重算**（台账本身即全量，无需游标） |
| 落盘 | 规范化实体数组 | 二维矩阵（ADR-0005 的特例） |
| 契约影响 | 无 | 无（写入同一 `data/` 目录，接口只读） |

### 10.4 待办

- [ ] 拿到真实 `meetings.xlsx` 后，据实际记号校准 10.2 的**出席判定**映射表，并把最终记号约定回写本节（当前为宽容匹配兜底）。
- [ ] 台账列名一致性由运营保证（无主键，ADR-0005 已知负债）。
