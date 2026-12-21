# 10. 部署方案：机器角色、写入规则与数据备份

**状态**：已定稿（v3.1）｜ **更新日期**：2026-12-21 ｜ **当前部署机**：`linux-openan-0002`（`192.168.1.155`，登录用户 `h00971836`，仓库 `/home/h00971836/openan-operation-insights`）
**关联文档**：[12-deployment-runbook.md](./12-deployment-runbook.md)（**如何部署**：可复制命令与日常运维）、[11-commands.md](./11-commands.md)（全部 npm 命令）、[04-data-and-api-contract.md](./04-data-and-api-contract.md)（落盘契约）、[07-data-catalog.md](./07-data-catalog.md)（数据来源登记）、[08-lan-deployment-guide.md](./08-lan-deployment-guide.md)（**已废除**，仅作原理 / 排障参考）
**本文档用途**：只回答**「为什么这么部署、谁在哪台机器上写、数据怎么保住」**——① 两台机器的写入规则（§2）；② 部署形态与调度频率的决策与理由（§3）；③ 数据风险与备份（§4）。**不包含任何可复制命令**：命令与运维步骤一律在 `12`。

---

## 目录

1. [一句话结论](#1-一句话结论)
2. [机器角色与写入规则](#2-机器角色与写入规则)
3. [部署形态与调度](#3-部署形态与调度)
4. [数据风险与备份](#4-数据风险与备份)
5. [版本记录](#5-版本记录)

---

## 1. 一句话结论

**部署机是唯一写入者；`data/` 不入 git；开发机只读；部署机每日全量 `tar` 备份 `data/`，保留最近 14 份。**

本项目有两个写入来源——**采集脚本**（GitHub / Confluence / 例会台账）与**人工**（身份匹配控制台的写接口、直接编辑 JSON、例会 xlsx）。两台机器都能跑这些命令，因此必须先回答「谁在哪台机器上写」，否则两边会互相覆盖，且 git 会把一边的人工数据回滚掉。

---

## 2. 机器角色与写入规则

### 2.1 角色表

| | 部署机（唯一写入者） | 开发机（只读） |
| --- | --- | --- |
| 采集 | systemd timer：GitHub 增量 6h、Confluence 全量 12h；例会台账手动 `collect:meetings` | **禁止真实采集**；只准 `--dry-run` / `collect:wiki:probe` / 四个 `*:check` |
| 身份控制台写接口 | `ADMIN_TOKEN` **只配这里** | `ADMIN_TOKEN` 留空 ⇒ 写接口整体 `40301` |
| 人工档案 | 直接编辑 `organizations.json` / `summits.json` / `home.json`；上传 `data/source/meetings.xlsx` | 不改（改了也没有生效通道） |
| 采集凭据 | `GITHUB_TOKEN` / `CONFLUENCE_TOKEN` 配齐 | 留空（env 校验「要么全填要么全空」，留空不会启动失败） |
| 代码 | `git pull` + build + restart，**永远不碰 `data/`** | 正常开发 |
| 数据 | 原地持有，是**唯一真相** | 需要时 `scp` 一份只读副本，用完不 commit |
| 备份 | 每日全量 `tar`（§3.3 / §4） | 不参与 |

### 2.2 文件 × 写入者矩阵

| 文件 | 唯一写入者 | 在哪台机器 | 备注 |
| --- | --- | --- | --- |
| `github-events.json` / `github-releases.json` / `github-organizations.json` / `confluence-accounts.json` / `confluence-organizations.json` / `confluence-requirements.json` / `meetings.json` | 采集脚本 | 部署机 | 可由采集器从 API / xlsx 再生（caveats 见 §4.2） |
| `persons.json` / `identity-claims.json` | 身份控制台写接口（`/api/identity/*`） | 部署机 | **不可再生**；每次写操作追加 `data/.identity-audit.jsonl` |
| `organizations.json` / `summits.json` / `home.json` | 人（直接编辑 JSON） | 部署机 | **不可再生** |
| `data/source/meetings.xlsx` | 人（运营维护台账） | 部署机 | **不可再生**；改完跑 `collect:meetings` 生成 `meetings.json` |
| **`github-accounts.json`（纯自动采集，ADR-0023）** | GitHub 采集器（`collect:github`） | 部署机 | 账号档案 + 指标快照；**不可人工编辑**：档案字段按本轮采集结果覆盖，v3 已删除 `joinedAt` / `description` |
| `.sync-state*.json` / `.identity-audit.jsonl` / `.snapshots/` / `data/.*.tmp` | 运行进程 | 部署机 | 运行态，非契约 |

### 2.3 三条硬规则

1. **开发机关掉写能力**：`.env` 里 `ADMIN_TOKEN=`、`GITHUB_TOKEN=`、`CONFLUENCE_TOKEN=` 全部留空。写通道物理上不可用，不靠自觉。
2. **`data/` 不经 git 传输**：仓库里没有 `data/`（`.gitignore` 整目录忽略，含 `data/source/meetings.xlsx`）。开发机需要数据时 `scp` 副本，**不 commit**。
3. **部署机更新代码不覆盖数据**：`git pull` 只动代码文件；`data/` 不在 git 管辖范围内，pull 碰不到它。

### 2.4 为什么 `data/` 必须出库

| 理由 | 说明 |
| --- | --- |
| `git pull` 会覆盖人工数据 | `data/*.json` 在库里时，部署机 `git pull` 会尝试更新它们，而采集器 / 控制台刚改过 ⇒ 冲突，或被库里的旧版本覆盖（等于把最新的认领边回滚） |
| 部署机 `git status` 永远脏 | 采集器每 6h 改一批文件（含每轮覆盖的 `github-accounts.json`）、控制台每次写操作都改 `persons.json` / `identity-claims.json`，部署机无法干净 pull，两边还会互相覆盖 |

出库后的两个代价（必须接受）：

- `git checkout data/` 这类救火命令失效，恢复数据只能靠备份（§4，恢复步骤见 `12` §3.5）。
- **新克隆的仓库没有 `data/`**：启动自检会 WARN、GitHub 侧接口返回 `50001`（首次 `collect:github:full` 之前的预期状态）。数据来源见 `12` §2.5。

### 2.5 人工档案在部署机怎么写

| 数据 | 写入方式 | 生效时间 |
| --- | --- | --- |
| 自然人、认领边（自然人认领账号 = 认领边；组织认领自然人 = `Person.orgId`） | **身份匹配控制台页面**（`/admin/identity`）→ `/api/identity/*` 五个写接口；`ADMIN_TOKEN` 由管理员持守、不共享 | 下一个请求即生效（`JsonRepository` 按文件 mtime 失效，读时派生） |
| `organizations.json` / `summits.json` / `home.json` | **没有写接口**，直接在部署机编辑 JSON | 同上；接口层另有 `CACHE_TTL_SECONDS=300` 内存缓存，最坏等 5 分钟，着急就重启 API |
| `github-accounts.json`（纯自动采集，ADR-0023） | **没有人工写入方式**（控制台只写 `persons.json` / `identity-claims.json`，且该文件不再保留人工字段）；账号归属请走「自然人 + 认领边」（`Person.orgId` + `identity-claims.json`），展示归属按认领边优先派生 | 下一个请求即生效 |
| `data/source/meetings.xlsx` | 上传 xlsx → `npm run collect:meetings -w @openan/api`（手动，不进 cron） | 落盘即生效（同上缓存） |

### 2.6 开发机怎么拿数据、怎么验证

- **看真实最新数据**：`scp` 部署机的 `data/` 到本地，然后 `npm run dev`。新鲜度 = 你什么时候 scp（命令见 `12` §3.3）。
- **验证自己改的派生逻辑**（认领 / 归属 / 区间）：用这份副本跑 `npm run dev` 看页面，或 `npm run smoke -w @openan/api`（需先启动 API）。
- **调采集器口径**：`--dry-run` 或 `collect:wiki:probe`，且 **`DATA_DIR` 指向临时目录**（probe 会写 `data/source/confluence` 抽取快照，会弄脏副本）。
- **四个 `*:check`**：它们**不校验本机 `data/`**，而是把 `apps/api/scripts/fixtures/seed-data/` 的合成种子复制到系统临时目录跑真实落盘，结束前逐字节核对仓库真实 `data/` 未被改动 —— 验的是代码逻辑，离线、无需 token。
- **本机 `data/` 格式对不对**：启动一次 API 看日志（`RepositoriesModule` 逐个读文件并跑 `validators.ts`，失败只 WARN「降级只读」，接口返回 `50001`）；三个「待采集」文件缺失只 WARN，属预期。

---

## 3. 部署形态与调度

### 3.1 形态

| 项 | 决策 | 理由 |
| --- | --- | --- |
| 机器 | **单台内网 Linux VM**（当前 Debian 12），无数据库、无容器编排 | 数据就是本地 JSON 目录，Node 单进程，负载极低；引入容器反而让 `data/` 持久化与备份复杂化 |
| 访问形态 | nginx 同域：静态前端 + `/api` 反代到 `127.0.0.1:3000`，对外 `http://<IP>:80`（**裸 HTTP，无域名无证书**） | 同域即无需 CORS；内网访问，HTTPS 待合规结论（未决项见 §5） |
| API 进程 | systemd `Type=simple` 常驻，`HOST=127.0.0.1` 收敛回环 | 只由本机 nginx 访问，3000 端口不裸露到局域网 |
| 前端 | Vite 构建产物发布到 `/var/www/openan`，一键脚本重发 | 与后端解耦，改前端不用重启 API |
| 凭据 | `apps/api/.env`（`chmod 600`，不入库）；开发机三项留空 | 见 §2.3 |

**前置条件**（不满足则部署做不下去）：内网 VM 且有 sudo；固定内网 IP + 防火墙放行 TCP 80；VM 出网可达 `api.github.com` 与 Confluence；GitHub 与 Confluence 的只读令牌。

### 3.2 采集调度：为什么 GitHub 6h 增量、Confluence 12h 全量

| 来源 | 频率 | 模式 | 为什么是这个频率 / 模式 |
| --- | --- | --- | --- |
| GitHub | 每 **6 小时** | **增量**（`collect:github`，`auto`：有游标即增量） | 采集器有游标与 ETag（`data/.sync-state.json` 的 `lastSyncAt` / `etags`），增量只拉上次之后的新 PR / Issue，**成本低**，所以可以更频繁；6h 是部署期定的节奏（v1.39），不是代码强制 |
| Confluence | 每 **12 小时** | **恒全量**（`collect:wiki`） | Confluence 侧**没有增量实现**：聚合是「按 `orgId` 整体重写」的**全量替换**语义，增量需要先做「按页账本」（未实现，见 ADR-0007），`confluence-main.ts` 显式传 `--mode=incremental` 会直接报错。每轮都要重拉空间页面元数据 + 选中页正文，**成本明显更高**，故降频到 12h |
| 例会台账 | **手动** | `collect:meetings` 全量重算 | 输入是运营维护的 xlsx，变更频率与例会节奏一致（每周一场），定时跑没有意义 |

> 频率都是**部署期决策**，改起来只是改 timer（`OnUnitActiveSec=6h` / `12h`），不动代码。要更实时就把 GitHub 调到 1–2h（注意 5000 req/h 配额与搜索 1000 条截断告警）；Confluence 加密频率前先评估限流。

### 3.3 备份调度

| 项 | 值 |
| --- | --- |
| 范围 | **全量 `data/`**（业务 JSON + `data/source/` + 游标 + 审计流水 + 历史快照） |
| 频率 | 每日 03:30（systemd timer，`Persistent=true`，关机错过会补跑）；人工改完档案后可手动补跑 |
| 保留 | 最近 **14 份**，**按份数**淘汰（不是按天数，避免 timer 失败的日子留下空洞） |
| 位置 | `/home/h00971836/backups/data-YYYY-MM-DD.tar.gz`，目录 `chmod 700`；**不在 `data/` 内、不在仓库内** |
| 单元 | `openan-backup-data.service` / `.timer`（命令见 `12` §2.10） |
| 异地 | 默认不做异地 `scp`（内网机器，先保本机两份以上） |

**「全量 tar」是什么意思**：`tar` 是 Linux 的**打包**工具，`czf` 里的 `z` 是 **gzip 压缩**——所以 `data-YYYY-MM-DD.tar.gz` = 「把整个 `data/` 目录打包成一个文件并压缩」。**全量**指每次都打包**整个目录**，不做「只备变化的部分」（增量备份）；`data/` 实测 0.61 MB，14 份约 10 MB，全量的成本可以忽略，换来的是恢复极简（解压覆盖即可）。详见 §4.1。

---

## 4. 数据风险与备份

### 4.1 备份方案

| 项 | 值 |
| --- | --- |
| 范围 | **全量 `data/`**（业务 JSON + `data/source/` + 游标 `.sync-state*.json` + 审计流水 + 历史快照） |
| 频率 / 保留 / 位置 | 见 §3.3 |
| 体积 | 实测 `data/` 0.61 MB / 18 文件 ⇒ 14 份约 10 MB |

**为什么是全量而不是只备人工文件**：采集产物确实可由采集器再生，但全量备份成本可忽略（0.61 MB），顺带保住采集游标（丢了会退回全量、逐仓库遍历全部 PR / Issue 并撞 API 配额）与历史快照（刻意不改写的留痕，重采不会重建同样的历史）。

**恢复**是**整目录时间点**回滚，不是单文件历史（git 时代能看 diff，现在只能整包回滚）。步骤见 `12` §3.5。

### 4.2 重采 ≠ 无损：三个折扣

采集产物「没了就重采」基本成立，但有三个前提：

1. **源数据可能已经没了**。重采拿到的是「现在还存在的」，不是「当时的」：PR / Issue 被删、Confluence 页面被删或改写，那部分历史永久采不回来（编辑量尤其明显 —— 版本历史没了）。
2. **重采有代价**。`auto` 模式游标丢失即退回全量，打 API 配额、可能撞 1000 条截断告警。
3. **依赖外部可用性**。token 有效、GitHub / Confluence 可达是当前成立、不保证永远成立的前提。

### 4.3 不可再生清单（备案）

以下文件**不可由采集器再生**，丢失只能人工重写：

- `data/persons.json`（自然人档案）
- `data/identity-claims.json`（认领边）
- `data/organizations.json`（组织档案，含人工排位 `displayOrder`）
- `data/summits.json`（峰会时间线与详情）
- `data/home.json`（首页指标人工口径）
- `data/source/meetings.xlsx`（例会台账源文件）
- `data/.snapshots/`（历史快照留痕）

> `data/github-accounts.json` **不在**本清单：自 ADR-0023 起它是纯自动采集产物（v3 删除 `joinedAt` / `description`，采集覆盖旧值），可由 `collect:github:full` 重采再生（caveats 见 §4.2）；全量 `tar` 仍覆盖它，但不再有「人工字段不可再生」这一项。

> 上一版（v1.x §5）的清单**漏了 `persons.json` 与 `identity-claims.json`**，本版补齐（`docs/09` §3.5 已登记该缺口）。

### 4.4 已知缺口：自动快照机制并未实现

`docs/01` §11 目录树、`docs/05` §5.2 与 `docs/07` §2.2 都写着「每次写入前自动把旧文件复制为 `data/.snapshots/<文件名>.<时间戳>.json`，保留最近 7 份，回滚 = 复制回原文件名」，`collector-check.mjs` 的注释也假设该目录存在。**实际代码里没有这套机制**：

- `apps/api/src/repositories/json-repository.ts` 只有「临时文件 + `rename` 原子替换」，**无任何快照逻辑**；
- 唯一叫 snapshot 的是 `writeConfluenceSnapshot` → `data/source/confluence/`，那是采集抽取快照，不是回滚用；
- `data/.snapshots/` **确实存在**，但只有**历史留痕**：开发机主检出里有 `20260921-185138` 与 `pre-contributor-rerun` 两个目录（各含一份带已退休枚举的 `organizations.json`，见 `07` §2.1 H1）与一个 `dry-run-output.log`。它们不是自动机制产物 —— 当前代码不会往这里写任何东西，新环境不会自动生成该目录。

结论：**原子写只防「半截 JSON」，不防误删 / 写坏 / 整盘丢失**；`tar` 备份是当前**唯一**回滚手段。历史快照目录仍须保留（环比与漂移比对依赖它），但不要再假设「写入前会自动留一份」。要不要补实现自动快照，另立任务（本文档不夹带功能实现）。

---

## 5. 版本记录

| 版本 | 日期 | 变更 |
| --- | --- | --- |
| v3.1 | 2026-12-21 | **`github-accounts.json` 收敛为纯自动采集产物（[ADR-0023](./adr/0023-github-accounts-pure-auto.md)）**：① §2.2 写入者矩阵改为「GitHub 采集器唯一写入、不可人工编辑」（v3 删除 `joinedAt` / `description`，档案字段采集覆盖）；② §2.4 删除「混合文件无法跨机协作」理由（`data/` 出库理由改为「人工数据回滚」与「部署机 `git status` 永远脏」两条）；③ §2.5 删除 `github-accounts.json` 人工字段写入方式，账号归属一律走「自然人 + 认领边」；④ §4.3 不可再生清单移除「`github-accounts.json` 的人工字段」，改为说明该文件可由全量采集再生。**本条仅为 `10` 文档同步**；代码 / 契约 / 自检变更见 README v1.53 与 ADR-0023 |
| v3.0 | 2026-12-17 | **拆分**：本文档收敛为**纯方案**（机器角色与写入规则 / 部署形态与调度 / 数据风险与备份），**删除**原 §3「需要向同事索要的资源（清单 A）」与 §4「需要向同事确认的问题（清单 B）」，**移出**全部可复制命令与日常运维（原 §5 部署命令、§6 日常运维、§8 信息采集清单 → 新建 [12-deployment-runbook.md](./12-deployment-runbook.md)）。新增 §3「部署形态与调度」：形态决策表、前置条件一句话、**采集调度理由**（GitHub 6h 增量有游标成本低；Confluence 恒全量因聚合是全量替换语义、增量需按页账本未实现、`--mode=incremental` 直接报错）、备份调度与「全量 tar = 打包 + gzip 压缩、每次整目录」的说明。§2.2 / §2.5 / §4.3 补记 `github-accounts.json` 的人工字段边界（控制台**不写**该文件，人工字段与账号级 `orgId` 只能直接编辑 JSON） |
| v2.0 | 2026-12-16 | **推翻重写**。① 新增「机器角色与写入规则」：定死「部署机唯一写入者 / `data/` 不入 git / 开发机只读」，含角色表、文件 × 写入者矩阵、三条硬规则、`data/` 出库的三个理由与两个代价、人工档案在部署机的写入方式、开发机取数与验证方式。② `.gitignore` 改为整目录忽略 `data/`（含 `data/source/meetings.xlsx`），`git rm -r --cached data` 移出索引（工作区文件保留）。③ 由「不备份决策」改为「数据风险与备份」：每日全量 `tar`（保留 14 份、按份数淘汰、`.tmp` + `mv`、`tar tzf` 自检、`Persistent=true`）；不可再生清单补 `persons.json` / `identity-claims.json`（v1.x 漏备案）；新增「重采 ≠ 无损」三个折扣与「自动快照机制并未实现」。④ 新增「数据初始化」（clone 后仓库无 `data/`，二选一：scp 或从零采集，并注明从零采集不产出人工档案）。⑤ 补 `data/` 体积实测（0.61 MB / 18 文件）。**未改代码、接口契约与部署机上的既有单元** |
| v1.3 | 2026-11-28 | **08 文档已废除**：关联文档行、「照 08 实操」的指针统一改指本文档，并注明 08 仅作原理 / 排障参考；明确当前部署机为 `linux-openan-0002`（`192.168.1.155`） |
| v1.2 | 2026-11-19 | 新增「部署命令执行记录」：基于 linux-openan-0002 实测事实（Node 20 换装、apt 代理、标准 Debian nginx 布局、直连出网免代码改动、HOST=127.0.0.1 收敛）裁剪出 10 步完整可执行命令，标注执行状态；记录 DHCP 保留 / Confluence 地址 / 合规确认三项遗留 |
| v1.1 | 2026-11-18 | 新增「部署机信息采集清单」：提供一键采集脚本（11 项只读检查，输出 `deploy-facts.txt`）与逐项判读表 |
| v1.0 | 2026-11-17 | 初始版本：2026-11-17 部署规划收敛后建立，单独列出「资源申请」（清单 A）与「待确认问题」（清单 B）两节供对外索要资源使用；记录已定案部署决策背景、落地动作摘要与不备份决策的手工文件备案 |

### 未决项（v2.0 起保留，无外部答复则维持现状）

- 内网裸 HTTP（`IP:80`）是否合规、是否必须 HTTPS；是否有统一网关 / 内网域名可挂载。
- VM 出网策略细节（直连或代理白名单）、`CONFLUENCE_BASE_URL` 在 VM 网络里用哪个地址、Confluence 令牌是否按来源 IP 限制。
- 80 端口是否需要申请 / 备案；DHCP 拿到的 `192.168.1.155` 是否做保留（重启后 IP 变则访问地址失效）。
- VM 是否有系统级磁盘快照（若有，只是**第二道**兜底，不替代 §4 的应用层备份）。
