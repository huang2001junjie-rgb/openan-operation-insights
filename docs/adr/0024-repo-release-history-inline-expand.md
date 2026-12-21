# ADR-0024：组件版本历史浏览——`/releases` 明细表行内展开（`RepoReleaseSummary` 增加 `releases` 数组）

- **状态**：✅ 已接受（2026-11-06）— 版本发布页支持按组件（repo）行内展开浏览全部版本历史。纯读侧扩展：**采集零改动、零新文件、零新端点**，历史明细由 `github-releases.json` 同一份原子事实读时派生。
- **日期**：2026-11-06
- **关联文档**：04 §3.15 / §5.3.18 / §6.2；02 §2.1（/releases 路由表）；07 A10；NPM_COMMANDS（新增 `release:check`）
- **决策者**：项目负责人（拷问式评审 grill-with-docs：先给必要性判定，Q1–Q4 逐条给建议与取舍，决策者逐条采纳推荐）

## 背景

版本发布页（ADR-0019）上线后只有组件级摘要（最新版本 / 累计次数 / 最近发布时间），站内无法回答「这个组件历史上发过哪些版本、节奏如何」——只能点击外链跳 GitHub Releases 页，跳出站点且无法同屏对比多个组件。

约束：

1. **数据已具备**：`github-releases.json` 已全量落盘每条 Release 原子事实（`repository / tag / name / publishedAt / url`），读侧 `JsonRepoReleaseProvider` 此前把历史聚合成 `latest + count` 后**丢弃**；
2. **量级极小**（当前 14 仓 / 23 条 Release，量级上限为「每组件一年几次」），一切惰性加载 / 分页设计都是过度工程；
3. 与 ADR-0019「一次给全页面需要的数据、排序 / 搜索由前端本地完成」的既定约定保持一致。

## 决策

### 决策 1：API 形态——扩展汇总出参，不新增明细端点（Q1=A）

`RepoReleaseSummary` 追加 `releases: RepoReleaseRef[]`（`RepoReleaseRef = { tag, name, publishedAt, url }`，即原子事实去掉 `repository` 的引用形状）。`GET /api/repo-releases` 一次给全，前端行内展开纯本地交互。不新增 `GET /api/repo-releases/history?repo=xxx`：Release 量级用不上懒加载，多一个端点只多一条请求链路与契约维护面。

### 决策 2：前端形态——组件明细表行内展开（Q2=A）

移除独立「版本历史」列：**点击组件行任意位置**（组件名前 chevron 指示展开态）下拉展开该组件全部版本列表，再点收起；点击行内组件名仍跳 GitHub Releases 页（链接拦截冒泡，不误触发展开）。展开状态是**页面级瞬时状态**（不落盘、不进 URL，同 ADR-0006 的「认领目标」），支持**多组件同时展开**以便同屏对比。改动集中在 `RepoReleaseTable`，复用现有表格与卡片样式。

### 决策 3：历史条目内容与排序（Q3=A）

每条展示：`tag`（原样、code 样式）、`name`（≠ tag 时副行展示）、发布时间（`formatDateTime`）、距今天数，整条点击跳 GitHub Release 页（`url`）。**恒按 `publishedAt` 倒序**（最新在前），不做条目级排序开关。与明细表「最新版本」列的展示口径完全对齐。不加「距上一版间隔」列（列变挤，收益低）。

### 决策 4：派生层三条恒等式由函数形状保证

`JsonRepoReleaseProvider` 对每个组件只排一次序（升序），`latest = asc[末位]`、`releases = 倒序视图`、`releaseCount = 长度`——因此 **`latest ≡ releases[0]`、`releaseCount ≡ releases.length`** 是结构事实而非测试巧合，与 ADR-0017「全覆盖派生保证组织级 ≡ 账号级求和」同一思路。

### 决策 5：prerelease 不标注（不做）

`github-releases.json`（v1）未落盘 `prerelease` 字段，标注需要采集器补字段 + schemaVersion 迁移。ADR-0019 已定「prerelease 不剔除、次数照计」，历史明细与之一致、不做区分。如未来需要标注，另立 ADR 走采集器 + v2 迁移。

## 影响

| 面 | 内容 |
| --- | --- |
| 数据 | **零改动**（`github-releases.json` v1 形状不变） |
| API | `GET /api/repo-releases` 出参**追加字段**（向后兼容，不消费方无感）；接口总数不变（21） |
| 前端 | `RepoReleaseTable` 点击行下拉展开/收起（组件名前 chevron 指示态，无独立「版本历史」列）；`types/contract.ts` 同步 `RepoReleaseRef` |
| 采集 | 零改动（GraphQL / fixture 两源均不受影响） |
| 自检 | 新增 `npm run release:check`（`apps/api/scripts/release-check.mjs`，14 项断言，合成种子离线校验）——偿还 ADR-0019 影响面中「Release 读侧无离线断言」的部分债 |
| 配额 | 无影响（无新采集请求） |

## 备择方案（Why not）

- **独立明细端点（懒加载）**：Release 量级（数十条）用不上按仓懒加载；新增端点意味着新增契约节、失败场景表与前端加载态，收益为零。
- **抽屉 / 模态展示历史**：遮罩阻断同屏多组件对比，与「浏览 + 对比」诉求相悖；且本页没有其它抽屉组件可复用。
- **采集器补 `prerelease` / `body` 字段**：本诉求只要「浏览历史」，现有四字段足够；扩字段 = schemaVersion 迁移 + 存量重采，属过度工程（需要时另立 ADR）。

## 后续修订（2026-12-21，合并入主干时）

本 ADR 原编号 **0022**，与同期另一篇「例会出勤人数」ADR（`0022-meeting-participant-count.md`）撞号，而 `0023` 已被 `0023-github-accounts-pure-auto.md` 占用，故合并时重编为 **ADR-0024**（正文决策与影响面一字未改，仅编号变化）。`02` §4.5 路由表、`04` §3.15 / §5.3.18、`05` §5.4、`07` §2.6、`11` §7 中指向本篇的引用同步改为 0024；指向「出勤人数」的 0022 引用保持不变。
