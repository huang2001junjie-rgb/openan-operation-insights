# 11 · 命令汇总（采集 / 校验 / 迁移 / 运行）

本篇是**全仓 npm 命令的唯一汇总入口**，覆盖数据采集、离线校验、一次性迁移、服务与前端构建。
命令的**业务口径**仍以 [04](./04-data-and-api-contract.md) / [07](./07-data-catalog.md) 为准，**部署执行流程**以 [12](./12-deployment-runbook.md)（部署命令 / 日常运维）为准，**部署方案与备份规则**以 [10](./10-deployment-plan.md) 为准；本篇只回答「有哪些命令、怎么跑、跑完看什么」。

> ⚠️ **两台机器的写入规则**（详见 [10 §2](./10-deployment-plan.md)）：**部署机是唯一写入者**——真实采集（`collect:github` / `collect:wiki` / `collect:meetings`）与身份控制台写接口（`ADMIN_TOKEN`）只允许在部署机执行；**开发机只读**——凭据三项留空，只准 `--dry-run` / `collect:wiki:probe` / 四个 `*:check`，且 probe 须把 `DATA_DIR` 指向临时目录。`data/` **整体不入 git**，开发机需要数据时 `scp` 部署机副本、不 commit。

> ⚠️ 仓库根目录的 `NPM_COMMANDS.md` 已收敛为**跳转说明**，不再保留内容副本；本篇是命令的**唯一维护来源**，与各 `package.json` 不一致时以 `package.json` 为准（差异处理见 §8）。

---

## 1. 使用约定

### 1.1 运行方式与前置

- 本仓为 npm workspaces 单仓（`apps/api` + `apps/web`），要求 **Node >= 20**。
- 先在**仓库根目录**执行一次 `npm install`（覆盖两个 workspace）。
- 每条子包命令都有两种等价写法：

```bash
npm run collect:github -w @openan/api     # 根目录写法
cd apps/api && npm run collect:github     # 进入子包写法
```

- **是否需要先构建**：
  - 不带 `:dev` 的采集 / 校验命令运行**编译产物**（`apps/api/dist/`），须先 `npm run build:api`（= `npm run build -w @openan/api` = `nest build`）。
  - 带 `:dev` 的命令用 `ts-node` 直接跑源码，**可跳过构建**（但仍需 `node_modules`）。
  - 前端命令由 Vite / tsc 自行处理，不需要先构建后端。

### 1.2 凭据与环境变量

后端配置全部来自 `apps/api/.env`（模板见 `apps/api/.env.example`）。与命令相关的关键项：

| 变量 | 作用 | 适用命令 |
| --- | --- | --- |
| `DATA_DIR` | JSON 数据目录，相对仓库根或绝对路径（默认 `../../data`） | 全部采集 / 校验 / 服务 |
| `PORT` / `HOST` | API 监听端口 / 地址（`HOST` 留空 = `0.0.0.0`） | `start*`、`dev:api` |
| `ADMIN_TOKEN` | `/api/identity/*` 写接口令牌（长度 ≥ 8；留空 = 写接口禁用） | 服务运行 |
| `GITHUB_TOKEN` | GitHub GraphQL 采集令牌 | `collect:github*` |
| `GITHUB_ORGS` / `GITHUB_REPOS` | 采集范围（组织 / 仓库白名单，逗号分隔） | `collect:github*` |
| `GITHUB_LOOKBACK_DAYS` | 仅当游标缺失 / 损坏时的兜底回溯窗口（天） | `collect:github*` |
| `GITHUB_FIXTURE` | 指向固定记录 JSON 时跳过网络请求（离线全链路） | 自检脚本内部设置 |
| `CONFLUENCE_BASE_URL` / `CONFLUENCE_TOKEN` / `CONFLUENCE_SPACES` | Confluence 站点、令牌、空间白名单（`SPACES` 缺失时采集器直接失败） | `collect:wiki*` |
| `CONFLUENCE_*_TITLE` / `_PATTERN` / `_COLUMN` 等 | 选页与取数口径选择器，留空即用内置默认（ADR-0009） | `collect:wiki*` |
| `MEETINGS_SOURCE_PATH` | 例会台账 xlsx 默认路径（可被 `--source=` 覆盖） | `collect:meetings` |
| `API_BASE` | 冒烟脚本目标地址（默认 `http://localhost:3000/api`） | `smoke` |

> ⚠️ **凭据按机器分配**（[10 §2](./10-deployment-plan.md)）：`ADMIN_TOKEN` / `GITHUB_TOKEN` / `CONFLUENCE_TOKEN` **只在部署机的 `.env` 里填**；开发机三项一律留空（env 校验「要么全填要么全空」，留空不会启动失败，`ADMIN_TOKEN` 空 = 写接口整体 `40301`）。`DATA_DIR` 在开发机跑 probe / 自检时**指向临时目录**，避免污染 `scp` 来的只读副本。

前端仅需 `apps/web/.env` 的 `VITE_API_BASE_URL`（开发期留空走 Vite 代理；同域部署填 `/api`）。⚠️ `VITE_` 前缀变量会被编译进产物，**严禁放凭据**。

### 1.3 构建产物依赖速查

| 命令类别 | 是否需先 `npm run build:api` |
| --- | --- |
| `collect:github` / `:full`、`collect:wiki` / `:full` / `:probe` | ✅ 需要 |
| `collect:github:dev` / `:dev:full`、`collect:wiki:dev` / `:dev:probe` | ❌ 不需要（ts-node） |
| `collect:github:check`、`collect:wiki:check`、`identity:check`、`person:check` | ✅ 需要（脚本直接加载 `dist/`） |
| `collect:meetings`、`backfill:github-repo-ids`、`migrate:github-events-v2`、`migrate:github-accounts-v3`、`prune:meeting-claims` | ❌ 不需要（ts-node / 纯 Node） |
| `smoke` | 需要**已构建并启动**的 API 服务 |

---

## 2. 命令总表

### 2.1 环境、构建与运行

| 命令 | 作用 |
| --- | --- |
| `npm install` | 安装两个 workspace 的全部依赖（根目录执行一次） |
| `npm run dev` | 同时启动后端（api）与前端（web）开发模式（`concurrently`，日志 cyan / magenta 区分） |
| `npm run dev:api` | 仅启动后端开发模式（= `npm run start:dev -w @openan/api`，`nest start --watch`） |
| `npm run dev:web` | 仅启动前端开发模式（= `npm run dev -w @openan/web`，Vite） |
| `npm run build` | 依次构建后端与前端 |
| `npm run build:api` | 仅构建后端（`nest build` → `apps/api/dist`） |
| `npm run build:web` | 仅构建前端（`tsc -b && vite build`） |
| `npm run start` | 以生产模式启动后端（= `npm run start:prod -w @openan/api`，`node dist/main.js`） |
| `npm run typecheck -w @openan/web` | 仅前端类型检查（`tsc --noEmit`） |
| `npm run preview -w @openan/web` | 本地预览前端构建产物（端口 4173） |

### 2.2 数据采集

| 命令 | 采集源 | 模式 | 说明 |
| --- | --- | --- | --- |
| `npm run collect:github` | GitHub | `auto` | 有游标即增量，无游标即全量（首次运行自动全量） |
| `npm run collect:github:full` | GitHub | `full` | 强制全量，**整体替换**事件 / 组织 / 账号 / Release 文件 |
| `npm run collect:github:dev` | GitHub | `auto` | 同上，用 `ts-node` 跑源码 |
| `npm run collect:github:dev:full` | GitHub | `full` | 全量 + ts-node |
| `npm run collect:wiki` | Confluence | `full`（恒全量） | 聚合为整体替换语义，**不支持增量** |
| `npm run collect:wiki:full` | Confluence | `full` | 与 `collect:wiki` 等效（显式模式） |
| `npm run collect:wiki:dev` | Confluence | `full` | 用 `ts-node` 跑源码 |
| `npm run collect:wiki:probe` | Confluence | `full` + `--report-only` | **只读探针**：输出选页与解析报告，不写业务数据文件 |
| `npm run collect:wiki:dev:probe` | Confluence | 同上 | 只读探针 + ts-node |
| `npm run collect:meetings` | 例会台账 | — | 将 `data/source/meetings.xlsx` 全量重算为 `data/meetings.json`（失败保留旧数据） |

### 2.3 数据校验与自检

| 命令 | 对象 | 期望输出（当前） | 联网 / 令牌 |
| --- | --- | --- | --- |
| `npm run collect:github:check` | GitHub 采集写路径 + 落盘结构 + 事件明细 + 纯自动覆盖 | `79/79 通过` | ❌ 不联网、无需 token |
| `npm run collect:wiki:check` | Confluence 选页 / 两维取数 / 归属 / 幂等 / 需求级事实 | `全部通过（91 项）` | ❌ 不联网、无需 token |
| `npm run identity:check` | 身份认领 / 生效归属 / 候选池 / 花名册 / 区间口径 | `73/73 通过` | ❌ 不联网、无需启动服务 |
| `npm run person:check` | 个人模式四个 `/api/person-*` 端点 | `66 通过 / 0 失败` | ❌ 不联网、无需启动服务 |
| `npm run smoke` | 运行中服务的核心端点与响应信封 | `26/26` | ✅ 需先启动 API（可不含外网） |

> ⚠️ 四个 `*:check` 脚本都会把合成种子复制到**系统临时目录**运行，结束前逐字节核对仓库真实 `data/` 未被改动；断言总数**以脚本尾部输出为准**，本篇数字随断言增删而更新（变更历史见 [05 §5.4](./05-integration-roadmap.md)）。

### 2.4 一次性迁移 / 回填

| 命令 | 作用 | 默认行为 |
| --- | --- | --- |
| `npm run backfill:github-repo-ids` | `github-accounts.json` v1 → v2：从 `data/.sync-state.json.personRepos` 回填 `repoIds` | **dry-run**（只报告）；`--write` 落盘 |
| `npm run migrate:github-events-v2` | `github-events.json` 信封 `schemaVersion` 1 → 2（`timestamp` 升必填） | **dry-run**；`--write` 落盘 |
| `npm run migrate:github-accounts-v3` | `github-accounts.json` 信封 `schemaVersion` 2 → 3（ADR-0023 删除人工字段 `joinedAt` / `description`；任一账号仍含人工字段即退出码 1 拒绝） | **dry-run**；`--write` 落盘 |
| `npm run prune:meeting-claims` | 删除 `identity-claims.json` 中全部 `source = 'meeting'` 的认领边（例会已移出认领范围，2026-12-18） | **dry-run**（只报告）；`--write` 落盘（先备份 → 原子替换 → 写后自检） |

> `backfill:github-repo-ids` / `migrate:github-events-v2` / `prune:meeting-claims` 已在现网 `data/` 执行过（`prune:meeting-claims` 于 2026-12-19 在部署机删除 8 条边），保留只为**可复现**与将来重建环境；`migrate:github-accounts-v3` 为 ADR-0023 新增，**待部署机执行**（现网实测无人工字段，可直接抬信封）。执行前后状态见 [ADR-0017](./adr/0017-github-effective-attribution-read-time-derivation.md) / [ADR-0018](./adr/0018-time-range-read-time-slicing.md) / [ADR-0023](./adr/0023-github-accounts-pure-auto.md) / 本文 §5.3、§5.4。

### 2.5 部署相关

部署机上的完整命令序列（Node 换装、apt 代理、`.env`、`npm ci` + build、systemd API、两个采集 timer、**备份 timer**、nginx、验收）**不在本篇重复**，见 [12 §2](./12-deployment-runbook.md)（备份单元见 §2.10，恢复步骤见 §3.5；频率与模式的理由见 [10 §3.2](./10-deployment-plan.md)）。本篇只登记其中被调用的采集命令：

```bash
# 仅部署机（唯一写入者）
npm run collect:wiki:probe -w @openan/api   # Confluence 只读探针，不落盘业务数据（会写抽取快照）
npm run collect:github:check -w @openan/api # GitHub 连通 + token 校验
npm run collect:github -w @openan/api       # 首次采集（无游标即全量）
npm run collect:wiki -w @openan/api         # 首次采集（恒全量）
npm run collect:meetings -w @openan/api     # 例会台账（需先放好 data/source/meetings.xlsx）
```

> 开发机**不执行**上面除前两条以外的命令；需要真实数据时 `scp` 部署机 `data/` 只读副本（[12 §3.3](./12-deployment-runbook.md)）。

### 2.6 按包速查

> 与 §2.1～§2.5 同源，仅为「按包复制」习惯保留；脚本含义以上表为准。

```bash
# 根目录（openan-operation-insights）
npm install
npm run dev              # api + web（日志 cyan / magenta）
npm run dev:api
npm run dev:web
npm run build            # api → web
npm run build:api
npm run build:web
npm run start            # 生产模式后端（node dist/main.js）

# @openan/api
npm run build -w @openan/api                # nest build
npm run start -w @openan/api                # nest start
npm run start:dev -w @openan/api            # nest start --watch
npm run start:prod -w @openan/api           # node dist/main.js
npm run collect:github -w @openan/api       # auto：无游标即全量
npm run collect:github:full -w @openan/api
npm run collect:github:dev -w @openan/api
npm run collect:github:dev:full -w @openan/api
npm run collect:github:check -w @openan/api
npm run collect:wiki -w @openan/api         # 恒全量
npm run collect:wiki:full -w @openan/api
npm run collect:wiki:dev -w @openan/api
npm run collect:wiki:probe -w @openan/api   # --report-only
npm run collect:wiki:dev:probe -w @openan/api
npm run collect:wiki:check -w @openan/api
npm run collect:meetings -w @openan/api
npm run backfill:github-repo-ids -w @openan/api
npm run migrate:github-events-v2 -w @openan/api
npm run migrate:github-accounts-v3 -w @openan/api
npm run prune:meeting-claims -w @openan/api   # 默认 dry-run；加 -- --write 落盘（仅部署机）
npm run identity:check -w @openan/api
npm run person:check -w @openan/api
npm run smoke -w @openan/api                # 需先启动 API

# @openan/web
npm run dev -w @openan/web
npm run build -w @openan/web
npm run preview -w @openan/web
npm run typecheck -w @openan/web
```

---

## 3. 采集命令详解

### 3.1 GitHub（`docs/05` §2）

四个 `collect:github*` 脚本都指向同一个 CLI（`src/collector/github/github-main.ts`），支持两个参数：

| 参数 | 取值 | 说明 |
| --- | --- | --- |
| `--mode=` | `auto`（默认）/ `incremental` / `full` | `auto` 按游标自动判定；显式指定则尊重入参 |
| `--dry-run` | 无值 | 只跑采集与校验，不落盘 |

```bash
# 强制全量 + 只看结果不落盘（根目录写法）
npm run collect:github:full -w @openan/api -- --dry-run
```

- 首次采集前 `github-events.json` / `github-releases.json` **不存在**属预期状态，接口返回 `50001`（启动自检只 WARN）。
- 增量按幂等键 `kind + repository + number` **跳过已存在事件**，因此**修不了已落盘的坏记录**，只能重跑 `:full`（见 [06](./06-known-issues.md)）。
- Releases 每轮（含增量轮）**全量枚举、整体替换**，无增量游标（ADR-0019）。

### 3.2 Confluence（`docs/05` §3）

CLI 为 `src/collector/confluence/confluence-main.ts`，参数：

| 参数 | 说明 |
| --- | --- |
| `--mode=full` | 唯一可用模式；显式传 `incremental` **直接报错**（避免误以为增量已生效） |
| `--dry-run` | 走完解析与自检但不落盘 |
| `--report-only` | 只读探针：`collect:wiki:probe` 即此模式，写抽取快照、不写业务数据文件 |
| `--snapshot` | 写抽取快照（无 npm 别名，需直接调 CLI） |

```bash
# 直接调 CLI 打开快照
node dist/collector/confluence/confluence-main.js --snapshot
```

- 未配置 `CONFLUENCE_SPACES` 会**快速失败**（退出码 1），不会静默跳过。
- 空值口径自检（选到 0 页 / 全部纪要页无 `Agenda` 段 / 有 `Agenda` 段却 0 个分享人）会**中止写入**并保留旧文件。

### 3.3 例会台账（`docs/05` §10）

`collect:meetings`（`scripts/import-meetings.ts`）参数：

| 参数 | 说明 |
| --- | --- |
| `--source=<path>` | 台账路径，优先于 `MEETINGS_SOURCE_PATH` 与默认值 |
| `--out=<path>` | 输出 JSON 路径（默认 `data/meetings.json`） |
| `--dry-run` | 只解析并打印统计，不写盘 |

```bash
npm run collect:meetings -w @openan/api -- --source=data/source/meetings.xlsx --dry-run
```

- 失败时**保留旧 `meetings.json`**；表头按字面量识别，新增列不会破坏解析。

---

## 4. 校验命令详解

### 4.1 四个离线自检（无需网络 / 无需 token）

| 脚本 | 覆盖重点 |
| --- | --- |
| `scripts/collector-check.mjs` | 全量替换 / 增量叠加 / 幂等 / 伪组织补齐 / 邮箱域名归属 / 事件落盘与 D1 恒等式 / Bot 无作者 / **缺时间戳整条拒绝** / **纯自动采集（旧值被采集覆盖、人工字段不保留）**；并 `import` 编译产物校验器做**写读一致性**（含负向对照） |
| `scripts/confluence-check.mjs` | 结构选页（标题 + 祖先链）/ 两个取数口径 / 四条归属路径 / 展示名兜底顺序 / 幂等 / 空值中止 / 需求级事实恒等式 |
| `scripts/identity-check.mjs` | slug 生成 / 跨文件顺序 / 删除级联 / 候选池降级 / 组织花名册派生 / 令牌守卫 / **区间口径**（半开边界、同引用、同区间恒等式） |
| `scripts/person-check.mjs` | 画像恒等 / 半开边界 / 多认领 / 组织兜底 / 事件明细排序与截断 / URL 读时派生 / 需求事实**缺失降级** / 候选池 |

```bash
npm run build -w @openan/api
npm run collect:github:check -w @openan/api
npm run collect:wiki:check -w @openan/api
npm run identity:check -w @openan/api
npm run person:check -w @openan/api
```

> 任脚本以**非 0 退出**即失败；先看尾部 `FAIL` 行定位场景，再按 [05 §5.4](./05-integration-roadmap.md) 的场景清单排查。

### 4.2 冒烟（需运行中的服务）

```bash
npm run dev:api                             # 或 npm run start（需先 build）
npm run smoke -w @openan/api                # 默认 http://localhost:3000/api
API_BASE=http://127.0.0.1:3000/api npm run smoke -w @openan/api
```

- `smoke` 覆盖首页汇总、组织卡、组织 / 个人 / 仓库维度、汇总指标、错误码等 **26** 个用例。
- ⚠️ 仓库维度与个人贡献用例依赖 `github-events.json`，**首次 `collect:github:full` 之前会失败**——这是数据缺失，不是接口缺陷。

### 4.3 数据文件校验（无独立命令）

仓库**没有** `validate:data` 之类的独立校验命令。`data/*.json` 的结构校验发生在：

1. **服务 / 采集器启动时**：`RepositoriesModule` 逐个 `read()` 业务文件并跑 `validators.ts`；失败**不阻断启动**，只 WARN「数据自检未通过（降级只读）」，随后由具体接口返回 `50001`（见 [03 §8](./03-backend-design.md)）。
2. **四个离线自检**：间接校验合成种子与落盘结构是否与读侧校验器同源。

因此「只想验证现有 `data/`」时的实际做法是**启动一次 API（或任意采集 CLI）并看启动日志**：

```bash
npm run start -w @openan/api     # 启动日志中查看自检清单 / WARN / ERROR
```

三个「待采集」文件（`github-events.json`、`github-releases.json`、`confluence-requirements.json`）**缺失属预期**，只 WARN；结构非法或 `schemaVersion` 不符才是 ERROR。

> ⚠️ `data/` **整体不入 git**（[10 §2](./10-deployment-plan.md)）：**新克隆的仓库里没有 `data/`**，此时启动自检会对全部文件报缺失类 WARN、GitHub 侧接口返回 `50001`，属预期状态而非故障。数据来源为部署机 `scp` 或首次采集（[12 §2.5](./12-deployment-runbook.md)）；本机 `data/` 损坏只能靠部署机的每日 `tar` 备份恢复（[12 §3.5](./12-deployment-runbook.md)），`git checkout data/` 已不再可用。

---

## 5. 一次性迁移详解

以上脚本遵循同一套安全设计：**默认 dry-run**、`--write` 才落盘、临时文件 + rename 原子切换、幂等；前两个保留信封 `updatedAt` 原样，`prune:meeting-claims` 则按 `JsonRepository` 的写盘语义把 `updatedAt` 刷成当前时刻（与在控制台逐条解除认领一致）。

### 5.1 `backfill:github-repo-ids`

```bash
npm run backfill:github-repo-ids -w @openan/api            # 只报告
npm run backfill:github-repo-ids -w @openan/api -- --write # 落盘
```

- 数据来源：`data/.sync-state.json` 的 `personRepos`（与 `github.repos` 计数同源，**无需重跑采集器**）。
- 任一账号解析不出仓库集合 → **退出码 1 拒绝写盘**（宁可不回填，也不能让 `repos` 凭空变小）；此时应改跑 `collect:github` 重建集合。
- 已有 `repoIds` 的账号只做一致性核对，重跑不会掩盖既有漂移。

### 5.2 `migrate:github-events-v2`

```bash
npm run migrate:github-events-v2 -w @openan/api            # 只报告
npm run migrate:github-events-v2 -w @openan/api -- --write # 落盘
```

- **只抬信封 `schemaVersion`，记录逐条不动**，也不校验记录。
- 若存量真有缺失 `timestamp` 的记录，抬版本后读侧会 `50001` fail-fast，届时重跑 `collect:github:full`（采集期会整条拒绝缺时间事件并 `WARN` + 游标 `untimedEvents` 计数）。

### 5.3 `prune:meeting-claims`

```bash
npm run prune:meeting-claims -w @openan/api            # 只报告
npm run prune:meeting-claims -w @openan/api -- --write # 落盘
```

- **只删 `source === 'meeting'` 的认领边**，其余边逐字原样保留（含未知字段）；`meetings.json` / `persons.json` / `organizations.json` **一律不动**。
- 结构不符预期即**拒绝猜测**、退出码 1 且不写盘：`schemaVersion ≠ 1`、任一条边缺 `claimId` / `personId` / `source` / `accountKey` / `createdAt`、`data` 不是数组、JSON 非法、文件不存在。
- 写盘前把原文件**逐字节备份**到 `--backup-dir`（默认 `<仓库根>/../backups/manual`，刻意**不在 `data/` 内**，避免被每日 tar 覆盖）；临时文件 + rename 原子替换；写后**回读自检**，不通过则退出码 1 并打印回滚命令。
- 向 `data/.identity-audit.jsonl` 追加 `claim.delete` 审计行（写失败只告警，不影响主操作）；信封 `updatedAt` 刷成当前时刻。
- 幂等：已无 meeting 边时报告 0 条并直接退出，不写盘、不产生备份。
- ⚠️ **只能在部署机执行**（`10` §2 唯一写入者）。可选参数：`--data-dir=`（默认 `<仓库根>/data` 或 `DATA_DIR`）、`--backup-dir=`（默认 `<仓库根>/../backups/manual` 或 `BACKUP_DIR`）。

### 5.4 `migrate:github-accounts-v3`

```bash
npm run migrate:github-accounts-v3 -w @openan/api            # 只报告
npm run migrate:github-accounts-v3 -w @openan/api -- --write # 落盘
```

- **只抬信封 `schemaVersion` 2 → 3，记录逐条不动**（ADR-0023：删除 `joinedAt` / `description` 人工字段）。
- 任一账号仍含 `joinedAt` / `description` → **退出码 1 拒绝写盘**（不静默丢弃可能的人工数据）；先在部署机确认处理后再迁移，或改跑 `collect:github:full` 重建。
- 支持 `DATA_DIR`（与正文其他脚本一致地默认 `<仓库根>/data`）；临时文件 + rename 原子切换、`updatedAt` 原样保留、幂等。
- ⚠️ **只能在部署机执行**（`data/` 不入 git）；开发机只可用临时 `DATA_DIR` 做 dry-run 验证。

---

## 6. 常用组合

### 6.1 新环境首次拉起

```bash
npm install
npm run build
npm run collect:github:check -w @openan/api   # 79/79
npm run collect:wiki:check -w @openan/api     # 91 项
npm run identity:check -w @openan/api         # 73/73
npm run person:check -w @openan/api           # 66 项
npm run collect:github -w @openan/api         # 无游标 → 自动全量
npm run collect:wiki -w @openan/api           # 恒全量
npm run collect:meetings -w @openan/api       # 台账有更新时
```

### 6.2 日常数据更新

```bash
npm run collect:github -w @openan/api         # 增量（6h timer 同款）
npm run collect:wiki -w @openan/api           # 全量（12h timer 同款）
npm run collect:meetings -w @openan/api       # 运营改完 xlsx 后手动
```

### 6.3 提交前 / 发版前

```bash
npm run build
npm run collect:github:check -w @openan/api
npm run collect:wiki:check -w @openan/api
npm run identity:check -w @openan/api
npm run person:check -w @openan/api
npm run smoke -w @openan/api                  # 需已启动 API
```

### 6.4 排障

| 现象 | 先跑什么 |
| --- | --- |
| 首页 / 活跃度整页空白、接口 `50001` | 看启动日志；确认 `github-events.json` 是否存在 → 跑一次 `collect:github:full` |
| 某条事件数据写坏 | 增量修不了 → `collect:github:full` 覆盖重采 |
| Confluence 计数异常 / 选页不对 | `collect:wiki:probe` 看选页与解析报告，再对照 `docs/05` §3 |
| 断言数对不上 | 看脚本尾部 `FAIL` 行，别先改文档 |
| 迁移脚本退出码 1 | 按提示重跑 `collect:github` 重建仓库集合，再回填 |

---

## 7. 命令 ↔ 脚本 ↔ 文档 对照表

| npm script | 实际脚本 / 入口 | 相关文档 |
| --- | --- | --- |
| `collect:github` / `:full` / `:dev` / `:dev:full` | `src/collector/github/github-main.ts`（编译产物 `dist/collector/github/github-main.js`） | 05 §2、07 P9 / P1 / A1、ADR-0017 / 0018 / 0019 |
| `collect:github:check` | `apps/api/scripts/collector-check.mjs` | 05 §5.4、03 §12、ADR-0018 |
| `collect:wiki` / `:full` / `:dev` / `:probe` / `:dev:probe` | `src/collector/confluence/confluence-main.ts` | 05 §3、07 A3 / A7 / P10、ADR-0009 / 0010 / 0011 / 0021 |
| `collect:wiki:check` | `apps/api/scripts/confluence-check.mjs` | 05 §5.4、03 §12 |
| `collect:meetings` | `apps/api/scripts/import-meetings.ts` | 05 §10、07 M1、ADR-0005 / 0022 |
| `identity:check` | `apps/api/scripts/identity-check.mjs` | 05 §5.4、04 §5.3.10～15、ADR-0017 / 0018 |
| `person:check` | `apps/api/scripts/person-check.mjs` | 05 §5.4、ADR-0020 / 0021 |
| `smoke` | `apps/api/scripts/smoke.mjs` | 05 §7 验收、04 §5 |
| `backfill:github-repo-ids` | `apps/api/scripts/backfill-github-repo-ids.mjs` | 04 §1.1、05 §4、07 P2、ADR-0017 决策 15 |
| `migrate:github-events-v2` | `apps/api/scripts/bump-github-events-schema.mjs` | 04 §1.1、06、07 P9、ADR-0018 决策 4 |
| `migrate:github-accounts-v3` | `apps/api/scripts/bump-github-accounts-schema.mjs` | 04 §1.1、07 P2、10 §2/§4、ADR-0023 |
| `prune:meeting-claims` | `apps/api/scripts/prune-meeting-claims.mjs` | 04 §3.10 / §5.3.11 / §5.3.14 ④、07 §2.5 P6、10 §2 / §4 |

> `apps/api/scripts/confluence-probe.mjs` 已于 2026-09-28 废弃（文件头注明），未挂 npm script，**不要使用**；日常口径核对请用 `collect:wiki:probe`。

---

## 8. 已知不一致与维护约定

1. **旧文件已合并**：根目录 `NPM_COMMANDS.md` 现仅保留跳转说明，内容已全部并入本篇。合并时清除的过时表述包括：把 `collect:github` / `collect:wiki` 写成「增量采集」（后者恒全量、`incremental` 直接报错）、`collect:github:check` 期望值 `46/46`（现 `76/76`）、漏登记两个一次性迁移脚本、未说明 `smoke` 需先启动 API。新增 / 改名命令时，**先改 `package.json`，再同步本篇**；不要再在根目录新增第二份命令清单。
2. **断言数在多篇文档中出现过历史值**：`identity:check` 在 [03 §12](./03-backend-design.md) / [ADR-0018](./adr/0018-time-range-read-time-slicing.md) 写 `68`（当时值），[05 §5.4](./05-integration-roadmap.md) 与 v1.41 版本记录为 `71`（当时值）。**当前以本篇 §2.3 为准**，根因排查时以脚本尾部输出为准。
3. **`06` 的收录范围**只含未解决项；命令相关问题若已关闭，不在 `06` 中，按 §9 版本记录追溯。
4. 新增命令的登记要求：
   - 在本篇 §2 对应分类表中加一行（命令 / 作用 / 前置 / 凭据）；
   - 若涉及数据口径或落盘结构，同步 [04](./04-data-and-api-contract.md) 与 [07](./07-data-catalog.md)；
   - 若改变部署执行步骤，同步 [12](./12-deployment-runbook.md)（命令与运维）；若改变规则、频率或备份方案，同步 [10](./10-deployment-plan.md)。