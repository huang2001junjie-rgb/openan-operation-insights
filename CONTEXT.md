# OpenAN 运营洞察平台

汇聚 GitHub、Confluence、例会台账等来源的 OpenAN 社区协作数据，落盘为 `data/*.json`，对外提供洞察接口：看板接口只读；**身份匹配控制台是唯一写入口**，其写接口仅存在于 `/api/identity/*`（见 `docs/04` §5.3）。

> ⚠️ **跨机器规则**：`data/` **整体不入 git**（含 `data/source/meetings.xlsx`）；**部署机是唯一写入者**（采集 + 人工），开发机只读、凭据留空，需要数据时 `scp` 副本且不 commit。规则见 `docs/10` §2，命令与运维见 `docs/12`。

## Language

**空间 (Space)**: Confluence 的顶层容器，也是本项目 Confluence 采集的唯一单位（如 `OpenAN`）。"从 Confluence 的目标仓库取数"中的"仓库"指的就是它。
_Avoid_: 仓库, repo, 项目

**页面 (Page)**: 空间内的一篇文档。每页有创建者（creator）、一条版本历史（每次编辑记一个版本，作者为 version author）与若干标签。
_Avoid_: 文章, 文档条目, 内容

**标签 (Labels)**: 挂在页面上的自由文本标记。**不参与 Confluence 计数口径**：真实空间 `OpenAN` 只有 `tsc-minutes` / `pac-minutes` / `marketing-minutes` 三种会议纪要标签，**没有需求标签**；故需求与议题分享的选页一律改用**结构选择器**（标题 + 祖先链），不看标签。
_Avoid_: 分类, 类目, tag

**需求 (Requirement)**: 在 `Requirement Proposal` 页（须位于 `Release Planning` 之下）**需求表格**的 `Contacts` 列里，**每个 @ 提及各算 1 条**（一行两位联系人即两位各 1 条，故条数 = 提及数，不等于页数/行数）。选页与列名可用 `CONFLUENCE_REQUIREMENT_PAGE_TITLE` / `CONFLUENCE_REQUIREMENT_ANCESTOR_TITLE` / `CONFLUENCE_REQUIREMENT_CONTACT_COLUMN` 覆盖（留空取内置默认）。见 ADR-0009。
_Avoid_: 工单, 任务, issue

**议题分享 (Topic Share)**: 会议纪要页（标题匹配 `^\d{4}-\d{2}-\d{2} TSC Minutes$` 且父页匹配 `^\d{4} - TSC Minutes$`）`Agenda` 段**内**的全部 @ 提及（段落里的与表格行里的都算，实测分享人写在「议题标题 + @分享人」的段落里），**同一期同一账号最多算 1 次**（≈ 参加了几期会议的议题分享）。**只取该段**：同页 `Attendees & Representation` 段的 @ 是出席签到（占全页 80%），计入会得到"出席次数"。取代原先恒 0 的 `bestPractices`。见 ADR-0009 及其「后续修订」。
_Avoid_: 分享, 演讲, 议题, best practice

**出勤人数 (Participant Count)**: 某场 TSC 例会的**全场实到人数**，**含非成员列席者**，由运营在台账 xlsx 字面量「出勤人数」列逐场维护（可空），经 `import-meetings.ts` 落为 `MeetingAttendanceRow.participantCount`（ADR-0022）。**不是** `attendance` 布尔格中 `true` 的计数——后者只数矩阵成员列（8 列），恒 ≤ 8，与实到 21～26 人不是一回事；两者并列展示、不互相推导也不互相校验。平均 / 最大出勤人数由前端对已填点集派生，接口不返回。
_Avoid_: 出席率, 到会率, 参会人数（与 member 出席计数混用）

**需求级事实 (Requirement-level Fact)**: 需求口径的**行级原子事实**：「某账号在某页某需求行的 `Contacts` 列被 @ 提及」，一条 = 一行 × 一个提及账号（幂等键 `pageId+rowIndex+accountId`，行内重复提及折叠）。落盘 `data/confluence-requirements.json`（ADR-0021），**唯一读路径是个人模式的需求明细**（恒全历史、无时间维度）；与「需求 (Requirement)」的**账号级累计计数**并存但口径独立——组织级 / 账号级仍读 `confluence-accounts.json`。`release` 解析不到为 `null`（显式「—」不 guess）；页面 URL **不落盘**，读时按 `confluence.baseUrl + pageId` 派生；文件缺失是「**待采集**」态（空数组 + `updatedAt=null`），非错误。
_Avoid_: 需求明细（未点明与账号级计数的并存差异）, 需求事件

**认领 (Claim)**: 运营人工把某个来源账号（GitHub `githubId` / Confluence `accountId`）判定为某个自然人，结果作为一条**认领边**写入人工维护的 `data/identity-claims.json`（由 `source` + `accountKey` 指称来源账号）。采集器只读该表，不做自动匹配。**解除认领 = 物理删除该边**，账号随即回到候选池。⚠️ **例会已移出认领范围（2026-12-18）**：不再新建 `source = 'meeting'`（`accountKey` = 例会人名原文）的边；存量 8 条边已于 2026-12-19 在部署机清空（`IdentitySource` 枚举与落盘校验不变，仅为兼容历史数据）。
_Avoid_: 绑定, 关联, 自动匹配, 合并

**自然人 (Person)**: 跨来源被认定为同一个人的身份根，由不可变的人工分配标识 `personId` 指称（取可读 slug，重名时末尾加数字）；档案存于 `data/persons.json`，含展示名 `displayName` 与归属组织 `orgId`（可空）。一经创建仅可改名与调整归属，删除为不可逆物理删除（仅限误建）。
_Avoid_: 用户, 账号, contributor

**个人模式 (Person Mode)**: 活跃度页的第二种视角（与「组织视角」并列，URL `?mode=person`）。布局为**搜索优先 + 榜单右栏**：顶部是候选搜索框（`SearchSelect` 的 `size="lg"` 主入口形态，`/` 快捷键打开），其下左栏是选中对象的画像与明细、右栏是常驻的**自然人排行榜**（ADR-0025，见下条）——榜单是发现入口，不是「先看 20 行才知道能搜人」的前置关卡。选**自然人**看跨来源**统一画像**（GitHub 四项 + 仓库并集 + Confluence 三项 + 名下账号分解，恒双来源全量），或选**单个账号**直接下钻对应来源的明细（GitHub 事件 / Confluence 需求事实）。**来源（`?source=`）在个人模式同样生效**：决定榜单的指标组（GitHub 四项 / Confluence 三项，不混排）与左栏渲染哪一张明细卡；选中单个账号时来源被账号类型锁定。全部数字**服务端读时派生**（`/api/person-*` 端点，含 `person-rank` 共五个），前端只展示；`repos` 取名下账号 `repoIds` **并集**（非求和）；认领 many-to-many **全并**、无跨人物去重；画像与 Confluence 指标**恒全历史**——面板内时间区间**只作用于 GitHub 侧**（事件明细、画像与排行榜的 GitHub 段，ADR-0020）。候选池含未认领 / 多认领账号；入口是**一对并排的框**：左侧组织筛选器 + 右侧搜索框（只在筛选结果里找，见「组织范围」词条），已选的人是搜索框里的 token；实体选择器为**自绘可搜索 combobox**（非原生 select，ADR-0025 / ADR-0026）。
_Avoid_: 用户模式, 个人视角（与「认领目标」的左栏语境混淆时）

**组织范围 (Org Scope)**: 个人模式下按组织收窄**候选 / 榜单 / 摘要**的过滤器，实现「先按组织、再按个人」的筛选顺序；与组织视角的组织筛选是**同一层筛选**（同一个 URL 参数 `?org=`、跨视角保留）。**可选、单选**，空 ≡ 全部组织；候选含伪组织 `individual`（未归属桶，现实数据里绝大多数未认领账号落在该桶）。范围内账号**只列未认领且生效归属 = 该组织**的——已认领账号不重复列（其信息已在自然人画像里），多认领账号的归属由其自然人决定、列在账号级会与自然人级矛盾。**范围是左侧独立的组织筛选器，右侧搜索框只在筛选结果里找**（组织不作为搜索结果出现）；**没有结果时说明原因并给下一步**——范围内无匹配 → 「清空筛选，在全部组织中搜索」，范围内本来就没有候选 → 说明该组织还没有已认领且有贡献的自然人，也没有未认领账号。⚠️ **范围与已选的人互不覆盖**——换组织不清除已选的人（范围只决定候选与右栏人列表，明细照已选的人显示）；输入框为空时按 **Backspace** 逐级回退（先取消已选的人，再清空组织筛选）。范围只是「看哪一批人」，**不改变任何时间口径**，也不引入第二个「人数」口径——计数与搜索框、榜单同源（候选 / 榜单口径：有贡献的已认领自然人 + 未认领账号），因此与首页组织卡的人数**不可横向比**。见 ADR-0026。
_Avoid_: 组织筛选（那指组织视角筛选卡里的组织多选）, 范围路径 / 范围条 / 范围 token（已作废的呈现）, 被组织认领的账号（不存在这种关系——认领只发生在自然人与账号之间，账号的组织归属是「生效归属」）, 组织内成员（那是组织花名册口径）

**自然人排行榜 (Person Rank)**: 个人模式右栏常驻的跨来源 Top20 榜（`GET /api/person-rank`，ADR-0025）：主体为**自然人**（排除 bot、未认领账号不进榜），**指标按来源分组**——GitHub 五项（合并 PR / 提交 / Issue / 代码行 / **参与仓库并集**，ADR-0027 加入）或 Confluence 三项（需求 / 议题分享 / 编辑量），由视图脊的来源 chip 决定显示哪一组，两组**不混排**、各自记住选中项，**不做加权总分**；时间口径**双轨**——GitHub 段跟随面板 from/to 切片、Confluence 段恒全历史并在卡脚标注；服务端返回**全量自然人矩阵**（读时派生，复用 `deriveGithubFromEvents` + `toConfluenceAccountViews`），**Top20 截断与排序在前端**（与组织视角 ContributorRankCard 同形态），固定 Top20 不分页、卡内滚动；点击榜单条目 = 选中该自然人（URL `?person=` 联动画像）。⚠️ **Top20 只适用于未选组织范围时**：选中组织范围后**不截断**，列出该组织内全部有贡献的自然人（否则摘要行说 34 位、榜单只列 20 条，两个数字同屏打架，见 ADR-0026）。⚠️ 自 ADR-0027 起**保留零值**（零值自然人排在末位）且名次为**竞争名次**，与画像卡的「指标名次」同源。
_Avoid_: 贡献榜（与组织视角 ContributorRankCard 账号维度混淆）, 综合评分榜

**贡献者 (Contributor)**: **GitHub 账号维度**的纯自动采集账号档案（ADR-0023），存于 `data/github-accounts.json`（`schemaVersion` **3**），主键 `contributorId`（≈ GitHub login 小写）、稳定键 `githubId`。全部字段由 GitHub 采集器每轮写入覆盖（展示/归属字段 `name` / `avatarUrl` / `githubId` / 采集口径 `orgId`，以及 `github` 指标与 `repoIds` 基线快照）；原人工字段 `joinedAt` / `description` 已于 v3 删除。自**事件明细**上线后读路径只取**展示与归属字段**，其 `github` 指标与 `repoIds` 降级为**基线快照**（对外数字一律由事件派生）。**不是**自然人：多个 Contributor 可认领为同一 Person，一个 Contributor 只对一个 GitHub 账号。与「自然人 (Person)」严格区分，勿混用「用户/成员」指代。⚠️ 有档案但本轮无事件的账号**不进任何出参**；反之事件里有、档案里没有的 login 由派生层用事件 `author` 快照**兜底合成**（不会丢）。
_Avoid_: 用户, 成员, 自然人

**账号榜 (Account Rank)**: 组织视角右栏的「个人贡献排行」（`ContributorRankCard`）与 Confluence 侧的「个人成果排行」（`ConfluenceAccountRankCard`）的合称——**主体是平台账号**（GitHub Contributor / Confluence 账号），与主体为自然人的「自然人排行榜」是两张不同的榜；卡右上角可切**排行主体维度**：「账号」（逐账号一行）或「自然人」（名下已认领账号全并求和）。ADR-0027 起：随组织筛选**分页列出全部**（不再截断 Top 8；**每页条数可选 5 / 10 / 20，默认 10**）；**保留零值**（当前指标为 0 的行灰显、排在末位）；名次为**竞争名次**；**点行下钻明细、点认领人姓名看自然人画像**（均跳个人视角，跳转时清掉组织视角的 `org` / `repo`）。**信息行只有三类、且在一行内**——账号维度「账号名 · 认领人姓名 · 组织 logo」，自然人维度「姓名 · 账号名 · 组织 logo」——其下是进度条；**组织只显示 logo、不显示组织名**（组织名只在 logo 悬停提示里）；未认领账号不显示认领人占位。⚠️ 出榜范围仍是「**区间内有贡献的账号**」——区间内无任何事件的账号**不出榜**（榜单是人物枚举，不是全覆盖桶），故「所选组织下全部账号」不等于组织花名册。⚠️ **自然人维度只列已认领自然人**（未认领账号与 bot 不计入），且**仓库筛选不生效**（自然人矩阵无仓库维度），故两个维度的总人数不可横向比。
_Avoid_: 个人贡献排行（易与自然人排行榜混淆）, 贡献榜, Top 8 榜

**认领人 (Claimants)**: 某个来源账号**被哪些自然人认领**——接口出参 `claimedBy`（`{ personId, displayName }[]`），**多认领全并**（按认领边顺序、同 `personId` 去重），未认领为空数组（界面显示「待认领」）。与账号级 `personId` 是**两个口径**：后者只留**首条**认领边（ADR-0017 决策 4，用于归属判定与自然人归集），前者用于**展示**。故多认领账号会显示两个认领人，而其贡献只归首条那个自然人。
_Avoid_: 绑定人, 关联用户, 认领者（统一用「认领人」）

**指标名次 (Metric Rank)**: 个人模式选中自然人后，画像每个指标（GitHub 五项 / Confluence 三项）显示的「**名次 / 总人数**」（ADR-0027）。**竞争名次**（`1,1,3`）：并列同名次、下一名跳号；**零值参与排名**（0 是事实，不给名次会被读成没数据）；**分母 = 参与排名的全体**（含零值），与右栏自然人排行榜**同源同口径**（有贡献的已认领自然人、排除 bot 与未认领账号）并**跟随组织范围 `?org=` 收窄**——否则会出现「榜上第 3、卡片说第 12」。时间口径随指标所属来源（GitHub 跟随区间、Confluence 恒全历史）。
_Avoid_: 排名, 评分, 百分位（本项目不做加权总分与百分位）

**数据粒度（事件级 / 个人级 / 组织级）**: 同一来源按多种粒度落盘 —— **事件级**（一条 = 一个已合并 PR 或一条 Issue，`github-events.json`，**GitHub 侧唯一原子事实**）、**个人级**（按**平台账号**，如 `github-accounts.json`；Confluence 侧为 `confluence-accounts.json`）与**组织级**（按 `orgId` 聚合，如 `github-organizations.json` / `confluence-organizations.json`）。命名规则 `<source>-<grain>.json`。个人级的**主体是平台账号**（GitHub `githubId` / Confluence `accountId`），自然人归属是由认领边**派生**的结果，故个人级文件用 `accounts` 而非 `persons`。粒度由**读者**决定，但**权威只有一层**：GitHub 侧组织级 / 个人级 / 仓库级三段全部由事件级**读时派生**，个人级与组织级落盘文件退为账号档案与基线快照；Confluence 侧无事件级，个人级即原子事实、组织级派生（ADR-0008 / ADR-0010 / ADR-0017）。
_Avoid_: 汇总表/明细表（易与页面混淆）, 三层都当权威

**原子事实 (Atomic Fact) / 派生投影 (Derived Projection)**: 原子事实是平台**最细的可复算粒度**（GitHub：**事件**——一条已合并 PR 或一条 Issue；Confluence：账号 × 维度计数），**删掉后算不回来**（要重跑采集器打外部 API）；派生投影是由原子事实聚合出的层级（账号级视图、仓库级行、组织级计数、候选人池、独立开发者人数），**删掉后能算回来**。原则：**只写原子事实，层级差异一律用派生表达**，避免同一份数字被双写而悄悄漂移。GitHub 侧已收敛到**单一原子事实** `github-events.json`：账号级（`github-accounts.json` 的 `github` 指标）与组织级（`github-organizations.json`）的双写都已**切断读路径依赖**（对外只认派生值），落盘副本降级为账号档案 / 基线快照；彻底合并另立 ADR（ADR-0008 遗留债 2 → ADR-0017 遗留债 1）。
_Avoid_: 明细/汇总（措辞过泛）

**读时派生 (Read-time Derivation)**: 派生投影的**计算时机**——在请求处理过程中现算，结果**不落盘**。对立面是**写时派生**（采集 / 写入时算好并落盘，如已废止的 `home.json.externalDeveloperCount`）。读时派生的收益是**改完即生效**：认领 / 解除 / 改 `Person.orgId` 后下一个请求就是新值，不重跑采集器、不重启进程；代价是每请求重算，故需缓存**原子事实文件**（`JsonRepository` 按 mtime 失效，ADR-0017）而非缓存派生结果。派生函数必须是**纯函数**（同输入同输出、无副作用）。两个来源同构但**跳数不同**：Confluence 一跳（账号级 → 组织级，`deriveOrganizationWiki`，ADR-0010）；GitHub **两跳**（`deriveGithubFromEvents` 事件 → 账号级视图 + 仓库聚合，`deriveOrganizationContributions` 账号级 → 组织级，ADR-0017 + 事件明细收敛）——三段共用**同一次**第一跳，故「组织级 ≡ 账号级 ≡ 仓库级」由函数形状保证。
_Avoid_: 实时计算（未点明"不落盘"）, 落盘派生值

**全覆盖派生 (Full-coverage Derivation)**: 派生组织级投影时遍历**组织档案全集**，无账号命中的组织**记 0 而非跳过**。这样「组织级之和 ≡ 账号级之和」这条恒等式由**函数形状**保证（而非靠测试或重算时机），于是不会出现「`commits = 0` 但 top3 有人」的自相矛盾。部分覆盖是漂移得以长期存活的根因（`github-organizations.json` 只有 4 桶时，归属漂移无人察觉；现测快照 `huawei` 1504 vs 派生 1578，其中 29 commits 是真漂移、70 commits 是认领边搬家，详见 `docs/06` §2）。
_Avoid_: 有值才建桶, 稀疏聚合

**双写 (Dual Write)**: 同一事实存两份（一份原子、一份派生落盘），由**不同写入者在不同时刻**产生，而系统无机制强制一致 → **必然漂移**，且因两份数据常来自不同端口而互不核对。处置原则：切断读路径依赖、落盘副本降级为基线快照，而不是加同步逻辑（同步逻辑只是把漂移点搬家）。
_Avoid_: 冗余备份（暗示无害）, 缓存

**基线快照 (Baseline Snapshot)**: 采集器**仍写**、但读路径**不再作为对外真相**的落盘副本，只用于采集侧告警与漂移比对（`github-organizations.json`、`confluence-organizations.json`、`github-accounts.json` 里的 `github` 指标与 `repoIds`，以及账号档案上的采集口径 `orgId`——后者仍**参与**归属判定的第二优先级，故不是纯快照）。与 `data/.snapshots/**` 的**历史快照**严格区分：后者是某时刻的只读留痕，**刻意不改写**（改写等于伪造历史），故其中仍存的退休枚举不得用于校验当前数据（见 `docs/07` §2.2 P1 硬约束）。⚠️ 历史快照**不是自动机制的产物**——当前 `JsonRepository` 只有「临时文件 + rename 原子替换」，不写该目录，新环境不会自动生成它（见 `docs/10` §4.4）。
_Avoid_: 权威数据, 缓存, 历史快照

**唯一写入者 (Single Writer)**: 本项目有两个写入来源——**采集脚本**（GitHub / Confluence / 例会台账）与**人工**（身份控制台写接口、直接编辑 JSON / xlsx），而部署机与开发机都能执行它们。故定死一条规则：**部署机是唯一写入者，开发机只读**（凭据三项留空 ⇒ 写通道物理不可用）。`data/` 因此**整体不入 git**：`git pull` 不再覆盖采集器 / 人工写入的数据（`github-accounts.json` 自 ADR-0023 起为纯自动采集产物，采集器每轮覆盖，无人工字段）也不会跨机冲突。代价：`git checkout data/` 救火失效、新克隆仓库没有 `data/`；回滚只能靠部署机每日全量 `tar` 备份。规则见 `docs/10` §2 / §4，命令与恢复步骤见 `docs/12`。
_Avoid_: 两台机器各写各的, 把 `data/` 提交进仓库

**归属 (Org Assignment)**: 自然人所属的组织，**只存 `Person.orgId` 一处**，是该关系的唯一真相；为空表示未归属（前端归入「独立开发者」）。组织档案 `organizations.json` 上**不存**成员清单。与**账号级自动归属**（采集器按 `aliases` / `emailDomains` 写入平台账号档案的 `orgId`，即**采集口径**）是两套口径而非两套真相：采集口径只回答「采集器看到了什么」，**不再是对外展示值**；两者由「生效归属」仲裁（Confluence 见 ADR-0010，GitHub 见 ADR-0017）。`unattributed` 是伪组织，**不可**被指派为 `Person.orgId`，只能由生效归属兜底产生。
_Avoid_: 组织成员字段, 成员表

**生效归属 (Effective Org)**: 平台账号**对外展示**的组织归属，**读时派生**，两个来源同构：`effectiveOrgId = 认领边派生的 Person.orgId ?? 采集口径 orgId ?? unattributed`（Confluence 的采集口径是 alias → 空间，GitHub 是 `aliases.github` → `emailDomains`）。与落盘的 `orgId`（**采集口径**）严格区分：生效归属记「当前应展示给谁」。认领 / 解除 / 改 `Person.orgId` 后**立即变化**，无需重跑采集器；组织级投影（`GET /api/wiki`、`GET /api/contributions`）与首页「独立开发者人数」都按 `effectiveOrgId` 求和，故「组织级 = 账号级求和」结构上恒成立。见 ADR-0010（Confluence）、ADR-0017（GitHub）。
_Avoid_: 用 `orgId` 指代对外值, 采集归属

**独立开发者 (Independent Contributor)**: **生效归属**为伪组织 `unattributed` 的贡献者——既没被认领到有归属的自然人，采集口径也没命中任何组织。首页「独立开发者人数」即此计数，**机器人账号不计入人数**（其代码量仍计入总量，见 ADR-0017）。与真组织 `personal`（Personal，`type=tsc`）**互斥**：归属到 Personal 的人是已归属，不是独立开发者。
_Avoid_: 独立贡献者, 外部开发者, external developer, 未归属账号（后者专指 Confluence 采集状态文件里的 `unattributedAccounts[]`，是采集口径概念）

**活跃来源 (Activity Source)**: 社区活跃度页当前呈现的口径，二取一——`github`（代码协作指标：PR / 提交 / Issue / 代码量）或 `confluence`（成果文档指标：需求 / 议题分享）。由**视图脊**右侧的来源 chip 控制、写入 URL query `?source=`（默认 `github`），在**组织视角与个人视角下都生效**：组织视角决定读哪套数据、明细表用哪些列；个人视角决定排行榜的指标组与左栏渲染哪一张明细卡（选中单个账号时被账号类型锁定）。切换不改变其它筛选条件。⚠️ **组织视角下两套来源不混排**：GitHub 视图的组织明细表只含 GitHub 四项（不发 `/api/wiki`），Confluence 三列只在 Confluence 视图的明细表出现——两侧口径不同（Confluence 无仓库 / 时间维度、恒全历史），同表并列会被读成同一口径。⚠️ 两张组织明细表**只列有贡献的组织**（四项 / 三项全为 0 的组织不出行）；默认排序 GitHub 按**提交数**（并列比 合并 PR → Issue → 代码行数）、Confluence 按**编辑量**（并列比 议题分享 → 需求）。⚠️ 「组织贡献分布」与「个人贡献排行」**共用一个指标选择器**（页面级 `MetricPicker`，渲染在两张卡之上，卡内不各自带切换）——环图与榜单必须看同一个指标，否则会出现「环图说提交、榜单说 Issue」的错位；GitHub 四项默认提交数、Confluence 三项默认需求。
_Avoid_: 数据源, 来源（易与 `IdentitySource` 混）

**未归属账号 (Unattributed Account)**: Confluence 采集时**在正文里被 @ 到**（因此产生了 `requirements` / `topicShares` 计数）但未落到任何组织的账号，被写入独立状态文件 `data/.sync-state.confluence.json` 的 `unattributedAccounts[]`（含 `accountId` / 展示名 / 两个维度的量），供运营补 `aliases.confluence` 或补认领边后回归组织。其计数在补录前统一落在伪组织 `unattributed`。
_Avoid_: 未知用户, 黑名单, orphan

**未能解析的联系人 (Unresolved Contact)**: 需求表格 `Contacts` 列里写成**纯文本** `@某人`（而非真正的 mention）因而解析不出 `accountId` 的行；**不猜、不丢**，连同页 + 行号 + 需求标题 + handle 原文写入状态文件 `unresolvedContacts[]`，运营把正文改成真正的提及后重跑即可计入。
_Avoid_: 脏数据, 异常行

**组织花名册 (Org Roster)**: 「组织 → 其下开发者」的**派生视图**，由 `Person.orgId` 分组得到，不落盘。"查询组织下所有 dev"即读该视图，写入仍只经由 `Person.orgId`。
_Avoid_: 落盘的组织成员列表

**候选池 (Candidate Pool)**: 待认领 / 已认领的来源账号集合，由 `github-accounts.json` 与 `confluence-accounts.json`（账号级，ADR-0010）**实时派生**，不落盘、零维护。按来源分两组，顺序固定为 **GitHub → Confluence**；支持 `?source=confluence` 深链预选分组（供活跃页「去账号认领」入口落地）。⚠️ **例会已移出认领范围（2026-12-18）**：不再从 `meetings.json` 派生候选，接口 `meeting` 字段保留但恒为空数组，前端不渲染该分组（`?source=meeting` 被忽略）。每条 GitHub / Confluence 候选带**采集口径归属**（`orgId` / `orgName`，Confluence 另带 `orgSource`），`claimedBy` 带各认领自然人的归属（ADR-0014）；认领目标归属与候选采集归属不一致时，认领前弹模态确认（**提醒不阻断**），自然人未归属时提供「认领并归属到该组织」快捷路径（先认领、成功后再改归属）。分组内按 `claimedBy` 是否为空分「已认领 / 待认领」两小节，**待认领小节以黄色大框强调**（颜色约定见「待认领」词条）。
_Avoid_: 账号表

**待认领 (Pending Claim)**: `claimedBy` 为空的候选账号——尚无任何认领边指称它的来源账号。候选池每个来源分组的「待认领」小节收纳全部未认领账号，以**黄色大框**（amber 边框 + 浅黄底）整体框起，小节内行卡片统一浅底；候选池头部与分组头的「待认领 N」计数同步黄色。**黄色在认领界面是待认领的专属语义**：行级冲突与归属不一致确认弹窗一律红色（rose），降级警告等真警示才用琥珀；在认领界面新增黄色元素前先对照本条。
_Avoid_: 未认领（指称同物，界面文案与词条统一用「待认领」）, 未归属账号（那是 Confluence 采集状态概念）

**待收纳 (Pending Collection)**: 组织 ↔ 开发者模式下，**`Person.orgId` 为空**（尚未归属任何组织）的自然人。右栏「待收纳」小节**默认展开**并以**黄色大框**整体框起——与「待认领」同一条颜色语义（黄色 = 待处理），行卡片与候选池的 `ClaimRow` 同形，另加勾选框以支持批量收纳。⚠️ 口径是**自然人自身是否已有归属**，不是「相对所选组织」：已归属他组织的人属于「已收纳」，行内按钮是 [转入]（改为归属所选组织），不是 [收纳]。
_Avoid_: 未认领（那是账号级概念）, 未归属（指 `Person.orgId` 为空本身——两者同指这批人，但词条名用「待收纳」）, 不在本组织（会与「已收纳」的判定混淆）

**认领目标 (Claim Target)**: 自然人模式下左栏花名册中被选中的自然人，是候选池「认领」动作的唯一对象；页面级瞬时状态，不落盘、不进 URL。与「详情抽屉」是两个**独立**状态：选中不打开抽屉，关抽屉不清空目标（ADR-0006）。
_Avoid_: 当前用户, 选中的人（用于指代详情对象）

**详情抽屉 (Person Detail Drawer)**: 自然人模式下由行内「详情」按钮单独打开的模态面板，用于改名 / 调整归属 / 解除认领 / 物理删除。开关不影响认领目标（ADR-0006）。
_Avoid_: 用「选中」兼指打开详情

**代码行数 (Code Lines)**: **静态存量**指标（docs/13）：`总行数 = 非测试物理行 + 测试物理行`。物理行含空行与注释、最后一行无换行也计 1；文件范围为 git 跟踪的文本文件，**排除锁文件 / >100KB 的 JSON 生成数据 / 依赖目录 / 二进制**；测试行只统计 `test/`、`tests/` 目录下的**代码语言**文件（shell e2e、fixtures 不计入任何一列）。快照按固定 commit 冻结（`data/code-lines.json`，`snapshotAt` + 每仓 `commit`）。**组织归属**由同一批文件跑 `git blame -w -C -C`（当前行归最后修改者）落为每仓库 `authors[]`（只存 login / githubId / 邮箱域名 / 匿名 key，**不落完整邮箱**），读时派生 `byOrg[]`（认领 → 账号采集口径 → `emailDomains` → `unattributed`），恒有 `Σ byOrg ≡ 总行数`；首页组织卡第一格展示该组织的**总行数**（`null` = 快照不可用，显示「—」）。⚠️ 与「代码变更量」不是同一量纲，**不可相加或互换**。
_Avoid_: 代码量（与变更量混读）, 代码规模（未点明是静态快照）, PR 行数

**代码变更量 (Lines Changed)**: **累计流水（churn）**指标：已合并 PR 的 `additions + deletions` 累加，含删除行、文档、配置与生成物，按 PR 逐条可对账；用于活跃度 / 排行榜，可随区间读时切片。它是现有 `linesChanged` 的口径，**不是**当前代码存量；看板与文档中一律称「代码变更量」，不再简称为「代码量」。
_Avoid_: 代码量（易与存量混）, 代码行数（那是静态快照）, 净增行数

**时间口径 (Time Basis)**: 一组数字回答的是「**全量**还是**某区间**」——本项目里同名的指标可能落在两种口径上，故**必须成对读出**：说「提交数 1813」而不说口径等于没说。当前分三档：① **全量口径**（不带区间，见下）；② **区间口径**（GitHub 侧，见下）；③ **混合口径**（`GET /api/contributions/summary` 的 `totals`——GitHub 四项跟随区间、Confluence 三项恒全量，出参不携带口径标记）。已知分叉：**首页与组织卡恒为累计（全量口径）**，活跃度页 GitHub 侧可按区间；Confluence 侧（`/api/wiki`、`/api/confluence-accounts`）**恒为全量**（无时间维度明细）。前端必须把口径**写在脸上**：Confluence 视图禁用区间筛选器并在榜卡注明「全历史累计」、组织卡标签带「（累计）」（ADR-0018）。组织视角下两套口径由**来源视图隔离**——GitHub 视图的组织明细表不展示 Confluence 列（见「活跃来源」），不再靠「全历史」角标提示混排。
_Avoid_: 时间范围（只指入参，不指口径）, 累计/区间（不加限定就说，易与首页的累计混）

**全量口径 (Full-history Basis)**: **不带 `from` / `to`** 时的读法，统计全部事件，是本项目**默认**口径。实现上不是「区间从 -∞ 到 +∞」，而是 `filterEventsByRange` 对 `undefined` **原数组同引用返回**（不遍历、不复制）——「不带区间 ≡ 全量」因此是可被 `===` 断言的实现事实，不只是语义约定（`identity-check` 场景 7 直接断言同一引用）。⚠️ 与 Confluence 侧的「恒为全量」**不同**：前者是**缺省**（给了区间就会切），后者是**不可切**（给了区间也恒不过滤）。
_Avoid_: 默认区间（那是前端 UI 概念，见下）, 全部时间（那是预设按钮的文案）

**区间口径 (Range Basis)**: 带 `from` / `to` 时只统计**事件时间戳**落在**半开区间** `from <= timestamp < to` 内的事件，是**视图属性**而非事实属性——`github-events.json` **恒存全量**，区间是**读时切片**（唯一谓词 `filterEventsByRange`，在 `deriveGithubFromEvents` 之前切一刀）。日界按 **Asia/Shanghai** 由**前端**翻成时刻（`rangeStartInstant` = 当日零点，`rangeEndInstant` = **次日**零点），后端只比 epoch 毫秒、不解析时区、不认识「日期」。`from > to` → `40002`；`from == to` **合法**（空区间，命中 0）；单侧缺省则该侧无界。**仅 GitHub 侧生效**：组织级 / 账号级 / 仓库级三段共用同一谓词，故恒等式「组织级 ≡ 账号级 ≡ 仓库级求和」在**任意区间**下成立（ADR-0018）。
_Avoid_: 时间筛选（曾同时指入参、遗留债与视图属性三种东西）, 阶段三（已结清）

**事件时间戳 (Event Timestamp)**: `github-events.json` 每条事件的 `timestamp`——PR 取 `mergedAt`、Issue 取 `createdAt`，ISO 8601 **时刻**。自 `schemaVersion` **2** 起为**必填**：它是区间口径的**唯一**切片依据，可空会让同一份文件在「全量 / 区间」两种读法下给出**两个总量**（恒等式当场破产，且破在默认视图上最难发现）。故缺时间的记录在**采集期整条拒绝**（不落盘、不进聚合）+ `WARN` + `.sync-state.json` 的 `untimedEvents` 累计。真通道结构上产不出这种记录（PR 只查 `states: MERGED` ⇒ `mergedAt` 必存在，Issue 必有 `createdAt`），拒绝是**回归护栏**而非日常路径（ADR-0018 决策 4）。
_Avoid_: 创建时间（Issue 才是 `createdAt`）, 采集时间（那是文件 `updatedAt` / 游标 `collectedAt`）

**默认区间 (Default Range)**: 前端活跃度页**未做任何选择**时的区间状态——`DEFAULT_FILTERS.from` / `.to` 均为**空串**，即**全量口径**。⚠️ 刻意**不硬编码年份**：此前写死的 `2026-01-01..2026-12-31` 在区间不生效时无害，一旦生效就会在 2027-01-01 让页面**静默变成全 0 空视图**。「本年」等快捷值改由 `RANGE_PRESETS` 预设按钮提供（全部时间 / 本年 / 近 90 天，「本年」按 `new Date().getFullYear()` 现算），选中态由 `activePreset` **反推**而不另存状态（ADR-0018 决策 2）。
_Avoid_: 初始时间范围, 默认时间（未点明它是"空 ≡ 全量"）
