# 02 · 前端设计

> 依赖文档：`01-architecture-overview.md`
> 适用范围：`apps/web`（React 18 + TypeScript + Vite）

---

## 1. 技术栈与依赖清单

| 分类 | 依赖 | 版本基线 | 用途 |
| --- | --- | --- | --- |
| 框架 | `react` / `react-dom` | 18.x | UI 运行时 |
| 构建 | `vite` | 5.x | 开发服务器与构建 |
| 语言 | `typescript` | 5.x | 类型系统 |
| 路由 | `react-router-dom` | 6.x | 路由与导航高亮 |
| 数据获取 | `@tanstack/react-query` | 5.x | 请求缓存、去重、重试、加载/错误态 |
| HTTP | `axios` | 1.x | API Client（拦截器统一处理信封） |
| 样式 | `tailwindcss` / `tailwind-merge` / `tailwindcss-animate` | 3.4.17 / ^2.5.5 / ^1.0.7 | 原子化样式、类名合并、动画 |
| 构建链 | `postcss` / `autoprefixer` | 8.5 / ^10.4.20 | Tailwind 处理链 |
| 图标 | `lucide-react` / `react-icons` | — | 导航、卡片、状态图标 |
| 图表 | `recharts` | — | 贡献排行条形图、组织贡献占比环形图 |
| 工具 | `clsx` | — | 条件类名 |

**目录约定**：`src/{layouts, pages, sections, components/ui, features, lib, types, hooks}`，单文件不超过 300 行，超出则拆分为子 section 或抽 hook。

---

## 2. 路由设计

### 2.1 路由表

| 路径 | 页面组件 | 导航名称 | 说明 |
| --- | --- | --- | --- |
| `/` | `HomePage` | 首页 | Hero 大字区 + 运营概览（一句话 + 人力构成条）+ 下一次峰会横条 + 贡献组织墙 |
| `/global` | `GlobalPage` | 全球视角 | 世界地图三模式（合作伙伴 / 局点 / 参会）：合作伙伴点位由首页贡献组织（`useContributingOrganizations`）按 orgId 映射到固定城市坐标，局点 / 参会为静态点位表；地图用 echarts `GeoComponent` + `MapChart` 渲染 |
| `/activity` | `ActivityPage` | 社区活跃度情况 | 个人贡献排行 + 组织贡献分布 + 明细表 |
| `/releases` | `ReleasesPage` | 版本发布 | 汇总指标卡（有 Release 组件占比 / 近 90 天发布 / 最近发布 / 平均发布周期）+ 组件发布明细表（搜索 / 排序 / 合计行 / 声明行；行内展开浏览各组件全部版本历史，ADR-0019 / ADR-0024） |
| `/summits` | `SummitsPage` | 社区参展 | 时间线 + 峰会详情表格 |
| `/meetings` | `MeetingsPage` | 例会参会情况 | 例会参会矩阵（人 × 日期） |
| `/admin/identity` | `IdentityConsolePage` | 身份匹配 | 双模式控制台（组织↔开发者 / 自然人↔账号），支持 `?source=` 预选候选池分组 |
| `/404` | `NotFoundPage` | — | 兜底 404，提供返回首页入口 |

**路由级懒加载**：四个页面均为独立 chunk，通过 `React.lazy` + `Suspense` 加载，首屏只加载首页代码。

**可选扩展（预留，本期不实现）**：`/activity?org=<orgId>` 下钻单个组织、`/summits/:summitId` 峰会详情独立页。

### 2.2 路由与应用外壳

```14:30:apps/web/src/App.tsx
Routes 结构示意（实现时以此为准）：
<BrowserRouter>
  <Routes>
    <Route element={<AppLayout />}>         {/* Navbar + Outlet + Footer */}
      <Route index element={<HomePage />} />
      <Route path="activity" element={<ActivityPage />} />
      <Route path="summits" element={<SummitsPage />} />
      <Route path="meetings" element={<MeetingsPage />} />
      <Route path="*" element={<NotFoundPage />} />
    </Route>
  </Routes>
</BrowserRouter>
```

`AppLayout` 承担三件事：渲染吸顶 `Navbar`、为内容区提供统一的容器宽度与垂直间距、渲染 `Footer`。页面组件自身不重复实现导航。

### 2.3 导航高亮

使用 `NavLink` 的 `isActive` 回调控制选中态：当前项显示渐变文字 + 底部渐变下划线（`after` 伪元素，宽度 100%），非选中项为次级文本色，`hover` 时过渡到主文本色。

---

## 3. 首页（`/`）设计

### 3.1 区块拆解与字段清单

| # | 区块 | 组件 | 数据来源 | 字段 |
| --- | --- | --- | --- | --- |
| 1 | Hero 区 | `HomePage` 内联 | `GET /api/home/summary` → `githubUpdatedAt` / `confluenceUpdatedAt` | 官网 `openan.dev` Navbar 同款标识（`/openan-logo.png` 白色圆角 mark）+ Geist 字标「Open**AN**」（AN 用官网信号色 `#1aa8e2`）+ 下方「版本 26.12」小字（v1.51）、两个来源各自的「数据刷新」时间（v1.49） |
| 2 | 运营概览 | `CommunityOverview`（v1.62；v1.60 `InvestmentOverview`、v1.61「一句话 + 人力构成条」均已取代） | `GET /api/identity/persons`（自然人数 + 按 `orgId` 分簇）/ `GET /api/repo-releases`（组件数 = `totalInScope`）/ `GET /api/contributions/summary`（代码量 = `totals.commits`，**不带区间**）/ `GET /api/repo-contributions`（组件版图，**不带区间**）/ `GET /api/contributions/daily`（今日脉冲，**带 30 天窗口 + `tzOffsetMinutes=480`**）/ `GET /api/home/summary`（伙伴单位 + 次要数字） | **台账带**（伙伴单位 / 社区贡献人数 / 组件数 / 代码量四个数字 + 次要数字一行）+ **今日脉冲**（`TodayPulse`：今日提交数 + 截至采集时刻 + 较昨日同期 + 近 30 天柱）+ **组件版图**（`ComponentTreemap`，矩形树图，面积 ∝ 提交数）+ **社区名册**（`PersonUnitChart`，单位点阵，一个点 = 一位自然人，按组织分簇） |
| 3 | 下一次峰会横条 | `NextSummitBanner`（v1.30 改为无框横条） | `GET /api/home/summary` → `nextSummit` | `name, startDate, endDate, location, websiteUrl` |
| 4 | 贡献组织 / 其他区块 | `OrganizationWall` | `GET /api/organizations?scope=contributing` + `GET /api/identity/persons`（按 `orgId` 分组得各组织**投入人数**与名单） | `orgId, name, type, logoUrl, homepageUrl, tags[], displayOrder, linesChanged, codeLines, codeLinesSnapshotAt, commits, githubContributorCount, confluenceEdits, confluenceContributorCount, topContributors{ github[], confluence[] }`（ADR-0016，v1.49 按平台拆两区块；v1.64 起 GitHub 区块第一格为**代码行数（存量归属，`git blame`）**，顺序为 代码行数 / 提交数 / **贡献人数**；`codeLines` 为 `null` 时显示「—」）；前端按 `type` 拆成**贡献组织**（`tsc` + `participant`）与**其他**（`operation` + `individual`）两个平行区块 |
| 4.1 | 投入人员名单抽屉 | `OrgMembersDrawer`（v1.60 新增） | 同上（`/api/identity/persons` 分组结果，只读） | 点击卡片「投入人数」数字打开：列出该组织全部自然人（头像 / 姓名 / 已认领账号数），>6 人时带姓名搜索；每行跳 `/activity?mode=person&person=<personId>` 看个人画像 |
| 5 | 指标口径（默认折叠） | `HomePage` 内联 `<details>`（v1.30 改为折叠） | — | 17 条术语定义（v1.60 新增「社区贡献人数 / 组件数 / 代码量 / 投入人数（组织卡片）/ 贡献明细」，v1.62 新增「今日提交」，v1.64 新增「代码行数（仓库快照）」；原「代码贡献量 / Confluence 贡献量」两条已改写为「GitHub 区块 / Confluence 区块」） |
| 6 | 页脚 | `AppFooter` | `GET /api/home/summary` → `updatedAt` | `updatedAt` |

#### 运营概览字段明细（v1.62：数字退为台账，主角是「人」与「组件」两张图）

| 指标 | 取数 | 呈现 |
| --- | --- | --- |
| 社区贡献人数（自然人） | `GET /api/identity/persons` 的条数（**全部自然人**，含未归属组织者） | 台账行：`label` + `font-display` 数字 + 单位；hover `title` 给出口径 |
| 组件数 | `GET /api/repo-releases` → `totalInScope`（采集范围内仓库总数，含无贡献事件的仓库） | 同上 |
| 代码（**可选口径**） | `GET /api/contributions/summary`（**不带区间** ≡ 全量）→ `totals.commits` 或 `totals.linesChanged` | 标签本身是下拉（`CodeMetricSelect`）：「提交数（次提交）」/「代码变更量（行，累计流水）」。**一个开关同时驱动这一格、今日脉冲与组件版图**（口径只存一处，避免同屏两套口径）；选项里带单位与口径说明。⚠️ 代码存量见下方独立卡片「代码行数（仓库快照）」 |
| 伙伴单位 | `GET /api/home/summary` → `partnerCount` | 台账带**首位**（运营要求伙伴单位放最左）；其余三个数字依次为社区贡献人数 / 组件数 / 代码量 |
| 社区峰会 / 应用案例 / 独立开发者 | `summitCount` / `useCaseCount` / `externalDeveloperCount` | 台账带下方一行小字 |
| 今日脉冲 | `GET /api/contributions/daily`（窗口 = 近 30 天 `[今天-29 零点, 明天零点)`，`tzOffsetMinutes=480`）+ 第二次同端点查询（昨日零点 → 昨日**同一钟点**，算「较昨日同期」） | `TodayPulse`：今日量 + 「截至 MM-DD HH:mm 采集」+ 「较昨日同期 ±N」+ 近 30 天柱（柱高 = 当日量，焦点日的柱加深）。**跟随代码口径**（提交数 / 代码变更量）。⚠️ 展示口径随数据新鲜度切换：今天已采集 → 「今日」+ 较昨日同期；今天尚未采集 → 改看「昨日」并写明今日尚未采集（GitHub 每 6 小时采集一次，今日首次刷新之前「今日」几乎必然是 0）；连昨日都没采 → 不给数字只给告警；端点出错时整条隐藏 |
| 组件版图 | `GET /api/repo-contributions`（全量）→ 每仓 `github.commits` / `github.linesChanged`（跟随代码口径） | 矩形树图（`features/home/treemap.ts` 二叉切分）：面积 ∝ 所选口径，色深 = 相对最大值；占比 < 1.5% 的组件并入「其余 N 个组件」；点击跳 `/activity?repo=<repoId>` |
| 社区名册 | `/api/identity/persons` 按 `orgId` 分簇、按人数降序，未归属单列末尾 | 单位点阵：一个点 = 一位自然人（同尺寸，不排贡献名次）；簇头「色点 + 组织名 + 人数」可点开人员名单；悬停 / 聚焦在右上角读出「姓名 · 组织 · 已认领账号数」；点击跳 `/activity?mode=person&person=<personId>` |

各数字**独立降级**：单个来源加载中显示行内骨架、出错显示「—」，不连累整段；全部数字**无环比角标**（呈现层不渲染 `delta` / `deltaDirection`，出参字段保留）。点阵颜色只标**组织**（5 档低饱和色循环，未归属用中性灰），树图颜色只标**相对量级**——两套编码互不串味。自然人档案本身不带头像（`persons.json` 无 `avatarUrl`），故点阵统一用纯色点，不硬凑头像。

### 3.2 视觉与交互（v1.30 改版后）

- **全页零动效**：无滚动计数（count-up）、无进场动画（fade-up reveal）、无 hover 位移；仅保留颜色 / 边框类的即时 hover 反馈。`prefers-reduced-motion` 兜底继续生效。
- **Hero**（v1.49 品牌化 / v1.51 补版本号）：**标识取自官网 `openan.dev` Navbar**——`components/layout/BrandMark.tsx` 改为加载 `public/openan-logo.png` 的白色圆角 mark（按尺寸等比缩放、内边距约为边长 10%），顶栏与首页共用；首页字标「Open**AN**」使用官网字体 **Geist（500）**，其中「AN」用官网信号色 `#1aa8e2`（Tailwind `openan`）。字标下方以 `text-xs` 小字展示 **「版本 26.12」**（`lib/version.ts` 的 `APP_VERSION`，与 `package.json` 不联动）；原「巨型渐变版本号」形态不再使用（ADR-0015 记为部分恢复）。右侧 meta 区自上而下：数据契约徽章、**GitHub / Confluence 两个来源各自的数据刷新时间**（「待采集」为首次采集前的空态）、同步中状态；`home.json` 的 `updatedAt` 由人工维护、不代表采集新鲜度，仍不展示（`SHOW_DATA_UPDATED_AT` 保持 false）。
- **全站灰字可读性**：`tailwind.config.js` 统一定义 `slate` 文字色阶，次级文字 `slate-400/500` 保持「数字小 = 更深 = 更主要」的梯度；个人画像卡的「GitHub 协作指标 / Confluence 成果指标」小节标题与组织墙 top3 列头等另做针对性字号上调。⚠️ v1.32 浅色主题后 slate 色值已整体替换为深字色系（见 §11）。
- **运营概览（`CommunityOverview`，v1.62）**：刻意**不做**指标卡阵列，也不做「一句话」——首页真正的内容是**人**和**组件**，把它们画出来比把它们数出来更有信息量：点阵里能看见谁在投入、树图里能看见代码落在哪。故由四部分组成：① **台账带**（四个总量数字放大成主角：伙伴单位居首、其后社区贡献人数 / 组件数 / 代码量；次要数字另起一行；口径写在 `title` 与「指标口径」折叠区）；② **今日脉冲**（`TodayPulse`，见下条）；③ **组件版图**（`ComponentTreemap`，矩形树图，占左 7 栏——视觉密度高的放宽栏）；④ **社区名册**（`PersonUnitChart`，单位点阵，占右 5 栏——窄栏让各组织自然换行成簇）。⚠️ 两张图各用一套编码（点阵颜色 = 组织、树图颜色 = 相对量级），不串味；点阵**不排贡献名次**（那是活跃度页榜单的事，首页不造第二套排名）。⚠️ 数字来自**多个不同端点**，任一失败只让该处降级为「—」。
- **今日脉冲（`TodayPulse`，v1.62）**：回答「今天有没有人在写代码」，三条硬规矩：① **不谎报实时**——数据是采集器按轮落盘的，所以数字永远与「截至 MM-DD HH:mm 采集」成对出现；采集早于今天时直接写「今日尚未采集」，不把 0 画成「没人提交」；② **同比同口径**——「较昨日同期」用第二次 `daily` 查询取「昨日零点 → 昨日同一钟点」，拿今天半天比昨天全天会稳定得出「下降」的假结论；③ **主数字用提交数**——行数容易被单个大 PR 支配。序列固定 30 天并在**前端补 0**（接口只回有事件的日期，窗口由前端定）。日期换算集中在 `features/home/daily.ts`（Asia/Shanghai，与活跃度页区间日界同口径）。
- 贡献组织采用**卡片墙**，卡片自上而下四段：**身份**（左侧 3:1 小徽标 `Avatar size="md"` + 名称 + 类型徽章，v1.60 起不再用通栏 3:1 横幅）→ **投入人数**（组织认领的自然人数，可点击）→ **两个平台区块**（GitHub / Confluence）→ **页脚**（组织主页外链 + 贡献明细）。区块之间只用 hairline 分隔，不再套框中框。**卡片文字整体放大一档**（标题 `text-base`、描述 `text-sm`、指标标签 `text-xs`，ADR-0016）。v1.30 起卡片去掉 hover 上浮与逐项进场动画（`--d` 内联样式删除），仅保留边框 / 底色即时反馈。
- 卡片墙展示**两个平行区块**：**贡献组织** = `type` 为 `tsc` / `participant` 的组织；**其他** = `type` 为 `operation`（LFN）与 `individual`（独立开发者伪组织）的条目。两区块均按运营人工指定的**展示顺序 `displayOrder`** 升序排列，同值/缺失按名称升序兜底（ADR-0016，取代 ADR-0001 的贡献分降序）。**v1.49 起每张卡片按平台拆成两个区块**：
  - **GitHub 区块**：代码行数（`codeLines`，固定快照上按 `git blame` 归属该组织的**当前行数**，存量；`null` 显示「—」）/ 提交数（`commits`）/ 贡献人数（`githubContributorCount`，有任一 GitHub 贡献记录的非机器账号去重数）+「代码 top3」；
  - **Confluence 区块**：编辑次数（`confluenceEdits`）/ 贡献人数（`confluenceContributorCount`，有任一 Confluence 贡献记录的去重账号数）+「文档 top3」。
  两个 top3 各 3 行（20px 圆形头像 + 姓名 + 数字，不可点击；Confluence 账号无头像字段，首字母色块降级；维度无人时显示「—」占位）。**两项贡献量均为 0** 的组织显示「暂无贡献」灰色徽章（承接 ADR-0001 呈现意图，判据已改）。
- **「投入人数」与「贡献人数」是两个口径**（v1.60）：前者数**自然人**（`Person.orgId` = 该组织，取 `/api/identity/persons` 按 `orgId` 分组），后者数**平台账号**（生效归属桶内去重）。卡片把「投入人数」做成唯一可点击的数字（>0 时带「查看名单」下划线提示），点击打开 `OrgMembersDrawer`：列出该组织全部自然人，每行跳 `/activity?mode=person&person=<personId>` 看跨来源画像；**首页只读**，改名 / 调整归属 / 解除认领只在身份匹配控制台。名单未到位（加载中 / 出错）时显示「—」而非 0。
- **深链**（v1.60 / v1.62）：卡片页脚「贡献明细」跳 `/activity?org=<orgId>`（GitHub 视图）；组件版图的每个组件跳 `/activity?repo=<repoId>`。活跃度页把 `org` / `repo` 参数作为组织 / 仓库筛选的**入口**——挂载时初始化进 `filters` 并置「已应用筛选」，页面内改筛选时**回写** URL（单选写参数、多选 / 清空删掉），故分享链接即复现当前视图。
- 「其他」区块中 `type = 'individual'` 的伪组织渲染为**独立开发者卡片**：中性色 + 个人图标，标题「独立开发者」，展示**人数**（取 `home/summary` 的 `externalDeveloperCount`）与两个平台区块、各维度 top3（`unattributed` 桶内前三），与组织卡片视觉区分、指标口径一致。⚠️ **人数与 top3 是两个口径**（ADR-0017 决策 5）：人数**排除**机器账号（现 7 人），而该桶的 commits / PR 等**量仍计入**（`dependabot` 的 12 commits 留在 `unattributed` 桶里），top3 也**排除**机器账号——三者不要互相推算。
- 卡片墙的 GitHub 侧数字（commits 与 top3）自 ADR-0017 起由**账号级 + 认领边读时派生**（生效归属），不再取 `github-organizations.json` 落盘值；`scope=contributing` 与 `scope=all` 现在同源同值。Confluence 侧同构口径见 ADR-0010（生效归属）/ ADR-0011（编辑量）。
- ⚠️ **首页恒为累计（全量口径）**（ADR-0018 决策 7）：首页**没有**时间区间筛选器，运营概览的三个主数字与组织墙各平台区块的数量 / 人数、各维度 top3 **一律不受活跃度页区间影响**。组织卡因此不再逐行写「（累计）」，改为**每个平台区块右上角统一标注「累计」**，指标解释文案写明「恒为累计值（全量口径）」，并保留术语条目「**时间口径**」说明这条分叉：**首页恒全量，活跃度页 GitHub 侧可按区间**（见 §4.2）。⚠️ 不要因为「首页数字和活跃度页选了区间后的数字对不上」而去给首页加区间——两者口径**刻意不同**，且首页对的是**累计**这一侧。
- 下一次峰会横幅（v1.30 起）为**无框横条**：上下各一条 hairline，徽章 + 峰会名 + 日期地点单行排开，倒计时数字加大（3xl）作为横条视觉锚点，CTA「查看社区参展 / 峰会主页」在右端；无排期时显示一行灰字说明。
- **指标口径**（v1.30 起）由整卡改为**默认折叠的 `<details>`**：summary 行显示「指标口径」+ 说明，展开后为 9 条术语网格（v1.49 新增「数据刷新时间」）。⚠️ Chromium 134+ 重构了 details 渲染，部分版本下非 summary 子节点闭合时仍保留布局占位，`index.css` 以 `details:not([open]) > .details-body { display: none }` 显式兜底，**不依赖 UA 默认隐藏行为**。

### 3.3 状态处理

| 状态 | 表现 |
| --- | --- |
| 加载中 | 台账行数字渲染行内骨架块；组件版图渲染整块灰底占位；社区名册整条隐藏（人员未到位不画空点阵）；组织墙渲染骨架列表；峰会横条渲染灰底占位条 |
| 空数据 | `organizations.json` 为空时组织墙显示空态插画 + 重试按钮；贡献数据缺失不再导致空态（全量展示，见 ADR-0001） |
| 错误 | 区块级错误提示，展示统一文案与"重试"按钮，**不阻塞**其他区块渲染 |

---

## 4. 社区活跃度情况页（`/activity`）设计

### 4.1 页面结构（自上而下）

| # | 区块 | 组件 | 说明 |
| --- | --- | --- | --- |
| 0 | 视图脊 | `ActivityViewSpine` | **一行**承载两个正交维度：左侧**视角**（大号文字 tab + 下划线，`role=tablist`）与右侧**来源**（带图标的 chip，`aria-pressed`）。层级由尺寸与位置编码（主 = 视角，从 = 来源），取代原先上下两条同款 `Segmented` + 页头徽标的三处重复。视角写 URL query `?mode=person`（默认组织视角，参数缺省）、来源写 `?source=github\|confluence`（默认 `github`），均 replace 语义、可分享、刷新不丢。**来源在两个视角下都生效**（个人视角见 §4.4）；个人视角选中**单个账号**时来源被账号类型锁定（chip 展示该来源但 `disabled`，`title` 说明「先清除选择才能切换」）。返回组织视角时清理 `person` / `account` / `acctSrc` 参数 |
| 0.1 | 视图摘要 | `ActivityViewSummary` | 脊下的一行，回答「我在看什么、这是什么口径」：路径（如「组织视角 · GitHub 协作」）+ 一句话结论（组织视角取自明细表同源数据，如「5 家组织有提交 · 合计 3,686 次提交」；加载中留空而非显示 0）+ 右侧时间口径（`区间：全部时间（全量口径）` / 具体区间 / Confluence 侧「恒为全历史」）。组织视角由页面渲染；**个人视角由 `PersonModePanel` 自己渲染**（数据源是自然人榜单，与组织视角不同源），两者落在同一视觉位置 |
| 1 | 筛选概览栏 | `ActivityFilters` | **起止日期框 + 三个预设按钮（全部时间 / 本年 / 近 90 天）**、组织多选、仓库多选、重置、导出按钮。组织多选的每个选项在**名称右侧**展示组织 logo（名称在前、logo 在后；高 `h-4`、与文字行高一致，按原始比例缩放，加载失败降级首字母色块），选中单个组织时按钮内同样带 logo；选项列表可输入关键字过滤。⚠️ 区间**默认全空 ≡ 全量口径**（ADR-0018，见 §4.2「时间区间筛选」）；Confluence 视图下整块区间筛选器**禁用**并换成说明文案 |
| 2 | 个人贡献排行 | `ContributorRankCard` | 头像列表 + 排名，按**页面级指标选择器**所选指标（合并 PR / 提交数 / Issue / 代码行数）取 Top 8，默认提交数（ADR-0004）；卡内不再自带切换 |
| 3 | 组织贡献分布 | `ContributionCompositionCard` | 环形图，按**同一个页面级指标选择器**所选指标统计各组织占比，**列出全部有贡献的组织**，中心显示该指标总量（ADR-0013，修订 ADR-0003） |
| 4 | 贡献明细表格 | `ContributionDetailTable` | 组织 × 指标矩阵，**全量组织**各占一行，表头排序 |
| 5 | 页脚 | `AppFooter` | 数据更新时间 |

### 4.2 字段清单

页面按**活跃来源**（`?source=`）渲染两套视图，区块骨架相同、数据源与列/维度不同：

- **GitHub 视图（`?source=github`，默认）**：`ActivityFilterBar` + `ContributorRankCard`（个人）+ `ContributionCompositionCard`（组织结构分布）+ `ContributionDetailTable`（组织 × GitHub 指标）。
- **Confluence 视图（`?source=confluence`）**：区块骨架复用，数据取自 `GET /api/wiki`（组织级，生效归属）与 `GET /api/confluence-accounts`（账号级，生效归属）；明细表列改为 Confluence 指标（见下），概览 KPI 与环形图口径随之切换。对应三个区块分别换用 `ConfluenceAccountRankCard`（个人成果排行）、`ConfluenceCompositionCard`（组织贡献分布）、`ConfluenceDetailTable`（贡献明细表格）；`需求 / 议题分享 / 编辑` **三维**（ADR-0011）由**页面级的一个共用指标选择器**提供（见下）。

**指标选择器（`MetricPicker`，每个来源视图一个）**：`组织贡献分布` 与 `个人贡献排行` **必须看同一个指标**——环图回答「各组织在该指标上占多少」、排行榜回答「谁在该指标上最多」，各选各的会出现「环图说提交、榜单说 Issue」的错位。故选择器由 `ActivityPage` 持有一次、渲染在两张卡之上，卡片只接收 `metric` 入参（**卡内不再自带 `Segmented`**）。GitHub 侧四项（合并 PR / 提交数 / Issue / 代码行数，默认提交数）、Confluence 侧三项（需求 / 议题分享 / 编辑，默认需求）；指标口径定义集中在 `features/activity/metrics.ts`（选项、单位、描述句口径名、环图圆心文案）。

**时间区间筛选（ADR-0018，v1.28 起生效）**：区间是**视图属性**，只切 GitHub 侧；同一页面上两套口径必须**各自说清楚**。

| 项 | 前端行为 |
| --- | --- |
| 默认区间 | `DEFAULT_FILTERS.from` / `.to` 均为**空串** ≡ **全量口径**（与激活前逐位相同的数字）。⚠️ 刻意**不硬编码年份**——此前写死的 `2026-01-01..2026-12-31` 一旦生效，2027-01-01 会让页面静默变成全 0 空视图 |
| 预设 | `RANGE_PRESETS`：**全部时间**（清空两侧）/ **本年**（`new Date().getFullYear()` 现算，不写死）/ **近 90 天**（含今天在内的 90 个整天，下界 = 今天 − 89 天）。选中态由 `activePreset` **反推**（比对当前值是否等于某预设），不另存状态，避免「按钮说近 90 天、输入框是别的日期」的分叉 |
| 日界翻译 | `lib/format.ts`：`rangeStartInstant(value)` = 该日期在 `+08:00`（`RANGE_TZ_OFFSET`，Asia/Shanghai）的零点；`rangeEndInstant(value)` = **次日**零点。⚠️ 契约是**半开区间** `from <= 事件时间 < to`，翻成当日零点会整天吞掉结束日。后端只比 epoch 毫秒、不解析时区 |
| 参数分流 | `ActivityPage` 把区间**只**放进 GitHub 侧参数（`rangeParams` / `githubParams`），Confluence 侧的 `params` **不含** `from` / `to`——改区间不会让 Confluence 请求白白 refetch |
| Confluence 视图 | 区间筛选器**整块禁用**（`rangeDisabled`），换成说明文案「恒为全历史累计：Confluence 侧无时间维度明细」。⚠️ **不报错、不隐藏本视图的数据**——摆一个不生效的日期框等于对用户撒谎 |
| GitHub 视图的 Confluence 指标 | **不展示**。组织贡献明细表只含 GitHub 四项，Confluence 三列只在 Confluence 视图的 `ConfluenceDetailTable` 出现（两侧口径不同：Confluence 无仓库 / 时间维度、恒全历史，同表并列会被读成同一口径）。因此 GitHub 视图**不发** `GET /api/wiki` 请求（`useWiki(params, isOrgMode && !isGithub)`），也不再有「全历史」角标与混合口径脚注 |
| 仓库维度表 | `RepoContributionTable` **必须跟随组织筛选与区间**（`useRepoContributions({ orgIds, from, to })`，query key 含三者）：它与组织表、个人榜同源于事件，只让两段切片会让「组织级 ≡ 账号级 ≡ 仓库级求和」在同一页面上对不上；选中单个组织时仓库表的行与行指标都**只含该组织的贡献**（否则「合计（当前视图）」仍是全部组织的量） |
| 失效的仓库筛选 | 组织 / 区间收紧后仓库表行数变少，已勾选但当前筛选内无活动的仓库**保留为候选项**并标注「`<owner>` · 当前筛选内无活动」（`repoOptions` 追加 stale 项），页面给琥珀色提示「已选仓库在当前筛选条件（组织 / 区间）内无活动」（`staleRepoIds`）。⚠️ 若让候选项跟着行数消失，勾选状态就成了看不见的幽灵（表里没这行、筛选却还在生效） |
| 两个个人榜卡 | `ContributorRankCard` 底部：「按当前区间统计」；`ConfluenceAccountRankCard` 底部：「本榜为全历史累计——该侧落盘的是账号级计数、无时间维度明细，区间筛选不生效」。⚠️ 两榜口径**不同**，不可直接横向比数 |

**GitHub 视图明细表与组织贡献分布共用同一份行数据**（前端按 `orgId` 合并两源：`GET /api/organizations` 组织档案 + `GET /api/contributions`；⚠️ **不合并 `GET /api/wiki`**——GitHub 视图不展示 Confluence 列，该请求只在 Confluence 视图发起）；**个人贡献排行走独立接口** `GET /api/contributor-contributions`（ADR-0004）。⚠️ 两个接口返回的 GitHub 数字**同为读时派生的生效归属值**（ADR-0017）：组织级按 `effectiveOrgId` 聚合账号级原子事实、全覆盖组织档案（未命中记 0），个人级追加 `effectiveOrgId` / `orgSource` / `personId`，故「组织级 ≡ 个人级求和」在前端天然成立（`repos` 除外，见下）：

- **明细表**：以组织档案为**底表**——应用组织筛选后仅保留所选组织（ADR-0002 决策 2），名称 / Logo / 官网以档案为准（ADR-0002）；⚠️ **四项（合并 PR / 提交数 / Issue / 代码行数）全为 0 的组织不出行**（底表仍全覆盖，只是不渲染 0 值行；筛选后无有贡献的组织时走空态「暂无贡献明细」）。**默认按提交数降序**，并列依次比 合并 PR → Issue → 代码行数（`sortRows` 的并列链），与页头摘要 / 贡献分布环形图 / 仓库表同口径。档案接口失败时退回两源合并结果。「N 个仓库」取 `github.repos`——组织级为桶内账号 `github.repoIds` 的**并集大小**（去重数，**不是**各账号求和；ADR-0017 决策 15），故各组织该列相加会大于采集范围内的仓库总数（13），属预期。
- **组织贡献分布**：在行数据上按**所选指标**（页面级 `MetricPicker`，默认 `github.commits`）计算各组织占比（口径见本节末段，ADR-0013）。
- **个人贡献排行**：在接口返回的个人数据上按当前指标过滤 `> 0`、降序取 Top 8，零值个人不进入榜单。


| 列 | 字段 | 类型 | 可排序 | 备注 |
| --- | --- | --- | --- | --- |
| 组织 | `orgName` + `logoUrl` | string | ✅（字母序） | 行内展示 Logo 与官网外链 |
| PR 数量 | `github.pullRequests` | number | ✅ | 已合并 PR |
| 提交数 | `github.commits` | number | ✅ | PR 内提交数 |
| Issue 数量 | `github.issues` | number | ✅ | — |
| 代码变更量 | `github.linesChanged` | number | ✅ | additions + deletions（累计流水），千分位展示 |
| 更新时间 | `updatedAt` | ISO 8601 | ✅ | 相对时间展示 |

⚠️ 本表**只含 GitHub 协作指标**（随组织 / 仓库 / 区间筛选重算）；需求 / 议题分享 / 编辑三列只在 **Confluence 视图**的明细表出现（见下），不在本表混排。

**Confluence 视图明细表**（`?source=confluence`，与组织档案以 `orgId` 关联，应用组织筛选后仅保留所选组织——与 GitHub 明细表同一底表口径，见 ADR-0002 决策 2；⚠️ **三项（需求 / 议题分享 / 编辑）全为 0 的组织不出行**。**默认按编辑量降序**，并列依次比 议题分享 → 需求（`sortConfluenceRows` 的并列链）。归属为**生效归属** `effectiveOrgId`，认领优先见 ADR-0010、编辑量口径见 ADR-0011）：

| 列 | 字段 | 类型 | 可排序 | 备注 |
| --- | --- | --- | --- | --- |
| 组织 | `orgName` + `logoUrl` | string | ✅（字母序） | 行内展示 Logo 与官网外链；未归属归入「独立开发者」 |
| 需求 | `confluence.requirements` | number | ✅ | 需求页 `Contacts` 列 @ 提及数（ADR-0009） |
| 议题分享 | `confluence.topicShares` | number | ✅ | 会议纪要 `Agenda` 段内 @ 期数（按期去重） |
| 编辑 | `confluence.edits` | number | ✅ | 页面**版本作者条数**（含建页那一次，不剔除多人共编的大页；表尾合计行同口径，ADR-0011） |
| 更新时间 | `updatedAt` | ISO 8601 | ✅ | 相对时间展示 |

**Confluence 视图口径**：明细表与环形图行数据取 `GET /api/wiki`（组织级，已按生效归属求和）；个人区块取 `GET /api/confluence-accounts`（账号级，生效归属），提供 `requirements` / `topicShares` / `edits`（需求 / 议题分享 / 编辑）**三个** Confluence 维度切换（不提供 GitHub 的 PR / 提交等维度）。三个维度的切换、排序与占比拆分均在**客户端**完成——服务端 `sortBy` 仍只接受 `requirements` / `topicShares`（见 04 §5.3.16）。组织名由 `GET /api/organizations` 的 `orgId → name` 映射解析。

**Confluence 视图状态处理**（三态）：
1. **有数据 + 部分未认领**：图表照常渲染，并在图表上方给出一条提示「{N} 个 Confluence 账号尚未归属组织，去账号认领 →」，链到 `/admin/identity?source=confluence`；
2. **全部未认领**（仅「独立开发者」一块）：**不隐藏**图表，同样显示上述提示（这一形态当前即现实：`aliases.confluence` 仍全部为空，`source=confluence` 认领边虽已补 4 条，组织归属整体仍落 `unattributed`）；
3. **接口降级**：账号级接口失败时，个人区块以区块级错误态占位 + 重试入口（`warnings` 由后端日志记录），不阻塞其它区块；仅当账号级数据整体为空时才显示空图。

**GitHub 视图指标切换**：`pullRequests` / `commits` / `issues` / `linesChanged` 四个维度（默认「提交数」，与接口默认排序一致），由**页面级 `MetricPicker` 统一驱动「个人贡献排行」与「组织贡献分布」**（两卡共用一个选择器，卡内不再各自带切换）；切换时占比条 700ms 缓动过渡，排行榜固定取 Top 8（前端切片，不传接口 `limit`，避免与页面筛选参数形成第二套口径）。

**环形图口径**（ADR-0013，修订 ADR-0003）：按组织维度统计**所选指标**的占比（GitHub 侧四项任选、默认 `github.commits`；Confluence 侧需求 / 议题分享 / 编辑任选），数据复用 `GET /api/contributions` / `GET /api/wiki`；**每个有非零计数的组织各占一个具名扇区**（不再并入「其他」，无 3% 阈值与扇区数上限），中心显示该指标总量（文案随所选指标变化）；配色取 `CHART_PALETTE`（12 色，超出按序循环）。

**个人排行口径**（ADR-0004，归属部分由 ADR-0017 修订）：数据源 `GET /api/contributor-contributions`，仅包含采集到贡献记录的个人（人工维护但无贡献记录的档案不出现）；**归属标签一律取生效归属 `effectiveOrgId`**（落盘的 `orgId` 只是采集口径兜底，**不得**用于展示）：`effectiveOrgId === 'unattributed'` 者显示「独立开发者」标签（伪组织，可被组织筛选单独命中）；**机器账号不出现在出参中**（如 `dependabot`，人物口径排除，其代码量仍计入组织级）；组织名由 `GET /api/organizations` 的 `orgId → name` 映射解析（按 `effectiveOrgId` 查）；头像取 `avatarUrl`，缺失或加载失败时降级为姓名首字母色块。⚠️ 时间区间筛选**已对该接口生效**（ADR-0018）：`from` / `to` 参与读时切片，区间内无事件的账号**整行不出参**（榜单是枚举、不是桶），故区间收紧时榜单会变短；卡片底部据此给出「按当前区间统计」提示与数据更新时间。

### 4.3 交互细节

- **来源切换**：视图脊的来源 chip 切换时改写 URL query `?source=`（`github` 为默认值，可省略；`confluence` 显式写入），并用 `replace` 语义避免污染浏览器历史；切换仅改变渲染的数据源与列，**筛选条件（`from`/`to`/`orgIds`/`repoIds`）保留**在 query 中。⚠️ 切到 Confluence 视图时区间筛选器**禁用**（该侧恒为全历史），但 `from` / `to` **仍留在 query 里**——切回 GitHub 视图即恢复原区间，不静默清掉用户的选择。切换时旧视图数据经 `keepPreviousData` 保留，避免闪空。个人视角下同一 chip 决定**榜单指标组**与**明细卡**（见 §4.4），选中单个账号时 chip 被账号类型锁定。
- 筛选变更时更新 TanStack Query 的 `queryKey`（含 `from`/`to`/`orgIds`/`repoIds`），自动触发重新请求；旧数据通过 `placeholderData: keepPreviousData` 保留，避免图表闪空。⚠️ **区间只进 GitHub 侧的请求**（`queryKeys.contributions` / `contributorContributions` / `repoContributions` / `contributionSummary`）：Confluence 侧的 `wiki` / `confluenceAccounts` 虽然 key 形状上含 `from` / `to`，但 `ActivityPage` 传给它们的是**不含区间的 `params`**（见 §8.2），故改一次日期不会让这两个恒为全历史的请求白白 refetch。
- **区间预设与日界**：三个预设按钮（全部时间 / 本年 / 近 90 天）直接改写 `from` / `to` 的日期串；日期串到 ISO **时刻**的翻译统一走 `rangeStartInstant` / `rangeEndInstant`（`+08:00`，结束日取**次日**零点），页面上任何一处需要区间都不得自行拼时间字符串——半开区间的正确性依赖这一个出口（ADR-0018 决策 3）。
- 表格列排序为**前端排序**（数据量小），点击表头切换 `asc → desc → 无` 三态，排序图标使用 `lucide-react` 的 `ArrowUpDown` / `ArrowUp` / `ArrowDown`。
- 小屏（<768px）时表格转为卡片列表，每个组织一张卡，指标以键值对展示。
- 导出按钮本期调用 `console` 级别的占位实现（在 UI 上标注"即将支持"），后续接后端导出接口。
- 个人排行卡使用**独立**的 `isLoading` / `isError` / `onRetry`：个人接口失败只在卡内提示并可单独重试，不阻塞同页环形图与明细表（延续 3.3 的区块级错误约定）。
- 个人排行头像为 `<img loading="lazy">`，`avatarUrl` 缺失或触发 `onError` 时切换为首字母色块；占比条宽度随指标切换做 700ms 缓动，并在系统「减少动态效果」偏好下取消过渡。

### 4.4 个人模式（`?mode=person`，ADR-0020 / ADR-0025 / ADR-0026）

组织视角之外，活跃度页提供**个人视角**：回答「这个人干得怎么样」——跨来源合并到自然人（GitHub + Confluence 双账号、Confluence-only 外包、未认领游离账号、bot）。

**结构**（自上而下，`PersonModePanel`；**搜索优先 + 榜单右栏**）：

1. **视图摘要行**（`ActivityViewSummary`）：路径「个人视角 · GitHub 协作 / Confluence 成果」+ 一句话结论（取自自然人榜单矩阵，标注「仅已认领自然人」——榜单口径与组织视角合计**不可直接横向比**）+ 右侧时间口径。
2. **入口：一对并排的框**（ADR-0026）——左边是**组织筛选器**（`OrgFilterSelect`，`lg:w-72`），右边是**搜索框**（`PersonSearchBox`，占满其余宽度），两者同高（56px）同视觉语言；窄屏上下叠。
   - **组织筛选器**：单选、可搜索的下拉；每行是 logo + 组织名 + `N 人 · M 个未认领账号`（候选 / 榜单口径），当前项打勾；选中后触发器显示组织名与计数，并带 `×` 清空；浮层底部有「全部组织」。
   - **搜索框**：**只在筛选结果里找**（组织不作为结果出现——那是左边的事）；已选的人是框里的 token（带 `×`）；候选分「自然人」「未认领账号」（未选筛选时为「账号」，含已认领 / 多认领 / bot 标注），没有任何候选的分组不渲染；**组织名不参与人名 / 账号的匹配**（没选筛选时组织名只作为行内说明显示）。
   - **没有结果时说原因并给下一步**：范围内无匹配 → 「在 <组织> 内没有匹配「xxx」」+ 按钮「清空筛选，在全部组织中搜索」（清掉筛选、保留关键词）；范围内本来就没有候选 → 说明该组织还没有已认领且有贡献的自然人，也没有未认领账号 + 「清空筛选」。
   - **输入框为空时按 Backspace 逐级回退**：先取消已选的人；没有已选的人时再清空左侧组织筛选。
   - 键盘 ↑ / ↓ + Enter、Esc 关闭、全局 `/` 打开并聚焦；`combobox` + `listbox` aria 语义；选择状态编码进 URL（`?mode=person&person={id}` 或 `&account={key}&acctSrc=github|confluence`，筛选 `&org=<orgId>`），可深链分享。
   - ⚠️ **这一行不能加 `.reveal`、也不能包进 `Card`**——两者都会给浮层造出层叠上下文，下拉会被下方卡片盖住（v1.60 修复的同一类问题）。
3. **区间控件 + 口径说明**：起止日期 + 三个预设（全部时间 / 本年 / 近 90 天），右对齐；其下一行是面板口径说明。⚠️ 不再有「候选池构成」小字——人数与未认领账号数写在组织筛选器的结果行上。
3. **主栏（左，`xl:col-span-8`）**：
   - 未选中任何实体 → 空态卡（提示「在上方搜索姓名 / 账号，或输入组织名先缩小范围」）。
   - **范围内空态卡**（选中组织范围、但该组织下既无已认领且有贡献的自然人也无未认领账号时，替代上一条）：直说原因「该组织下没有已认领且有贡献的自然人，也没有未认领账号」并给「去身份控制台」入口——原因是**归属关系缺失**，不是采集没跑，故不写「暂无数据」。
   - **自然人画像卡**（`PersonProfileCard`，仅选自然人）：归属组织 logo + 姓名 → GitHub 指标瓦片（合并 PR / 提交 / Issue / 代码行 / **参与仓库并集**）+ 仓库分解表 → Confluence 指标瓦片（需求 / 议题分享 / 编辑，**「全历史」角标**）→ **名下账号分解**（GitHub 表带 bot 徽标与生效组织列；Confluence 表同理）。⚠️ 画像**恒为双来源全量**，不随来源 chip 切换——跨来源合并正是它的用途。
   - **明细卡（按来源 chip 二选一）**：GitHub → `PersonGithubEventsCard`（时间 / 类型 / 事件深链 / 提交 / 代码行；截断时底部显式提示）；Confluence → `PersonConfluenceRequirementsCard`（需求 / Release / 所在页 / 行号 / 账号；`updatedAt=null` 时渲染「待采集」空态而非报错）。账号下钻时卡标题带账号名，并在表上方展示区间内总体信息（`showSummary`）；选中**未认领账号**时卡标题右侧给「去认领」入口（跳身份控制台，Confluence 侧带 `?source=confluence` 预选分组）。
4. **榜单右栏**（`PersonRankCard` + `dense`，`xl:col-span-4`、`xl:sticky xl:top-20`）：跨来源自然人榜 **Top20**（未选组织范围时固定 Top20；**选中组织范围后不截断**，列出该组织内全部有贡献的自然人并把组织名写进卡标题，见 ADR-0026），指标切换**按来源分组**——GitHub 四项（提交数 / 合并 PR / Issue / 代码行数）或 Confluence 三项（需求 / 议题分享 / 编辑量），**两者不混排在同一排切换里**；两个来源各记各的选中指标，切来源不丢选择。契约给全量自然人矩阵（`GET /api/person-rank`），前端按所选指标排序切片；卡内列表自身滚动（`max-h-[34rem]`）。**点击条目 = 选中该自然人**（写入 `?person=`，与选择器联动高亮并滚动到画像卡），榜单同时是发现入口；未选择时仍常驻展示。

**口径与请求纪律**：

| 项 | 前端行为 |
| --- | --- |
| 只读渲染 | 五个 `/api/person-*` 端点全部**服务端读时派生**（`PersonInsightService`），前端**只渲染、不重算、不二次聚合**；人物级四项 ≡ 名下账号求和、仓库并集、仓库分解合计 ≡ 指标等恒等式由后端保证（`person-check` 81 项断言守护） |
| 视图分流 | 选自然人 → 画像卡 + **当前来源**的那一张明细卡；选 GitHub 账号 → 只渲染 GitHub 事件卡；选 Confluence 账号 → 只渲染需求事实卡（账号下钻时来源 chip 被账号类型锁定，见 §4.1）；排行榜卡与选择无关，**常驻展示** |
| 请求开关 | 个人模式下组织视图的全部查询 `enabled=false`（`isOrgMode` 门控：contributions / summary / contributorContributions / confluenceAccounts / wiki / repoContributions）；明细查询按**选中实体类型 × 当前来源**门控（未选中不发；非当前来源的那一侧也不发，切回来由缓存兜底）；排行榜查询无条件请求（发现入口不依赖选择） |
| 区间作用域 | 面板内时间区间作用于 GitHub 侧（半开 `[from, to)`，与组织模式同一翻译出口 `rangeStartInstant` / `rangeEndInstant`）：画像的 GitHub 指标、GitHub 事件明细、**排行榜的 GitHub 四项**都跟随区间；Confluence 侧恒全历史（无时间维度）——来源切到 Confluence 时摘要行与榜单卡脚都显式注明「恒为全历史 / 不受区间影响」（ADR-0018「口径写在脸上」） |
| 缓存键 | `queryKeys.person*`：`personCandidates` 与 `personRank` 5 分钟 staleTime（`personRank` 带 `from` / `to` 入 key）；画像 / 事件 / 事实各自带完整参数（`personId` / `account` / `from` / `to` / `limit`）入 key |
| 失效联动 | 身份认领写操作统一失效 `['identity']` 与 `['person']` 两个 query 前缀（`useIdentity.invalidateIdentity`）——认领 / 解除 / 改归属后画像、候选池、排行榜、明细即时联动，无需手动刷新 |
| 错误语义 | 区块级错误（沿用 3.3 约定）：自然人不存在 → 后端 `40403`（`PERSON_NOT_FOUND`），卡内失败态可单独重试；需求事实文件缺失**不是错误**（`updatedAt=null` 待采集空态） |
| 选择器 | 候选池 = 有任一来源贡献的自然人 + 全部账号（含未认领 / 多认领 / bot）；`githubId→login` 映射由服务端读时完成，前端直接用 `accountKey`；搜索为**纯前端子串过滤**（候选已整体下发，无搜索端点），键盘 ↑↓ / Enter / Esc + 全局 `/` 打开，`combobox` + `listbox` aria 语义；组织作为**独立结果组**参与匹配，**组织名不参与人名 / 账号的匹配**（避免「按组织找」有两条路径） |
| 排行榜口径 | 只列**自然人**（名下已认领账号贡献全并求和）；**未认领账号与 bot 不进榜**（bot 事件不计入，同人物口径）；多认领账号按首条边归集（与画像口径一致，后端打 WARN）；归属取生效归属，未归属显示「individual」；Top20 只适用于未选组织范围时，范围内全列（ADR-0026） |
| 组织范围 | URL `?org=`（与组织视角同一参数、跨视角保留；个人视角**只读** URL 里的 `org`，切换用 `replace`）；**可选单选**，空 ≡ 全部组织，候选含伪组织 `individual`。范围是**左侧独立的组织筛选器**，右侧搜索框只在筛选结果里找；**没有结果时说明原因并给下一步**（范围内无匹配 → 「清空筛选，在全部组织中搜索」；范围内本无候选 → 「清空筛选」）；输入框为空时按 **Backspace** 逐级回退（先取消已选的人，再清空组织筛选）。范围是**纯前端过滤**（`person-candidates` / `person-rank` 已带 `effectiveOrgId`，**不新增请求、不改变任何时间口径**）：自然人按生效归属收窄，账号**只留未认领且生效归属 = 该组织**的（已认领 / 多认领账号不列），摘要行与榜单同步收窄。⚠️ **范围与已选的人互不覆盖**：换组织**不**清除已选的人——范围只决定候选与右栏人列表，左栏明细照已选的人显示；两者各自有 `×`。计数用候选 / 榜单口径（有贡献的已认领自然人 + 未认领账号），与首页组织卡的人数**不可横向比**；有归属但无任何认领账号的自然人不计入，故这类组织会落到「范围内空态」 |

### 4.5 贡献感谢信生成（`AnnualLetterDialog`，ADR-0028）

页头 `actions` 区的**主按钮**「贡献感谢信生成」（`variant="primary"`）打开一个 portal 到 `document.body` 的模态框（`fixed inset-0 z-50`）。**只生成可复制的邮件草稿，不发送、不落盘、不新增端点、不改 04 契约。**

| 项 | 前端行为 |
| --- | --- |
| 对象类型 | 组织 / 个人二选一（`Segmented`），打开时**跟随当前视角预填**（`mode=person` → 个人），可改；换类型即换候选池并清空选择（两池不可混选） |
| 候选 | 组织 = 页面已加载的组织档案，**排除 `type = 'individual'` 与伪组织 `unattributed`**（不是真实组织，不发信）；个人 = `GET /api/person-candidates` 的 `persons`（有任一来源贡献的自然人；未认领账号与 bot 不在其中）。自绘「搜索 + 勾选 + 全选当前结果 + 清空」列表，**不用 `MultiSelect`**——模态面板自身 `overflow-y-auto` 会裁掉绝对定位浮层 |
| 名单 | **完全由人工勾选**，系统不自动排名、不做加权总分（ADR-0025 / 0027 刻意不做）。面板已选组织只作为**预填**，预填不改变口径 |
| 时间段 | **可自定义**：`快捷年份` 下拉（全部时间 / 明年 / 今年 / 近三年）+ 开始 / 结束两个 `DateInput`。手动改日期后下拉自动显示「自定义」；`from > to` 时**禁用生成并提示**（不把后端 `40002` 抛给用户）。翻成区间统一走 `rangeStartInstant` / `rangeEndInstant`（`+08:00`，半开，结束日取次日零点），**不硬编码年份** |
| 口径隔离 | **忽略面板的 `from`/`to`、`repoIds`、`orgIds`、`?source=`**：只用对话框内的时间段与对象；恒含 GitHub + Confluence 双来源。对话框顶部明示「与页面筛选器无关」 |
| 取数 | 组织：`/contributions`（带 `orgIds` + 区间）+ `/wiki`（Confluence 恒全历史，不传区间）+ **逐组织**的 `repo-contributions`（`RepoContribution` 行不带 `orgId`，批量请求无法把仓库归到组织名下）；个人：逐人 `GET /api/person-contributions`（queryKey 与个人模式画像同源，同区间必然同值）。**前端不重算、不聚合**；⚠️ **刻意不复用页面带 `placeholderData: keepPreviousData` 的 hook**——换时间段重新生成时它会先返回旧参数的数据且 `isLoading=false`，信里会短暂显示上一段区间的数字 |
| 文案与数据 | 感谢文案可编辑（仅本次会话生效、不落盘），支持占位符 `{{name}}` / `{{period}}` / `{{githubPullRequests}}` / `{{githubCommits}}` / `{{githubIssues}}` / `{{githubLinesChanged}}` / `{{githubRepos}}` / `{{confluenceRequirements}}` / `{{confluenceTopicShares}}` / `{{confluenceEdits}}`，**默认文案本身即带 GitHub + Confluence 数据**；**数据节（GitHub + Confluence）恒包含、不可删除** |
| 排名 | 「显示排名 / 隐藏排名」按钮 + 指标下拉（**仅 GitHub 四项**，默认提交数）。名次复用 `features/activity/ranking.ts` 的 `rankEntries` / `rankPositionOf`（与榜单 / 画像卡同源：竞争名次、零值参与排名、分母含零值）。组织分母 = **全量真实组织**（`/contributions` 不带 `orgIds`，再剔除伪组织），个人分母 = `GET /api/person-rank` 全量自然人矩阵。⚠️ Confluence **不参与排名**（恒全历史、与时间段无关）。待采集（GitHub 无数据）时不给名次 |
| 待采集 | 来源级判据取 `GET /api/home/summary` 的 `githubUpdatedAt` / `confluenceUpdatedAt`：`null`（文件未生成）→ 该节写「待采集」，**不写 0**；已采集则照实写数字（0 就是 0）。组织侧若响应里没有该组织的行，同样按「待采集」处理，不猜 0 |
| 信结构 | 主题（整年 → 「年度贡献感谢」，否则带时间段）→ 抬头 → 感谢文案 → **GitHub 贡献**（写明时间段 + 四项 + 仓库清单）→ **Confluence 贡献**（单独成节并标「全历史累计，非所选时间段」）→ **排名**（开启时）→ 个人信附**名下账号清单**供核对 → **口径与数据说明**（统计区间、两来源数据截止时刻、生成时刻、「数字为系统自动统计，供汇报参考」） |
| 组织信两条 | ① **不点名任何个人**（`/api/organizations` 的 top3 是全量口径、无区间入参，且不宜把 A 单位个人贡献发给 B 单位）；② GitHub 四项**含自动化账号**（dependabot 等）贡献，须在信里声明。组织信**不提供贡献人数**（现有端点无区间口径的人数出参，不为它新增端点或前端计数） |
| 多认领 | 沿用既有口径：名下账号**全并、无跨人物去重**（ADR-0017 / ADR-0020），故两人信里可能出现同一账号的贡献——不是 bug，靠信里的账号清单让收信人核对 |
| 输出 | 逐封预览（`<pre>`）+ **复制纯文本**（剪贴板失败给错误提示）+ **导出 `.md`**（文件名含对象名与时间段，去掉文件系统非法字符）。**不做「一键群发」类按钮**，并在生成按钮旁提示「邮件发出后不可撤回，发送前请人工核对数字」 |
| 状态 | 取数中显示「正在按所选时间段取数…」（含排名查询）；失败给区块级错误 + 重试（不影响页面其余部分）；未选对象或时间段非法时生成按钮禁用 |

---

## 5. 社区参展页（`/summits`）设计

> 形态为**一条参展时间轴**（原「年份筛选 + 锚点条 + 时间线 + 右侧详情面板」已退役，对应组件 `SummitAnchorBar` / 旧 `SummitTimeline` / `SummitDetailPanel` 已删除）：一次 `GET /api/summits?includeDetail=true&pageSize=100` 取全量，前端按会期从早到晚排序后排在一条轨道上，点卡片就地展开**简介与议程**；**参会人数 / 成果 / 参会组织不在卡片上**，详情走卡片上的「查看详情」外链（`reportUrl`）。不再逐场请求 `/api/summits/:id`。

### 5.1 页面结构

```text
┌─ 台账行（单行三项，上下 hairline）──────────────────────────┐
│  展会 2 场 │ 已参展 1 场 │ 即将召开 1 场                    │
├─ 时间轴（会期从早到晚）────────────────────────────────────┤
│  2026.12   ●  ┌ ONES  ONE Summit Japan 2026  已参展    ⌃ ┐ │  ← 已参展 = 深墨票面
│  10 — 11 日 │  │ 2026.12.10 — 12.11 · Tokyo            │ │
│             │  │ - - - - 撕票线（两侧打孔缺口）- - - - - │ │
│             │  │ 简介 / 议程亮点                       │ │
│             │  │ [查看详情]  展会官网        主办方      │ │
│             │  └────────────────────────────────────────┘ │
│  2026.12.29 •  今天                                        │
│  2027.03   ◉  ┌ MWC  MWC Barcelona 2027  距开展 62 天  ⌄ ┐ │  ← 未参加 = 浅色
│  1 — 4 日   │  │ 2027.03.01 — 03.04 · Fira Gran Via     │ │
│             │  └────────────────────────────────────────┘ │
└────────────────────────────────────────────────────────────┘
```

| # | 区块 | 组件 | 数据来源 |
| --- | --- | --- | --- |
| 1 | 台账行 | `SummitLedgerStrip` | 页面内派生（场次 / 已参展 / 即将召开） |
| 2 | 时间轴 | `SummitTimeline` | `GET /api/summits?includeDetail=true`，按 `startDate` 升序（同日按名称稳定排序），中间插「今天」标记 |
| 3 | 展会卡片 | `SummitNodeCard` | 同一批数据的单场展会；`variant` 由时间轴给出：`past`（已参展）/ `next`（未开始的第一场）/ `future` |
| 4 | 页脚 | `AppFooter` | 数据更新时间 |

### 5.2 字段清单

#### 时间轴左栏与节点

| 展示项 | 字段 | 说明 |
| --- | --- | --- |
| 年月 | `startDate` | `2026.12`（`showMonthLabel`） |
| 日跨度 | `startDate` ~ `endDate` | 同月写「10 — 11 日」，跨月写「12.10 — 01.04」（`showDaySpan`） |
| 今天 | 当前日期 | 轨道上的独立标记行：左栏 `YYYY.MM.DD`、右栏一个品牌色小点 + 「今天」 |
| 节点 | 派生 | 已参展 = 实心灰点；下一场 = 带脉冲的品牌色实心点；更远的未来 = 空心品牌色点；选中时放大 |

#### 卡片票面（折叠态，整块可点）

| 展示项 | 字段 | 说明 |
| --- | --- | --- |
| 展会缩写 | 由 `id` / `name` 派生 | `summit-display.ts#summitMonogram`：社区惯用简称优先（`one-summit-2026` → ONES），未登记时取名称首词大写（≤5 字符）；`font-display` 大字，是视觉锚点 |
| 展会名称 | `name` | — |
| 状态 | `isUpcoming` / `startDate` | 已参展 / 「距开展 N 天」/ 进行中 |
| 会期 | `startDate` ~ `endDate` | `2027.03.01 — 03.04`（同月省略重复年月，跨年写全） |
| 地点 | `location` | `MapPin` 图标前置 |

#### 展开详情（两种底色字段相同）

| 展示项 | 字段 | 说明 |
| --- | --- | --- |
| 简介 | `description` | — |
| 议程亮点 | `agendaHighlights[]` | 无序列表；空时已参展显示「议程未登记」、未参加显示「议程待公布」（琥珀色） |
| 查看详情 | `reportUrl` | **主行动按钮**，新标签打开外部详情页；字段缺失时不显示按钮 |
| 展会官网 | `websiteUrl` | 次级文字链接 |
| 主办方 | `host` | 卡脚右侧纯文本（`hostOrgId` 仍不消费） |

> 卡片**不展示** `attendeeCount` / `outcomes` / `attendingOrganizations`——这三项属于展会详情页，台账行也不做它们的聚合。

### 5.3 交互与视觉约定

- **整条轴按会期从早到晚**，轨道本身表达时间：过去的节点是实心灰点，「今天」单独标记，未开始的节点是空心点，下一场是脉冲品牌色实心点。
- **已参展用深墨票面 `#101a2c`**（全页唯一深色块），**未参加用浅色白底**——状态差异靠底色表达，不靠徽章堆砌；**两种卡都带同一条撕票带与两侧缺口**（票的形制一致）。深墨卡的主按钮反白（白底深字），浅色卡的主按钮用品牌蓝。
- **点卡片就地展开，可以同时展开多场**（点已展开的卡片收起）；首次拿到数据时默认展开下一场，没有未开始的展会时展开最近一场已参展的，之后不再自动改用户的展开状态。展开用 `grid-template-rows: 0fr → 1fr` 做高度过渡，折叠时 `visibility: hidden`——链接不可聚焦、也不进无障碍树；票面按钮带 `aria-expanded` / `aria-controls`。
- **琥珀色专表「待处理」**（议程未登记 / 待公布），与身份控制台「黄色 = 待认领 / 待收纳」同一条颜色语义。
- ⚠️ 轨道线**不能**用 `bg-ink-950/[0.x]`：页面底色就是 `ink-950`（`#eef1f6`），叠透明度等于看不见，故用 `bg-slate-400/40`；浅色卡的撕票虚线同理用 `border-slate-400/45`。
- ⚠️ **缺口必须真挖，不能盖色片**：撕票带是一条独立元素（`h-6`、自铺底色），两侧半圆用 `mask-image` + `mask-composite: intersect` 挖穿（`.ticket-perforation`）。早期版本用「页面底色圆片」盖在卡上，因为卡片带投影，缺口处比周围亮一圈、像贴了补丁；也别把撕票带包在另一个有底色的容器里——挖穿的洞会透出那个容器的底色，等于没挖。卡片因此**不在 `<article>` 上铺底色**，底色分给票面 / 撕票带 / 详情三块。
- ⚠️ **深墨卡的投影用 `drop-shadow` 而不是 `box-shadow`**：`box-shadow` 只画在卡片**外侧**，缺口在卡片**内侧**、拿不到投影，于是比周围亮约 10 个色阶、看着像被白色填了；`drop-shadow` 按实际轮廓（含缺口）投影，缺口里也会透进阴影，与外侧一致。
- 入场用既有 `.reveal`（逐行递增延迟），`prefers-reduced-motion` 沿用全局降级。

---

## 6. 例会参会情况页（`/meetings`）设计

> 依据 ADR-0005：例会是**独立实体**，与峰会完全解耦；数据为「人（横）× 日期（竖）」二维矩阵，直接照搬 Excel 台账——**列保留原序、不含任何会议元信息**（行序存储保持台账原序、展示为最新在上，见 ADR-0005 后续修订）。出席人数折线为 ADR-0022 在其上追加的可选字段，不改变上述定位。

### 6.1 页面结构

| # | 区块 | 组件 | 数据来源 |
| --- | --- | --- | --- |
| 1 | 标题 + 口径说明 | `MeetingAttendanceHeader` | 静态文案（含「空白亦计入缺席」提示） |
| 2 | 出席人数折线 | `ParticipantsLineChart` → `EChart`（LineChart） | `GET /api/meetings` 的 `rows[].participantCount`（ADR-0022） |
| 3 | 参会矩阵 | `MeetingAttendanceMatrix` → `AttendanceCell ×N` | `GET /api/meetings` |
| 4 | 页脚 | `AppFooter` | 数据更新时间 |

```text
┌─ 口径说明：空白格代表缺席；未加入前的空白同样计入缺席 ──────────┐
├─ 出席人数折线「Count of Participants of TSC」──────────────────┤
│  平均参会人数 23.7 人 │ 最大参会人数 26 人（超大字，独立统计区） │
│   26 ┤      ╭─╮                                                │
│   24 ┤   ╭─╯  ╰──╮    ╭──╮                                     │
│   22 ┤ ╭─╯       ╰──╯   ╰──╯                                   │
│      └ 08-25 ─ 09-08 ─ 09-22 ─ 10-13 ─ 11-03（例会日期）      │
│  参会人数从 2026.8.25 开始统计。                                │
├─ 参会矩阵（行 = 日期，列 = 人名；列头附个人出席率）────────────┤
│  日期        │ 张三 85% │ 李四 62% │ 王五 100% │ …          │
│  2026-09-18  │ ✓ (3)    │ ✓        │ ✓         │            │
│  2026-09-11  │ ✓        │ —        │ ✓         │            │
│  …（Sticky 表头 + Sticky 首列，纵向 / 横向滚动）                │
└───────────────────────────────────────────────────────────────┘
```

### 6.2 字段清单

| 位置 | 字段 | 类型 | 说明 |
| --- | --- | --- | --- |
| 折线点横轴 | `rows[j].date` | string | 仅取 `participantCount != null` 的行，保持台账原序 |
| 折线点纵轴 | `rows[j].participantCount` | number | 该场全场实到人数（含非成员列席者，ADR-0022）；与行头「N/8 出席」**不同口径** |
| 折线统计 | 派生平均 / 最大 | number | 独立统计区置于图表**上方**（超大号数字，平均保留 1 位小数）；平均另以 markLine 画在图中 |
| 图下标注 | 统计起点 | string | 「参会人数从 YYYY.M.D 开始统计」，取首个已填场次的日期 |
| 列头主标签 | `columns[i]` | string | Excel 表头原文（人名），**原序直出** |
| 列头副标签 | 派生个人出席率 | string | `present / rows.length`，前端计算（见 6.3） |
| 行头主标签 | `rows[j].date` | string | `YYYY-MM-DD` |
| 行头副标签 | 派生当次出席人数 | number | `rows[j].attendance` 中 `true` 的计数（仅成员列） |
| 单元格 | `rows[j].attendance[i]` | boolean | `true` → ✓，`false` → — |
| 页脚 | `updatedAt` | ISO 8601 | 数据更新时间 |

### 6.3 口径与交互细节

- **顺序固定**：**列序**严格按接口返回的 `columns` 原序渲染，**不提供排序交互**（ADR-0005）；**行序**（日期）自 2026-11-10 起渲染为**最新在上**——存储与接口仍保持台账原序，仅前端展示时反转（ADR-0005 后续修订，见 README §9 v1.37）。
- **出席率**：`present / rows.length`，由前端在列头副标签内计算，接口不返回派生值；因「空白 = 缺席」会把后加入者的早期空白计入分母，页面顶部**必须**常驻口径说明。
- **每场出席人数**：取该行 `attendance` 中 `true` 的计数，作为行头副标签。
- **出席人数折线（ADR-0022）**：仅取 `participantCount != null` 的行（本期为 2026-08-25 起的 9 场；2026-10-06、2026-10-20 无会、本就无行），标题固定为「Count of Participants of TSC」；平均 / 最大为前端对同一点集的纯派生，接口不返回。折线人数**含非成员列席者**，与矩阵行头「N/8 出席」（仅成员列）是并列的两种口径，页面各自标注来源、互不推导。
- **滚动**：规模为数十场 × 数十人，使用普通 `<table>`；`thead` 设 `sticky top-0`，首列（日期）设 `sticky left-0` 且背景不透明，避免横向滚动透视（延续 10.2 的做法）。
- **状态**：`rows.length === 0` 渲染 `EmptyState`；接口失败渲染 `ErrorState` + 重试；刷新中保留旧矩阵（延续 8.4）。
- **不做筛选与导出**：本期不含时间范围筛选、组织筛选与导出，与「照搬台账」的极简定位一致。

---

## 7. 组件清单与复用关系

### 7.1 组件树

```mermaid
flowchart TB
  A["App"] --> B["AppLayout"]
  B --> N["Navbar<br/>（吸顶，含 NavLink ×4、主题切换）"]
  B --> O["Outlet（路由出口）"]
  B --> F["AppFooter<br/>（版权 + 数据更新时间）"]

  O --> P1["HomePage"]
  O --> P2["ActivityPage"]
  O --> P3["SummitsPage"]
  O --> P4["MeetingsPage"]

  P1 --> S11["HomeMetricSection"] --> C1["MetricCard ×5"]
  P1 --> S12["HomeOrganizationsSection"] --> C2["OrganizationCard ×N"]
  P1 --> S13["NextSummitBanner"]

  P2 --> S20["ActivityViewSpine + ActivityViewSummary<br/>（视角 × 来源一行，?mode= / ?source=）"]
  P2 --> S21["ActivityFilterBar"]
  P2 --> S22["ContributionRankChart"]
  P2 --> S23["ContributionCompositionCard"]
  P2 --> S24["ContributionDetailTable"]
  P2 --> S25["PersonModePanel<br/>（?mode=person：搜索优先 + 榜单右栏）"]

  P3 --> S31["SummitAnchorBar"]
  P3 --> S32["SummitTimeline"] --> C3["SummitCard ×N"]
  P3 --> S33["SummitDetailTables"] --> C4["SummitDetailTable ×N"]

  P4 --> S41["MeetingAttendanceHeader"]
  P4 --> S42["MeetingAttendanceMatrix"] --> C5["AttendanceCell ×N"]
```

### 7.2 基础 UI 组件（`components/ui/`）

| 组件 | 用途 | 关键 props |
| --- | --- | --- |
| `Card` | 玻璃拟态容器 | `className`、`interactive?` |
| `MetricCard` | 指标卡 | `label`、`value`、`unit`、`delta?`、`icon` |
| `Button` | 主/次/幽灵三种变体 | `variant`、`size`、`asChild?` |
| `Badge` | 状态与标签 | `tone`（info/success/warning/muted） |
| `Table` 系列 | 明细表 | `columns`、`data`、`sortState`、`onSortChange` |
| `Skeleton` | 骨架屏基元 | `className` |
| `EmptyState` | 空态 | `title`、`description`、`action?` |
| `ErrorState` | 错误态 | `message`、`onRetry` |
| `SectionHeader` | 区块标题 | `title`、`description?`、`action?` |
| `ExternalLink` | 统一样式的外链 | `href`、`children` |
| `Segmented` | 分段切换（视图脊的来源 chip 之外的分段：榜单指标组、身份模式切换等复用） | `value`、`options`、`onChange` |
| `MultiSelect` / `SearchSelect` | 筛选下拉：多选 / 单选可搜索（分组）；选项可带组织 logo（名称右侧，与文字同高）；`SearchSelect` 另有 `size="lg"` 主入口形态（带放大镜与快捷键提示）与 `hotkey`（全局打开） | `options`/`groups`、`value`、`onChange`、`searchPlaceholder?`、`onClear?`、`size?`、`hotkey?` |

### 7.3 复用原则

- 页面组件只做"**编排**"：不写样式细节，只负责组合 section 与传递数据。
- 区块组件负责"**一个业务区块**"的渲染与局部状态（如排序、维度切换）。
- 基础组件不感知业务数据，props 完全由调用方决定。
- 图表的通用配置（坐标轴样式、tooltip、grid 颜色）抽到 `lib/chartTheme.ts`，避免三处重复。

---

## 8. 数据获取与状态管理

### 8.1 分层约定

```text
组件 → useXxxQuery()（features/*.hooks.ts） → xxxApi()（features/*.api.ts） → apiClient（lib/http.ts）
```

- 组件**永不**直接调用 `axios`。
- `apiClient` 负责：注入 `baseURL`、统一解包 `{ code, message, data }`、将非 0 `code` 转成异常、统一错误消息提取。
- hook 负责：声明 `queryKey`、`staleTime`、`select`（数据裁剪/派生）。

### 8.2 API 端点与 hook 映射

| Hook | 方法 | 端点 | queryKey |
| --- | --- | --- | --- |
| `useHomeSummary()` | GET | `/api/home/summary` | `['home','summary']`（⚠️ **恒不含区间**：首页恒为累计） |
| `useOrganizationOptions()` | GET | `/api/organizations` | `['organizations', { scope, type, keyword }]`（⚠️ 恒不含区间） |
| `useContributions(params)` | GET | `/api/contributions` | `['contributions', { orgIds, repoIds, from, to }]` |
| `useContributionSummary(params)` | GET | `/api/contributions/summary` | `['contributions','summary', { orgIds, repoIds, from, to }]`（⚠️ 出参 `totals` 为**混合口径**） |
| `useDailyContributions({ from, to, tzOffsetMinutes })` | GET | `/api/contributions/daily` | `['contributions','daily', { from, to, tz }]`（⚠️ `tz` 必须进 key：换日界偏移会得到不同的日桶） |
| `useContributorContributions(params)` | GET | `/api/contributor-contributions` | `['contributors','contributions', { orgIds, repoIds, from, to }]` |
| `useRepoContributions({ orgIds, from, to })` | GET | `/api/repo-contributions` | `['repo-contributions', { orgIds, from, to }]`（⚠️ **刻意不含** `repoIds`：选仓库只是挑行，前端客户端过滤；但**必须含 `orgIds` 与区间**——组织筛选决定行与行指标，区间否则同页两套口径） |
| `useWiki(params)` | GET | `/api/wiki` | `['wiki', { orgIds, from, to }]`（⚠️ **只在 Confluence 视图请求**：`enabled = isOrgMode && !isGithub`，GitHub 视图不展示 Confluence 列） |
| `useConfluenceAccounts(params)` | GET | `/api/confluence-accounts` | `['confluence-accounts', { orgIds, from, to }]` |
| `useSummits(params?)` | GET | `/api/summits` | `['summits', { year, includeDetail, page, pageSize }]` |
| `useMeetingAttendance()` | GET | `/api/meetings` | `['meetings']` |

⚠️ **区间的参数分流**（ADR-0018 决策 5）：`wiki` / `confluenceAccounts` 的 query key **形状上**含 `from` / `to`，但 `ActivityPage` 传给它们的是**不含区间的 `params`**（GitHub 侧另用 `githubParams` / `rangeParams`）——该侧恒为全历史，故 key 里的区间恒为空串，改日期**不会**触发这两个请求 refetch。

### 8.3 queryKey 与缓存策略

| 数据类型 | `staleTime` | `gcTime` | 理由 |
| --- | --- | --- | --- |
| 首页概览 | 5 min | 30 min | 变更频率低 |
| 组织列表 | 30 min | 60 min | 极低频变更 |
| 贡献 / 洞察 | 5 min | 30 min | 会随筛选参数变化 |
| 峰会列表 | 30 min | 60 min | 极低频变更 |
| 例会参会矩阵 | 30 min | 60 min | 极低频变更（台账手工更新） |

**全局默认值**（`QueryClient`）：`retry: 2`（指数退避，间隔 1s/2s）、`refetchOnWindowFocus: false`、`refetchOnReconnect: true`。

### 8.4 加载 / 空 / 错误三态规范

| 状态 | 判定条件 | 表现 |
| --- | --- | --- |
| 加载中 | `isPending` | 骨架屏（形状贴合真实内容，避免布局跳动） |
| 刷新中 | `isFetching && !isPending` | 区块右上角显示细进度条，**不清空**旧数据 |
| 空 | `isSuccess && data.length === 0` | `EmptyState` |
| 错误 | `isError` | `ErrorState` + 重试按钮（调用 `refetch`） |

**区块级隔离**：每个 section 独立使用自己的 hook，任一区块失败不影响其他区块渲染，避免整页白屏。

---

## 9. 设计系统

### 9.1 色彩

| 角色 | 值 | 用途 |
| --- | --- | --- |
| Primary-700 | `#1D4ED8` | 主按钮、强调文字、渐变起点 |
| Primary-600 | `#2563EB` | 链接、选中态、图表主色 |
| Accent-500 | `#06B6D4` | 渐变终点、时间线节点、次强调 |
| Background | `#EEF1F6` | 页面底色（v1.32 浅色主题，灰白不刺眼） |
| Surface | `#FFFFFF` | 卡片表面（实白 + `border-ink-600` 浅灰边 + 柔和投影，v1.32） |
| Text-Primary | `#101A2C` | 标题与关键数字（`slate-50`） |
| Text-Body | `#26334D` | 正文（`slate-200`） |
| Text-Secondary | `#55647C` | 辅助说明（`slate-400`） |
| Success | `#16A34A` | 上升趋势、已完成 |
| Warning | `#B45309` | 待处理、即将开始 |
| Danger | `#DC2626` | 错误态、下降趋势 |
| Info | `#1554D6` | 中性状态徽标 |

**渐变规范**：强调渐变统一为 `linear-gradient(135deg, #1D4ED8 0%, #2563EB 45%, #06B6D4 100%)`，用于指标数字、时间线竖线与节点、主按钮、横幅背景。

### 9.2 字体与排版

| 角色 | 字号 / 字重 / 行高 | 说明 |
| --- | --- | --- |
| 页面主标题 | 32px / 600 / 1.25 | 页面顶部标题 |
| 指标数字 | 40px / 600 / 1.1 | 渐变文字 + `tabular-nums` |
| 区块标题 | 18px / 500 / 1.4 | `SectionHeader` |
| 卡片标题 | 16px / 500 / 1.4 | — |
| 正文 | 14px / 400 / 1.6 | — |
| 辅助 / 表格 | 13px / 400 / 1.5 | 描述、时间戳 |
| 微型标签 | 12px / 500 / 1.4 | 徽标、单位 |

字族：`"PingFang SC", "Microsoft YaHei", system-ui, -apple-system, "Segoe UI", sans-serif`；数字区域启用 `font-variant-numeric: tabular-nums` 保证对齐全。

### 9.3 空间、圆角与阴影

| 令牌 | 值 |
| --- | --- |
| 内容最大宽度 | `1280px`，水平内边距 24px |
| 区块间距 | `24px`（小屏 16px） |
| 卡片内边距 | `20px` / `24px` |
| 卡片圆角 | `16px`（`rounded-2xl`） |
| 小元素圆角 | `8px`（徽标、按钮） |
| 阴影-静息 | `0 1px 2px rgba(15,23,42,.04), 0 8px 24px rgba(15,23,42,.06)` |
| 阴影-悬浮 | `0 2px 4px rgba(15,23,42,.06), 0 16px 40px rgba(37,99,235,.14)` |
| 导航栏高度 | `64px`（`h-16`） |

### 9.4 玻璃拟态配方

```text
bg-white border border-ink-600 shadow-card rounded-2xl
```

v1.32 起为单一浅色主题：实白卡面 + `ink-600` 浅灰边框 + 柔和投影（见 §11 语义色反转约定）。

### 9.5 微动效清单

| 场景 | 动效 | 参数 |
| --- | --- | --- |
| 卡片悬浮 | 上浮 2px + 阴影加深 | `transition-all duration-200 ease-out` |
| 指标数字 | 入场滚动计数 | 800ms，`easeOutCubic`，仅首次挂载 |
| 时间线节点 | 滚动进入淡入上移 | 12px 位移，400ms，同级节点 `delay + 80ms` |
| 图表维度切换 | 数值补间过渡 | 300ms |
| 导航下划线 | 宽度由 0 展开到 100% | 200ms |
| 主题切换 | 颜色过渡 | 200ms（避免 `transition: all` 造成的性能抖动） |

> 尊重 `prefers-reduced-motion`：开启时禁用滚动计数与淡入动效，仅保留状态切换。

---

## 10. 响应式设计

### 10.1 断点

| 断点 | 宽度 | 指标卡布局 | 其他调整 |
| --- | --- | --- | --- |
| `sm` | < 768px | 单列堆叠 | 表格转卡片列表；导航折叠为汉堡菜单；时间线竖线左移至 `left-2` |
| `md` | 768 – 1279px | 3 列（5 张卡换行） | 图表上下堆叠；详情表格纵向排列 |
| `lg` | ≥ 1280px | 5 列等宽 | 图表左右并排（2:1）；表格全量列展示 |

### 10.2 移动端要点

- 导航栏在小屏下折叠为汉堡按钮 + 抽屉菜单，抽屉使用玻璃拟态背景。
- 时间线卡片左右内边距压缩，地点与官网信息换行展示。
- 表格横向滚动时首列（组织名）`sticky left-0` 固定，背景不透明以免透视；例会矩阵沿用同一 sticky 首列策略，列头常驻个人出席率副标签。

---

## 11. 主题（v1.32 起：单一浅色主题）

- 实现方式：单一样式主题，无 `dark` class 切换；`color-scheme: light`。
- 语义色反转约定（v1.32，`tailwind.config.js` 一处定义全站生效）：
  - `ink` 色阶**明度反转**：`ink-950 #EEF1F6`（页面底）→ `ink-900 #FFFFFF`（卡片/表头/弹层）→ `ink-600 #D8DFEA`（最深深灰，用于边框）。原 `bg-ink-950/900/850` 写法零改动自动变浅；
  - `slate` 色阶**语义反转**：`slate-50 #101A2C`（最深=原暗底最亮的主文字）→ `slate-400 #55647C`（次级）→ `slate-900 #CDD2DB`（最浅）。原 `text-slate-*` 写法零改动自动变深；
  - `white` 保持纯白：品牌渐变按钮 / 徽章上的 `text-white` 仍是白字；**浅底上的标题**统一用 `text-slate-50`（#101A2C）；
  - `border-white/*`、`bg-white/[0.0x]` 等白色透明度类已全量映射为 `ink-950/*`（深墨透明，浅底可见），见 v1.32 版本记录。
- 图表颜色从 `lib/chart-theme.ts` 读取（`AXIS_TEXT` / `SPLIT_LINE` / 提示框均已配为浅底深字）。
- ⚠️ v1.31 及更早的「暗底灰字提亮」记录仅保留历史意义：v1.32 反转后 slate 色值已全部替换，**不要再按 v1.31 的色值理解 slate**。

---

## 12. 可访问性（A11y）

| 要求 | 实现 |
| --- | --- |
| 语义化标签 | `nav` / `main` / `section` / `table` / `th scope` / `footer` |
| 键盘可达 | 全部交互元素可 Tab 聚焦，焦点环 `focus-visible:ring-2 ring-blue-500/40` |
| 图表可读 | 每个图表提供 `aria-label` 与旁边的数据表格作为等价替代 |
| 状态播报 | 加载/错误容器加 `aria-live="polite"`；骨架屏加 `aria-busy="true"` |
| 对比度 | 正文与背景对比度 ≥ 4.5:1；渐变文字在浅色底上加深起始色 |
| 外链提示 | 新窗口打开的链接附带 `rel="noopener noreferrer"` 与视觉图标 |

---

## 13. 与后端的解耦承诺

| 承诺 | 说明 |
| --- | --- |
| 前端不感知数据来源 | 前端只认 04 文档定义的契约字段；后端换 Provider 不影响前端 |
| 字段命名一致 | `types/` 中的类型与 04 文档逐字段对齐，作为 Code Review 检查项 |
| 预留字段可选 | 契约中标注为可选的字段（如 `minutesUrl`、`delta`），前端必须有降级展示，不因缺失而报错 |
| 不硬编码展示数据 | 所有数字、名称、日期均来自接口；前端仅维护**文案常量**与**格式化规则** |

---

## 14. 身份匹配控制台（`/admin/identity`）设计

> 本节补记既有的身份匹配控制台设计中与 **Confluence 候选**相关的部分（ADR-0010 / 07 §P7）。

### 14.1 页面结构

沿用「左栏（自然人 / 组织花名册）+ 右栏（候选池 / 组织成员）」的双模式布局（模式由 `IdentityModeSwitch` 切换，ADR-0006）。本轮变更集中在**右栏候选池**：

| 区块 | 组件 | 本轮变更 |
| --- | --- | --- |
| 候选池 | `CandidatePool` | `confluence` 分组由「恒空」改为接入**账号级** `confluence-accounts.json`；组标题带「待认领 N · 已认领 M」计数；**v1.49 起每个平台分组内部拆成「待认领 / 已认领」两个独立可折叠小节**（默认展开待认领、收起已认领，见 §14.2） |
| 候选行 | `ClaimRow` | `confluence` 候选展示 `metrics`（需求 / 议题分享）；ADR-0014 起每条候选展示**组织归属**（见 §14.5） |
| 冲突弹窗 | `OrgConflictDialog` | ADR-0014 新增：认领目标与候选账号的归属不一致时，认领前弹模态确认（见 §14.6） |

### 14.2 分组、排序与深链

- **分组顺序固定**：GitHub → Confluence（`GROUPS` 常量顺序）。⚠️ **例会已移出认领范围（2026-12-18）**：`CandidatePool` 不再渲染 `meeting` 分组（接口 `meeting` 字段保留但恒为空数组，见 04 §5.3.11）。
- **组内两个独立小节（v1.49）**：每个平台分组内部固定为「**待认领** → **已认领**」两节，各自可折叠：
  - **待认领默认展开**，保留 amber 大框强调（黄色 = 待认领的专属语义，见 CONTEXT「待认领」）；
  - **已认领默认收起**，点击小节标题展开；标题始终带计数，收起时也能知道条数；
  - 搜索关键词非空时两节**强制展开**，避免命中结果藏在收起的「已认领」里被误判为「无匹配」；
  - 某平台无待认领账号时显示「该平台暂无待认领账号」占位行，与「已认领」小节折叠态并存（不会出现整组一片空白）。
- **深链预选**：URL query `?source=confluence`（或 `github`）时，自动滚动到并展开该分组（同时展开其「待认领」小节）；用于活跃度页「去账号认领」入口的落地。`?source=meeting` 因分组已移除而被忽略（不滚动、不报错）。
- **计数徽标**：组标题展示「待认领 N · 已认领 M」，与页面标题的汇总一致（标题汇总同时给出全池待认领 / 已认领总数）。

### 14.3 候选指标展示

- `confluence` 候选行**渲染** `metrics` 中的 `requirements` / `topicShares` 两项（与 `github` 候选渲染 `{pullRequests, commits, issues, linesChanged}` 对称，见 04 §5.3.11）。接口出参的 `metrics` 另含 `edits`（ADR-0011），但候选行**不展示**该维度——编辑量的展示露出为 ADR-0011 决策 8 所列的**四处**（两个明细表列、排行卡口径、环形图拆分）。
- ~~`meeting` 候选无 `metrics`，不渲染指标区。~~ 例会已移出认领范围（2026-12-18），候选池不再出现 `meeting` 候选；`ClaimRow` 中对 `meeting` 的分支仅为类型收窄而保留（`IdentityCandidate` 判别联合未变）。
- 指标为**只读派生值**，不参与认领动作；认领动作仍只提交 `source` + `accountKey`。

### 14.4 状态处理

- `confluence` 分组为空时的 `emptyLabel` 改为「Confluence 账号级数据尚未采集，或全部已认领」。
- `warnings` 非空时在池顶部提示（既有行为），不阻塞其它分组。

### 14.5 候选行的组织归属展示（ADR-0014）

- `github` / `confluence` 候选行底部展示**采集口径归属**徽标：有归属时显示组织名（`orgName`，缺失回退 `orgId`），未归属显示「独立开发者」；`confluence` 的徽标悬停提示归属来源（别名匹配 / 空间兜底 / 未归属）。例会已移出认领范围（2026-12-18），池内不再有 `meeting` 候选行。
- 已认领自然人的归属在「已归属 {姓名}」徽标内一并展示（`· {orgName}`），未归属显示「独立开发者」——与全局口径一致（`Person.orgId` 为空前端归入「独立开发者」）。
- 归属徽标为**只读展示**，不参与认领动作；冲突判定逻辑见 §14.6。

### 14.6 认领前的归属冲突确认（ADR-0014）

- **触发条件**（纯前端比对，认领点击时求值）：候选的采集口径 `orgId` **非空** 且 `≠` 认领目标的 `Person.orgId`。候选无采集归属（`null`）→ 无可比对象，直接放行不弹窗。（例会已移出认领范围，池内不会再出现 `meeting` 候选；代码里对 `meeting` 的放行分支仅作类型收窄保留。）
- **交互**：`OrgConflictDialog` 模态（沿用 `AdminTokenDialog` 模式：遮罩 + Escape 关闭），列明「账号自动匹配归属」与「自然人当前归属」；**提醒不阻断**（ADR-0008 决策 5）——
  - 目标自然人**已有归属**（硬冲突）：[取消] / [仍要认领]，确认后照常认领，两套口径保持不一致、不自动仲裁。
  - 目标自然人**未归属**：额外提供 [认领并归属到 {组织}] 快捷路径——**先认领，认领成功后**再 `PATCH` 自然人归属（复用 `useUpdatePerson`，无新接口）；认领被拒则不动归属，避免半成品状态。反向操作（把已归属的自然人改到账号的组织）**不提供**快捷路径，仍走详情抽屉。

### 14.7 组织模式右栏：待收纳 / 已收纳（v1.62）

> 组织 ↔ 开发者模式（`OrgMemberPanel`）与自然人 ↔ 账号模式的候选池**同构**：同一个「待办 / 已完成」两小节形态，避免两套模式的操作手感分裂。

| 区块 | 行为 |
| --- | --- |
| 列宽 | 组织模式网格为 `24rem + minmax(0,1fr)`（v1.62 由 `20rem` 加宽）：**左栏组织卡片更宽**（组织名单行截断 + 右侧「已收纳 N 人」），右栏收纳列表相应收窄 |
| 组织卡片 | **不展示组织身份**（`OrganizationTypeBadge`：TSC 成员单位 / 参与单位 / 运营单位 / 独立开发者）：该页只回答「谁属于这个组织」，身份分类属于首页组织墙 |
| 待收纳小节 | **`Person.orgId` 为空**（未归属任何组织）的自然人；**默认展开**，以 **amber 大框**整体框起（黄色 = 待处理的专属语义，与 §14.2「待认领」一致）；行卡片与 `ClaimRow` 同形（头像 + 姓名 + 归属 / 已认领徽标 + 右侧动作），额外保留勾选框以支持**批量收纳** |
| 已收纳小节 | **已归属任何组织**（含他组织）的自然人；**默认自动收起**，标题始终带「已收纳 N」计数，点击标题才展开。行内按是否属于所选组织分两种动作：属于所选组织 → 「已收纳」徽标 + [移出]；属于他组织 → [转入]（`PATCH orgId` 把归属改到所选组织，悬停提示「从「X」转入当前组织」） |
| 搜索 | 关键词非空时两节**强制展开**，避免命中结果藏在收起的「已收纳」里被误判为无匹配 |
| 计数 | 面板头部同步显示「待收纳 X 人（未归属）· 已收纳 Y 人（本组织 Z 人，派生）」 |
