# ADR-0025：个人视角排行榜与可搜索选择器（自然人跨来源榜 Top20 · combobox 化）

- 日期：2026-11-06
- 状态：✅ 已接受（2026-11-06）— 经一轮「拷问式评审」（grill-with-docs）产生，8 项决策由决策者逐条拍板。
- 决策者：项目负责人
- 关联：ADR-0020（个人模式读时派生端点族）、ADR-0018（区间口径「写在脸上」）、ADR-0017（人物口径排 bot）

## 背景

社区活跃度页个人视角（ADR-0020）是「先选人、后看数」的单入口形态：选择器为原生 `<select>`（`PersonEntityPicker`），候选含自然人 + 全部未认领 / 多认领账号，数量级在数十～数百，**不可搜索**；且候选池没有任何总览，运营想知道「谁最活跃」只能逐个点开。诉求（原始口径）：个人视角内容之上加**排行榜（自然人，GitHub + Wiki，Top20）**，原选择框**加搜索**。

两个既有约束不能违反：

- ADR-0018「口径写在脸上」：Confluence 侧**恒全历史**（无时间维度），GitHub 侧可区间——混排榜必须处理口径分叉；
- ADR-0020「只读时派生」：榜单数字必须服务端派生，前端不得重算、不新增落盘文件。

## 决策（8 项，均为拷问式评审后拍板）

| # | 问题 | 决策 |
| --- | --- | --- |
| 1 | 榜单形态（两来源量纲不同，不可加权总分） | **单榜 + 指标 Segmented 切换**（合并PR / 提交数 / Issue / 代码行数 / 需求 / 议题分享 / 编辑量），复用组织视角 `ContributorRankCard` 形态；**否决**加权总分（权重是拍脑袋口径，违反「口径唯一、可复算」） |
| 2 | 时间口径 | **GitHub 指标跟随面板 from/to**（与画像数字一致）；切到 Confluence 指标时恒全历史并在卡脚显式注明「不受区间影响」 |
| 3 | 数据通道 | **新增 `GET /api/person-rank`**（读时派生，返回自然人指标全量矩阵）；**否决**扩展 `person-candidates`（稀释候选接口语义）与前端 N 次调 `person-contributions`（N 次请求） |
| 4 | 入榜主体 | **只自然人 + 排除 bot**：名下已认领账号贡献全并求和；未认领账号贡献不进榜（卡脚注明）；bot 事件不计入（与人物口径一致） |
| 5 | Top N | **固定 Top20**，不分页不加载更多，列表内滚动 |
| 6 | 榜单交互 | **点击条目 = 选中该自然人**（写入 URL `?person=`，与选择器联动高亮），榜单同时是发现入口 |
| 7 | 搜索实现 | **自绘轻量 combobox**（无第三方依赖）：替换原生 `<select>`，输入过滤三组候选（展示名 + 账号键子串匹配），键盘 ↑↓ / Enter / Esc，`combobox` + `listbox` aria 语义；顺带摆脱原生下拉的样式不可控（v1.29「白底白字」债的根治） |
| 8 | 文档产出 | 本 ADR + docs/02 / 03 / 04（§5.3.23）/ 07 + README 版本记录 + CONTEXT.md 词条 + `person-check.mjs` 断言扩容（66 → 76） |

## 理由

- **契约给矩阵、前端排序切片**：不同指标下 Top20 成员不同（某人 commits 第 21 但 requirements 第 5），服务端若按单指标截断会丢条目；与 5.3.8 组织视角个人榜同形态，前端只做排序（不重算数字）。
- **与画像同一派生装配**：`getPersonRank` 复用 `deriveGithubFromEvents`（人物口径已排 bot）+ `toConfluenceAccountViews`，多认领按首条边归集 + WARN——与 `person-contributions` 画像口径**结构一致**，不会出现「榜上一个数、画像里另一个数」。
- **搜索纯前端过滤**：候选集本已整体下发（`person-candidates`），无需新搜索端点；量纲在数十～数百，客户端子串匹配足够。
- **URL 编码不变**：`person:{id}` / `github:{key}` / `confluence:{key}` 深链语义原样保留，combobox 只是交互壳。

## 后果

**受影响面**：

- 后端：`PersonInsightService.getPersonRank`（新）、`PersonRankQueryDto`（from/to）、`person.controller`（`GET /api/person-rank`）、契约 `PersonRankItem` / `PersonRankData`。接口总数 25 → 26。
- 前端：`PersonRankCard`（新，Segmented 七指标 + 点击选中 + 口径脚注）、`PersonEntityPicker`（原生 select → combobox，支持清除选择）、`PersonModePanel`（榜单卡插在选区卡与画像卡之间，区间状态共享）。
- 自检：`person-check.mjs` 新增场景 8（10 项断言：矩阵 ≡ 画像 / 区间跟随 / Confluence 恒全历史 / bot 与未认领与零贡献排除 / 40002）。
- 文档：docs/02 / 03 / 04 / 05 / 07、README 版本记录、CONTEXT.md。

**正面**：

- 个人视角从「单入口下钻」升级为「总览 + 下钻」：排行榜即发现入口，点击即联动选人；
- 选择器可搜索，数百候选可直达；原生下拉样式债（v1.29）根治；
- 榜单与画像同派生装配，数字天然一致；口径分叉（区间 vs 恒全历史）按 ADR-0018 写在卡脚。

**代价 / 风险**：

- 榜单返回全量自然人矩阵（无 Top20 服务端截断）：自然人规模在数十级，传输量可忽略；若未来自然人量级上千，可在契约加 `metric` 参数改为服务端排序截断（本 ADR 决策 1 的表单形态不变，仅通道优化）。
- combobox 为自绘组件，无障碍语义（aria）已按 WAI-AP combobox 模式实现，但未引入第三方库做全量无障碍测试；若后续出现更复杂的下拉需求（多选、虚拟滚动），再评估引入依赖。

## 后续修订（2026-12-21，合并入主干时）

本 ADR 原编号 **0023**，与同期「`github-accounts.json` 收敛为纯自动采集产物」ADR（`0023-github-accounts-pure-auto.md`）撞号，故合并时重编为 **ADR-0025**（仅编号变化，决策未改）。合并时另有两处实现收敛，视作本 ADR 的落地形态：

1. **选择器实现收敛到 `SearchSelect`**：本 ADR 决策 2 的「自绘 combobox」最终抽成通用组件 `components/ui/SearchSelect.tsx`（`MultiSelect` / `PersonEntityPicker` 共用同一套 portal 弹层与键盘 / 层级处理），`PersonEntityPicker` 只负责把候选池映射成三组 `SearchSelectGroup`（自然人 / GitHub 账号 / Confluence 账号，含「未认领 / 多认领 / bot / 双来源」标注）。URL 编码（`person:` / `github:` / `confluence:`）与候选池语义不变。
2. **弹层层级修复复用 `usePopoverLayer`**：把「玻璃卡片 `backdrop-blur` 建层叠上下文、展开时临时抬升宿主 z-index」的修复抽成 hook，两个组件共用；本 ADR「代价 / 风险」中提到的自绘无障碍未覆盖项结论不变。

`CONTEXT.md`、`02` §4.4、`04` §5.3.23、`05` §5.4、`07` §1.5 / §2.5、`person-check.mjs` 及前端代码注释中指向本篇的编号同步改为 0025；指向 `github-accounts.json` 纯自动采集的 0023 引用保持不变。

## 后续修订（2026-12-25，ADR-0026）

**决策 5「固定 Top20」的适用范围收窄**：未选组织时仍是固定 Top20、不分页；**选中组织范围后不截断**，列出该组织内全部有贡献的自然人（`PersonRankCard` 的 `topN` 传 `null`）。

理由：Top20 是全量自然人（当前 55 人）口径下的截断常量；组织范围把候选收窄到一家之后（`huawei` 34 人）再截一刀，摘要行说「34 位自然人有提交」而榜单只列 20 条，两个数字同屏打架，读者会以为这个组织只有 20 人。范围内全列的上限就是自然人总数，卡内滚动可接受。

决策 1～4、6～8 不变；范围内**未认领账号与 bot 仍不进榜**（决策 4）。组织范围筛选本身见 [ADR-0026](./0026-person-mode-org-scope-filter.md)。
