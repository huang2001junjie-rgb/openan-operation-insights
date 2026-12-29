# 13. 代码行数统计口径（Code Lines）

**状态**：已定稿（v1.3）｜ **更新日期**：2026-12-29
**关联文档**：[04-data-and-api-contract.md](./04-data-and-api-contract.md)（`code-lines.json` / `GET /api/code-lines` / 组织卡 `codeLines`）、[07-data-catalog.md](./07-data-catalog.md)（H12 / A15 / P11）、[02-frontend-design.md](./02-frontend-design.md)（首页组织卡）、[05-integration-roadmap.md](./05-integration-roadmap.md)（采集与调度）、[11-commands.md](./11-commands.md)（`collect:code-lines` / `code-lines:check`）
**本文档用途**：把「代码行数」的口径写死，回答三个问题——**两个变量怎么定义、怎么量**；**组织归属怎么来**；以及它与看板既有的「代码变更量（PR churn）」为什么不能混用。

---

## 1. 一句话结论

> **`codeLines.totalLines = codeLines.nonTestLines + codeLines.testLines`**
>
> 「非测试物理行」与「测试物理行」是同一批**计入文件**的完备划分，两者相加恒等于总行数。
> 总行数只取决于**文件范围 + 快照**；测试/非测试怎么分，只改变两列的比例，不改变总量。
>
> **组织归属**用同一批文件跑 `git blame`，把当前每一行归给最后修改者：
> `Σ 各组织 codeLines + unattributed ≡ 总行数`。

---

## 2. 两个变量

| 变量 | 定义 | 量法 |
| --- | --- | --- |
| `nonTestLines` | **非测试物理行**：不在 `test/` / `tests/` 目录下的计入文件 | 逐文件数**物理行**后求和 |
| `testLines` | **测试物理行**：`test/` / `tests/` 目录下、且扩展名属于**代码语言**的文件 | 逐文件数**物理行**后求和 |
| `totalLines` | **总行数** | `nonTestLines + testLines`（落盘时校验该恒等式） |

`share = totalLines ÷ Σ totalLines`（读时派生，0~1）；前端按百分比展示。

---

## 3. 物理行

- 一行以换行符 `\n` 结束；
- **最后一行没有换行符也计 1 行**（等价于 `wc -l` 再补末尾残行）；
- **空行、注释行都计入**；
- 二进制文件（内容前 8KB 含 NUL 字节）不计。

> 注意：这里刻意**不区分** code / comment / blank。引用「代码行数」时，必须同时说明是**物理行**还是**非空代码行**；本口径是物理行。

---

## 4. 文件范围（universe）

### 4.1 纳入

- git 跟踪的**文本文件**：源码、文档、配置、脚本；
- 文档与配置**计入非测试列**（例如 Markdown、YAML、Shell、Dockerfile）。

### 4.2 排除

| 类别 | 排除规则 | 原因 |
| --- | --- | --- |
| 锁文件 | `*.lock`（`uv.lock` / `poetry.lock` / `yarn.lock` 等）恒不计入 | 机器生成、且体积巨大 |
| 大 JSON 生成数据 | **体积 > `--json-max-kb`（默认 100 KB）的 `.json` 不计入**；≤ 阈值的配置类 JSON 计入 | `openan-demo` 的两个 `expanded_dataset.json` 各 90,926 行、`a2a-t-corpus/suites/*.json` 约 10 万行，不排除会把总量抬到 160 万以上；小配置 JSON（`package.json`、`tsconfig.json`、i18n 片段）按文本行计入，与参考表对账一致 |
| 依赖/构建目录 | `node_modules`、`dist`、`build`、`coverage`、`.venv`、`venv`、`vendor`、`third_party`、`.next`、`.nuxt`、`.cache`、`__pycache__`、`.git`、`.idea`、`.vscode` | 第三方或构建产物 |
| 媒体/二进制 | 图片、字体、压缩包、PDF、Office、可执行文件、音视频；内容前 8KB 含 NUL 的文件 | 无「行」概念 |
| 测试目录中的非代码文件 | `tests/**/*.sh`、`tests/**/*.md`、`tests/**/*.json` 等 | 与参考表对账结果一致：测试列只算**代码语言**的测试文件；shell e2e、fixtures 不计入任何一列 |

> ⚠️ **JSON 阈值是本口径最主要的校准旋钮**：实测「全部 JSON 不计」总量 1,245,881（比参考表低 2.6%），「>100KB 的 JSON 不计」总量 1,301,241（比参考表高 1.7%）。参考表落在两者之间，说明它既排除了大生成数据集、又保留了部分中等体积 JSON。**如果后续表格给出明确规则，以表格为准调整 `--json-max-kb`。**

> ⚠️ **测试目录里的 shell e2e 既不算测试、也不算非测试**。这是参考表 `openan-installation`（非测试 42,238 / 测试 4,595）能对上的关键；如果未来口径改成「shell e2e 算非测试」，`openan-installation` 会多出约 1.9 万行，总量随之变化。

---

## 5. 测试 / 非测试划分

### 5.1 测试（`testLines`）

同时满足：

1. 相对路径中**任一目录段**为 `test` 或 `tests`（大小写不敏感）；
2. 扩展名属于**代码语言**：
   `py` / `java` / `js` / `jsx` / `ts` / `tsx` / `vue` / `go` / `rs` / `c` / `h` / `cc` / `cpp` / `hpp` / `cs` / `kt` / `kts` / `scala` / `rb` / `php` / `swift` / `m` / `sql` / `lua` / `dart` / `pl` / `r`。

当前**不**把 `spec/`、`specs/`、`e2e/`、`__tests__/` 目录或 `*.test.*` / `*.spec.*` 文件名计入测试列。若未来纳入，只会把行从非测试列挪到测试列，**总量不变**。

### 5.2 非测试（`nonTestLines`）

其余所有**计入文件**（含文档、配置、非测试目录下的脚本）。

---

## 6. 组织归属（git blame）

### 6.1 采集端

对**同一批计入文件**逐个执行：

```bash
git blame -w -C -C --line-porcelain <commit> -- <path>
```

- `-w`：忽略纯空白改动（格式化 / 缩进不夺走归属）；
- `-C -C`：跟随文件移动 / 复制（重命名、搬目录不夺走归属）；
- 归属口径 = **当前行的最后修改者**（blame 默认语义），**不是**「谁写的第一版」；
- 逐文件解析 `author-mail`，按邮箱聚合行数；
- 若某文件 blame 行数与物理行数不一致（极少见），整文件归 `unresolved` 并计数告警，**保证 `Σ authors[].lines ≡ totalLines`**（不一致即拒绝落盘）。

采集端只落 `authors[]`（不落完整邮箱，遵循 ADR-0017 D3「邮箱不落盘」）：

| 字段 | 说明 |
| --- | --- |
| `authorKey` | 邮箱 sha1 前 16 位（匿名 key）；`unresolved` = blame 失败 / 无 git 历史 |
| `login` | 来自 `12345+login@users.noreply.github.com` 或 `login@users.noreply.github.com`；解析不到为 `null` |
| `githubId` | noreply 邮箱前缀里的数字账号 ID；解析不到为 `null` |
| `emailDomain` | 企业邮箱域名（noreply 为 `null`） |
| `lines` | 该作者在快照中拥有的当前行数 |

### 6.2 读时派生（组织）

`GET /api/code-lines` 出参 `byOrg[]`，归属链与 ADR-0017 的生效归属同构：

1. `githubId` / `login` → `github-accounts.json` 账号 → 认领边（`source=github`，`accountKey=githubId`）→ `Person.orgId`；
2. 回落账号档案的**采集口径** `orgId`；
3. 回落 `emailDomain` → `organizations.json` 的 `emailDomains`；
4. 都解析不到 → 伪组织 `unattributed`（独立开发者）。

恒等式：`Σ byOrg[].lines === totals.totalLines`（由「作者行数合计 ≡ 仓库总行数」+「每个作者必落到唯一组织」共同保证）。
未归属占比 > 5% 时接口打 WARN，并列出主要邮箱域名（补 `emailDomains` 或认领边即可归属）。

### 6.3 展示

- **组织卡（首页）**：GitHub 区块第一格由「代码变更量」**换成「代码行数」**，只给**总行数**（不拆测试 / 非测试）；
- 快照缺失 / 损坏时该格显示「—」（**不用 0 冒充**），hover 说明口径与快照时间；
- 组织卡上的 `提交数` / `贡献人数` 与 top3 仍来自事件明细（churn 侧），与代码行数**不同源、不可相加**。

---

## 7. 快照与增量刷新

### 7.1 快照

- 每个仓库记录 **`commit`（SHA）**；
- 同一份数据文件共用一个 **`snapshotAt`（ISO 8601 时刻）**；
- 解析 commit：默认 `GET /repos/{owner}/{repo}/commits?until=<snapshotAt>&per_page=1`（同一天重跑稳定）；
  `--head` 时跳过 API、直接 `git ls-remote` 取各仓库当前 HEAD（API 配额耗尽或要求与 HEAD 一致时用）；
- 对外口径应冻结在 **release / 固定日期**，不要让「当前 main」的滚动值直接对外。

### 7.2 增量（默认路径，秒级）

全量 `clone + blame` 20 个仓库要 30 分钟以上，**不能挂到 GitHub 6 小时采集上**，故默认走增量：

| 部件 | 位置 | 作用 |
| --- | --- | --- |
| bare mirror | `.cache/code-lines-mirrors/<owner>__<repo>.git`（`--mirror-dir` 可改） | 保留完整历史，blame 依赖它；每次只 `git fetch --prune`（只传新对象） |
| 逐文件归属缓存 | `data/.code-lines-cache.json`（`--cache-file` 可改） | 每仓库 `commit` + `rulesHash` + `{ path → { test, lines, authors } }`；**只存 `authorKey`，不存邮箱** |

每次运行：

1. mirror `fetch` → 解析目标 commit；
2. `git ls-tree -r -l <commit>` 取**全部** blob 与体积 → **统计范围每次重新判定**（文件增删、体积阈值都按本次 commit）；
3. 若缓存可用（`rulesHash` 一致、上次 commit 是本次 commit 的祖先、未传 `--full`）：
   `git diff --name-only -M <上次> <本次>` 得到变化文件，**只对变化文件重跑 blame**，其余直接复用缓存；
4. 逐文件聚合 → 每仓库 `authors[]`（恒有 `Σ authors.lines ≡ totalLines`）。

**为什么只重算变化文件是安全的**：blame 归因只取决于该文件自身的历史；本次 commit 没碰到的文件，其 blame 结果与上次完全一致（`-C -C` 也只在「该文件被改动过的提交」里找移动来源）。

**触发全量重算**（自动）：缓存缺失 / `rulesHash` 变了（口径参数如 `--json-max-kb`、排除规则、blame 参数）/ 上次 commit 不是本次的祖先（历史被改写）/ 显式 `--full`。

实测（governance 仓库）：首次 5 文件全量 blame；第二次 **复用 5 / 重算 0**。日常 6 小时窗口通常只有几十个文件变化 ⇒ **秒级**。

### 7.3 调度建议

- 与 GitHub 采集同节奏：GitHub 增量 timer（6h）跑完后接一次 `collect:code-lines`（增量，秒级）；
- 发版 / 口径调整时用 `--full` 跑一次全量（约 30 分钟，建议夜间）；
- mirror 目录可随时删除（会自动重建，只是那一次会退化成全量）。

---

## 8. 数据与接口

### 8.1 落盘 `data/code-lines.json`（`schemaVersion: 2`）

```json
{
  "schemaVersion": 2,
  "updatedAt": "2026-12-29T06:00:00.000Z",
  "data": {
    "snapshotAt": "2026-12-29T05:59:59.000Z",
    "repos": [
      {
        "repoId": "project-openan/registry-center",
        "commit": "46ee480700a8d2115733b18bd702933311eb1fcf",
        "nonTestLines": 44653,
        "testLines": 53864,
        "totalLines": 98517,
        "files": 412,
        "authors": [
          { "authorKey": "373f2947256512c5", "login": null, "githubId": null, "emailDomain": "huawei.com", "lines": 50596 }
        ]
      }
    ]
  }
}
```

落盘只存**计数 + 快照 + 作者行数**；`totals`、`share`、`byOrg` 全部读时派生，不落盘（避免双写漂移）。

### 8.2 接口 `GET /api/code-lines`

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `snapshotAt` | string | 快照时间 |
| `repos` | `CodeLinesRepoView[]` | 按 `totalLines` 降序；每项含 `share`（0~1）与 `authors[]` |
| `totals` | `{ nonTestLines, testLines, totalLines }` | 全社区合计 |
| `byOrg` | `{ orgId, lines }[]` | 组织维度（lines 降序；含伪组织 `unattributed`） |
| `updatedAt` | string | 数据文件信封 `updatedAt` |

### 8.3 组织卡

`GET /api/organizations?scope=contributing` 每张卡追加：

| 字段 | 说明 |
| --- | --- |
| `codeLines` | 该组织的代码行数（存量归属）；快照不可用时为 `null` |
| `codeLinesSnapshotAt` | 快照时间；不可用时为 `null` |

---

## 9. 采集与校验命令

```bash
# 采集（默认输出 data/code-lines.json；默认增量 blame，秒级）
npm run collect:code-lines -w @openan/api

# 固定快照 / 强制取 HEAD（跳过 GitHub API 配额）
npm run collect:code-lines -w @openan/api -- --at=2026-12-29T23:59:59Z
npm run collect:code-lines -w @openan/api -- --head

# 强制全量重算（丢弃逐文件缓存；约 30 分钟，建议夜间 / 发版时）
npm run collect:code-lines -w @openan/api -- --full

# 只算仓库行数（tarball 快路径，不做 blame；authors 记 unresolved）
npm run collect:code-lines -w @openan/api -- --no-blame

# 调整 JSON 阈值（0 = 全部 JSON 不计）与并发 / 换 mirror 与缓存位置
npm run collect:code-lines -w @openan/api -- --json-max-kb=0 --jobs=8
npm run collect:code-lines -w @openan/api -- --mirror-dir=/var/cache/openan/code-lines --cache-file=/var/cache/openan/code-lines-cache.json

# 离线复算仓库行数（<source-dir>/<repo 短名>/，无 git 历史 → 不做 blame）
npm run collect:code-lines -w @openan/api -- --source-dir=/tmp/openan-src --no-blame

# 自检
npm run code-lines:check -w @openan/api
```

采集器 `apps/api/scripts/collect-code-lines.mjs`：

- 默认从 `data/github-releases.json` 的 `repositories` 读取仓库清单；
- 逐仓库：mirror `fetch` → 解析 commit → `git ls-tree -r -l` 取 blob 与体积 → **重新判定统计范围** → **只对变化文件重跑 blame**（并发 `--jobs`，其余复用 `data/.code-lines-cache.json`）→ 聚合；
- 任何仓库出现 `Σauthors ≠ totalLines` 即**整体失败、不写半份数据**（数据文件与缓存都是「临时文件 + rename」原子替换）；
- `--no-blame` / `--source-dir` 走 tarball 或本地目录快路径（Node 内解压，不依赖系统 `tar`）。

---

## 10. 与「代码变更量」的区别（必须写进口径说明）

| | 代码行数（本口径） | 代码变更量（`linesChanged`） |
| --- | --- | --- |
| 性质 | **存量（stock）** | **流水（churn）** |
| 取数 | 固定 commit 上的文件物理行 + blame 归属 | 已合并 PR 的 `additions + deletions` 累加 |
| 删除行 | 不单独体现（只算当前文件） | **计入** |
| 文档/配置 | 计入非测试列 | 计入（PR 级不区分文件类型） |
| 时间 | 快照冻结 | 累计，可随区间切片 |
| 能否相加/相除 | 能（总量 = 各仓库 / 各组织之和） | 不能与存量相加；只适合同口径内比较 |
| 用途 | 代码规模、仓库 / 组织占比 | 活跃度、个人 / 组织排行 |

> 看板上的「代码变更量」指标**不得**再简称「代码量」，以免与「代码行数」混读。

---

## 11. 对账记录（2026-12-28，`snapshotAt=2026-12-28T23:59:59Z`）

对同一批公开仓库实测（锁文件恒排除；>100KB 的 JSON 不计；测试 = `test|tests` 下代码语言文件；测试目录 shell e2e 不计）：

| 仓库 | 实测总行数 | 参考表总行数 | 差异 |
| --- | ---: | ---: | ---: |
| knowledge-service | 360,581 | 361,194 | -0.2% |
| a2a-t-sdk（python+java） | 215,149 | 206,303 | +4.3% |
| openan-demo | 141,468 | 137,963 | +2.5% |
| workflow-engine-sdk（java+python） | 114,453 | 114,587 | -0.1% |
| orchestration-center | 112,132 | 108,695 | +3.2% |
| registry-center | 103,291 | 103,661 | -0.4% |
| integration-test | **57,419** | 57,419 | **0** |
| observability-sdk（3 仓） | 50,926 | 44,960 | +13.3% |
| observability-center | 46,705 | 41,557 | +12.4% |
| openan-installation | 43,752 | 46,833 | -6.6% |
| openan-portal | 35,842 | 36,060 | -0.6% |
| project-openan.github.io | 9,843 | 10,145 | -3.0% |
| docs | **7,222** | 7,222 | **0** |
| a2a-t-prompt-templates-spec | **1,518** | 1,518 | **0** |
| .github | **733** | 733 | **0** |
| governance | **207** | 207 | **0** |
| **合计** | **1,301,241** | **1,279,057** | **+1.7%** |

逐列精确相等：integration-test（53,130 / 4,289 / 57,419 三列全等）、registry-center 非测试 **49,666**、docs **7,222**、openan-portal 测试 **8,218**、a2a-t-prompt-templates-spec / .github / governance 全等。

JSON 阈值对照（同一快照）：

| `--json-max-kb` | 合计 | 与参考表差异 |
| --- | ---: | ---: |
| `0`（全部 JSON 不计） | 1,245,881 | -2.6% |
| `100`（当前默认） | 1,301,241 | +1.7% |

> 残差集中在 `observability-*`（+12~13%）与 `a2a-t-sdk` / `openan-demo`（+2~4%），来源是**中等体积 JSON 是否计入**与**快照日期**。参考表落在两个阈值之间，说明它的 JSON 规则更细；拿到官方列头/工具后按同一规则调 `--json-max-kb` 即可逐行收敛。

---

## 12. 已知边界与遗留

1. **归属覆盖率**：blame 只给邮箱，映射链是「noreply 邮箱 → login/githubId → 认领边 → 自然人 → 组织」，其次「企业邮箱域名 → `organizations.emailDomains`」。**既不是 noreply、域名又不在档案里的作者（例如外包伙伴域名）会落到 `unattributed`**——接口会 WARN 并列出主要域名，补 `emailDomains` 或认领边即可归属。
2. **首页不展示代码行数表格**：按运营要求，首页只保留口径说明；代码行数只在**组织卡**上以「总行数」出现。
3. **快照不会自动更新**：`collect:code-lines` 目前是手动 / 发版时执行（blame 需要完整 clone，耗时较长）；若要每周自动跑，需加入部署机 timer（见 `12`）。
4. **解压在 Node 内完成**（不依赖系统 `tar`）：Windows 的 `tar.exe` 对中文文件名会报 `Invalid empty pathname` 并整片丢文件，导致两台机器口径不一致；采集器已改用内置 gunzip + tar 头解析，避免该问题。
5. **参考表的列头**：本口径是从数字反推并逐仓库对账得到的；若官方表格列头另有所指（如「新增/删除」），需以列头为准重新校准。

---

## 13. 版本记录

| 版本 | 日期 | 变更 |
| --- | --- | --- |
| v1.3 | 2026-12-29 | **改为增量 blame（秒级，可挂 GitHub 6h 采集）**：新增 bare mirror（`.cache/code-lines-mirrors/`，已入 `.gitignore`）与逐文件归属缓存 `data/.code-lines-cache.json`（每仓库 `commit` + `rulesHash` + `{path → {test, lines, authors}}`，**只存 authorKey 不存邮箱**）；每次 `fetch` 后用 `git ls-tree -r -l` 重新判定统计范围，并 `git diff --name-only -M` 只对变化文件重跑 blame，其余复用缓存；缓存不可用（缺失 / `rulesHash` 变 / 上次 commit 非祖先 / `--full`）时自动全量重算。实测第二次运行「复用 5 / 重算 0」 |
| v1.2 | 2026-12-29 | **新增组织归属**：采集端对同一批文件跑 `git blame -w -C -C`，落盘每仓库 `authors[]`（不落完整邮箱），`schemaVersion` 1 → 2；读时派生 `byOrg[]`（认领 → 账号采集口径 → 邮箱域名 → `unattributed`），恒等式 `Σ byOrg ≡ totals.totalLines`；首页组织卡 GitHub 区块第一格由「代码变更量」换成「代码行数」（只给总行数，快照不可用显示「—」）；采集器新增 `--head` / `--no-blame` / `--jobs`，`code-lines:check` 增加 `Σauthors = total` 断言 |
| v1.1 | 2026-12-29 | 按运营要求**撤回首页代码行数表格**（删除 `CodeLinesSnapshot` 与 `useCodeLines`），首页只保留口径说明；JSON 阈值改为显式旋钮 `--json-max-kb`（默认 100KB）并把对账更新为 1,301,241（+1.7%）/ 1,245,881（阈值 0，-2.6%） |
| v1.0 | 2026-12-28 | 首次定稿：非测试物理行 + 测试物理行 = 总行数；落盘 `code-lines.json`；接口 `GET /api/code-lines`；`collect:code-lines` / `code-lines:check`；对账记录 1,269,318 vs 1,279,057（-0.76%） |
