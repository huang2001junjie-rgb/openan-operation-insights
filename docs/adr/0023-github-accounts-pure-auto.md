# ADR-0023：`github-accounts.json` 收敛为纯自动采集产物（删除人工字段 + 采集覆盖 + `schemaVersion` 2→3）

> **修订（2026-12-21）**：文中作为「历史写侧」提到的 `backfill-github-repo-ids.mjs` **已从仓库移除**（决策 15 的 v1→v2 回填早已执行完毕，见 `README §9` v1.54）；本 ADR 新增的 `migrate:github-accounts-v3` 保留，并已于 2026-12-21 在部署机执行（59 条账号、两个字段实测 0 次出现，只抬信封）。

- **状态**：✅ 已接受（2026-12-21）
- **日期**：2026-12-21
- **关联文档**：04 §1.1 / §3.7 / §4.5 / §5.3.8 / §5.3.11 / §6.1.1；07 §1.5 P2 / §2.1 P2 / §3.2；10 §2.2 / §2.4 / §2.5 / §4.3；12 §3.2；01 §8 / §11；03 §5.2；05 §2 / §5.3 / §5.4；11 §1.3 / §2.4 / §5.4 / §6.1 / §7；CONTEXT.md（贡献者 / 唯一写入者）；README §5 / §9；ADR-0002（档案优先前提修订）、ADR-0014（人工 orgId 注记修订）
- **决策者**：项目负责人

## 背景

`data/github-accounts.json` 在契约与文档中被描述为「人工维护档案 + 采集回填指标」的**混合文件**：`Contributor` 保留 `joinedAt?` / `description?` 两个纯人工字段，`mergeContributors` 对 `name` / `orgId` / `avatarUrl` 采用「已有值优先」（人工优先）；`10 §4.3` 据此把「人工字段」列入不可再生清单。

2026-12-17 对现网副本（`updatedAt: 2026-11-03T03:35:43.576Z`，40 条）核实：

| 检查 | 结果 |
| --- | --- |
| 字段集合 | 每条仅 `contributorId` / `githubId` / `name` / `orgId` / `avatarUrl` / `github`（采集字段） |
| `joinedAt` / `description` | 出现次数均为 **0** |
| `github` 指标 | 40/40 与 `github-events.json` 重算一致，`repos ≡ repoIds.length` 40/40 |
| `githubId` / `avatarUrl` | 与事件 author 快照 0 差异 |
| `name` | 39/40 与事件最新 author 快照一致；唯一差异 `zhangwenjun-huawei` 为旧 `existing.name \|\| author.name` 规则锁死采集误值（`account.name = login`，68 条事件 author.name 均为 `WenjunZhang`），非人工写入 |
| `orgId` | `null:16 / huawei:19 / cmcc:4 / zte:1`，与组织 `emailDomains` 配置一致，无未知 orgId（邮箱不落盘，无法离线逐条区分邮箱命中与人工同值，无任何人工痕迹） |

写入侧核查：运行期唯一写侧是 `GithubCollectorService.mergeContributors`（`github-collector.service.ts:692`）；`backfill-github-repo-ids.mjs` 只补 v2 的 `repoIds`；身份控制台 `/api/identity/*` 只写 `persons.json` / `identity-claims.json`，不写本文件。

读取侧核查：`joinedAt` / `description` 无任何 provider / service / 前端逻辑消费，仅被 `deriveGithubFromEvents` 的 `...dossier` 原样透传；实际使用的 `name` / `avatarUrl` / `githubId` / `orgId` 全部是采集值，其中 `orgId` 自 ADR-0017 起只是生效归属的第二优先级兜底（人工归属应以认领边 + `Person.orgId` 表达）。

因此「混合」只是机制上的历史余量，数据上是纯自动的；它带来三项实际成本：文档与备份清单把无人使用的人工能力当承诺、`existing.name` 锁死过期采集值（如 `zhangwenjun-huawei`）、离线自检未覆盖人工保留语义却留下死字段。

## 决策

| # | 问题 | 决策 |
| --- | --- | --- |
| 1 | 文件定位 | `github-accounts.json` 定位为 **GitHub 采集器唯一写入的纯自动采集产物**（账号档案 + `github` 基线快照）；不接受人工编辑 |
| 2 | 人工字段 | 从 `Contributor` 契约删除 `joinedAt` / `description`（API 类型、前端类型镜像、`validators.isContributor` 同步删除）；**不保留**「死字段」 |
| 3 | 档案字段合并 | `mergeContributors` 改为**采集覆盖**：本轮命中账号以采集结果覆盖 `name` / `orgId` / `avatarUrl`（`orgId` 允许从有组织变回 `null`；`githubId` 仍 `author.githubId ?? existing.githubId`）；显式重建标准字段，旧文件残留的人工/未知字段在落盘时丢弃 |
| 4 | 人工归属通道 | 账号级 `orgId` 仅是**采集口径兜底**；人工归属一律走身份控制台的「自然人 + 认领边」（`Person.orgId` + `identity-claims.json`），展示按 `effectiveOrgId = Person.orgId ?? orgId ?? 'unattributed'` 读时派生（ADR-0017 继续有效） |
| 5 | 全量模式无事件账号 | 保留档案条目（与既有行为一致），仅移除 `github` 指标；条目字段为上次采集值，**不再含人工字段**。是否全量重建时直接移除无事件账号另立议题，本轮不做 |
| 6 | `schemaVersion` | `github-accounts.json` **2 → 3**（删除契约字段属落盘结构不兼容变更，按 `04 §1.1` 升版）；`entities.ts` / `validators.ts` / `repositories.module.ts`（期望 3）/ 数据信封 / `seed-data/github-accounts.json` 五处同批原子切换，前端 `types/contract.ts` 镜像同步 |
| 7 | 存量迁移 | 新增 `npm run migrate:github-accounts-v3`（`apps/api/scripts/bump-github-accounts-schema.mjs`）：默认 dry-run、`--write` 落盘、只抬信封、`updatedAt` 原样、幂等；任一条仍含 `joinedAt` / `description` 即退出码 1 拒绝静默丢弃。**只能在部署机执行**（`data/` 不入 git）；当前实测人工字段 0 条，可直接抬信封，或改跑 `collect:github:full` |
| 8 | 备份清单 | `10 §4.3` 不可再生清单移除「`github-accounts.json` 的人工字段」；该文件可由全量采集再生（保留 `重采 ≠ 无损` 通用提醒），全量 `tar` 仍覆盖它 |
| 9 | 离线自检 | `collector-check.mjs` 新增场景断言旧 `name`/`orgId`/`avatarUrl` 被采集覆盖、`joinedAt`/`description` 不再落盘；`identity-check` / `person-check` 夹具同步升 v3，旧结构缺 `repoIds` 仍在 v3 信封下被拒 |
| 10 | 文档与注释 | 同步 `04` / `07` / `10` / `12` / `01` / `03` / `05` / `08` / `11` / `README` / `CONTEXT.md`，修正 `entities.ts` 与 `04` 的「人工维护值」误注释；ADR-0002「档案优先」前提与 ADR-0014「人工 orgId」注记就地加修订 |

## 理由与取舍

- **为什么删除而不是保留字段但取消人工优先**：保留 `joinedAt` / `description` 会继续让契约、文档和备份清单声称一个没有写入口、没有读逻辑的能力；直接删除与现网数据（0 条）一致，且升 v3 让漏改在启动自检 fail-fast。
- **为什么采集覆盖**：人工纠正展示名/归属的需求已由「自然人档案 `displayName` + 认领边 + `Person.orgId`」承担；账号级「已有值优先」只会让过期采集值永久锁死（`zhangwenjun-huawei` 实证）。若未来确需运营校对展示名，应显式新增字段与写接口，而非隐式保留。
- **为什么全量模式不直接丢弃无事件账号**：`candidate.service.ts` 的 GitHub 候选池只读账号档案；直接移除无事件账号可能让已认领账号从候选池消失，属独立的行为变更，不与本次契约收敛捆绑。
- **为什么不选「维持混合只写文档」**：现网无人使用人工字段，维持混合仍需为不存在的人工值保留备份承诺与测试语义，收益为零。

## 后果

- **契约（破坏性，落盘）**：`Contributor` 删除 `joinedAt` / `description`；`github-accounts.json` 升 **v3**；`ContributorContributionView` 出参不再包含这两个字段（现网数据本就没有）。`data/github-accounts.json` 在部署机执行迁移 / 重采前，新代码读到 v2 会 `50001` fail-fast——部署时须先备份、停 API、切代码并迁移信封后再启动。
- **采集器**：`mergeContributors` 覆盖旧值并清除未知字段；`github` 指标全量与增量语义不变；全量模式无事件账号保留档案并移除指标。
- **离线自检**：`collector:github:check` 76/76 → **79/79**（新增场景 [9] 3 项）；`identity:check` 73/73、`person:check` 66、`collect:wiki:check` 91 保持通过（夹具升 v3）。
- **数据与备份**：部署机 `data/github-accounts.json` 需执行 `migrate:github-accounts-v3`（dry-run → `--write`）或 `collect:github:full`；执行前按 `10 §4` 先备份；`10 §4.3` 不可再生清单删除账号人工字段。
- **不变**：`effectiveOrgId = Person.orgId ?? orgId ?? 'unattributed'` 的读时派生与认领优先规则不变（ADR-0017）；`github-events.json` 仍是 GitHub 侧唯一原子事实；`github-accounts.json` 的 `github` 指标 / `repoIds` 继续作基线快照；`persons.json` / `identity-claims.json` 的人工归属通道不变。
