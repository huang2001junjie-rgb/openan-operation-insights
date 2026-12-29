import { useMemo, useState } from 'react';
import { Badge } from '@/components/ui/Badge';
import { AsyncState } from '@/components/ui/AsyncState';
import { SkeletonList } from '@/components/ui/Skeleton';
import { IconBolt, IconChevronDown, IconChevronRight, IconLayers } from '@/components/icons';
import { BrandMark } from '@/components/layout/BrandMark';
import { CommunityOverview } from '@/features/home/CommunityOverview';
import { CodeMetricSelect, codeMetricOf, type CodeMetric } from '@/features/home/CodeMetricSelect';
import type { RosterGroup } from '@/features/home/PersonUnitChart';
import type { PulsePoint } from '@/features/home/TodayPulse';
import {
  SHANGHAI_OFFSET_MINUTES,
  shanghaiDate,
  shanghaiStartOfDay,
  shiftDate,
  toInstant,
} from '@/features/home/daily';
import { NextSummitBanner } from '@/features/home/NextSummitBanner';
import { OrganizationWall } from '@/features/home/OrganizationWall';
import { OrgMembersDrawer } from '@/features/home/OrgMembersDrawer';
import { useContributingOrganizations, useHomeSummary } from '@/hooks/useHomeSummary';
import { useContributionSummary, useDailyContributions, useRepoContributions } from '@/hooks/useActivity';
import { useIdentityPersons } from '@/hooks/useIdentity';
import { useRepoReleases } from '@/hooks/useRepoReleases';
import { cn } from '@/lib/cn';
import { formatDateTime } from '@/lib/format';
import { APP_VERSION } from '@/lib/version';
import type { PersonListItem } from '@/types/contract';

/** 「今日脉冲」的序列长度（天） */
const PULSE_DAYS = 30;

/**
 * 暂时隐藏「数据更新于」：该时间取 `home.json` 的文件时间，人工维护、**不代表采集新鲜度**
 * （数字新、时间旧，见 docs/06 §3 / ADR-0017 遗留债 7）。首页改为分别展示
 * GitHub / Confluence 两个来源的刷新时间（各自原子事实文件的信封 updatedAt）。
 */
const SHOW_DATA_UPDATED_AT = false;

/**
 * 指标口径条目（首页口径说明，默认折叠）；口径变更须同步修改后端契约与前端类型
 */
const METRIC_DEFINITIONS: Array<{ term: string; def: string }> = [
  {
    term: '社区贡献人数',
    def: '身份匹配控制台维护的**自然人**档案总数（persons.json 全量，含尚未归属组织的）。同一人在 GitHub 与 Confluence 的多个账号只算 1 人；⚠️ 与组织卡片上的「贡献人数」（平台账号去重数）**不是同一口径**，别横向比',
  },
  {
    term: '组件数',
    def: '采集范围内的仓库（组件）总数，取 github-releases.json 的 repositories 清单长度——含尚无任何贡献事件的仓库，与版本发布页的分母同源',
  },
  {
    term: '代码（可选口径）',
    def: '台账第 4 格的标签是一个**下拉**，可在「提交数（commit）」与「代码变更量（新增 + 删除行数）」之间切换；切换后该格数字、单位、今日脉冲与组件版图**一起换口径**（避免同屏两套口径）。两者都由事件明细读时派生、按生效归属求和、含机器账号，本页恒为累计值（全量口径）。⚠️「代码变更量」是**累计流水**（PR additions + deletions），既不是当前代码存量、也不是净增行数；存量口径见下一条与 docs/13',
  },
  {
    term: '代码行数（仓库快照）',
    def: '静态存量口径：**非测试物理行 + 测试物理行 = 总行数**。物理行含空行与注释；排除锁文件、>100KB 的 JSON 生成数据、依赖/构建目录与二进制；测试行只算 test/、tests/ 目录下的代码语言文件（shell e2e、fixtures 不计入）。快照按固定 commit 冻结（`data/code-lines.json` + `GET /api/code-lines`）。**组织归属**由同一批文件跑 `git blame -w -C -C`（当前行归最后修改者）派生，恒有 `Σ 各组织 + 独立开发者 ≡ 总行数`；组织卡第一格展示该组织的**总行数**（`null` = 快照不可用，显示「—」）。⚠️ 与「代码变更量」是两个指标，不可相加或互换。详见 docs/13',
  },
  {
    term: '今日提交 / 昨日提交',
    def: '按日分桶的已合并 PR 内提交数（`GET /api/contributions/daily`，日界偏移由前端给 480 = 北京时间）。**展示口径随数据新鲜度切换**：今天已采集 → 「今日提交」（截至采集时刻）+「较昨日同期」；今天尚未采集 → 改看「昨日提交」并写明今日尚未采集（GitHub 每 6 小时采集一次，今日首次刷新之前「今日」几乎必然是 0，那是「还没采」不是「没人写」）；连昨日都没采 → 不给数字，只给告警。⚠️ **不是实时流**：数字恒与「截至 HH:mm 采集」成对出现。「较昨日同期」比的是昨日**同一时刻之前**的量，不是昨日全天',
  },
  {
    term: '伙伴单位',
    def: 'home.json 中运营维护的计数（partnerCount），口径为 organizations.json 内的 TSC 成员单位与参与单位（不含运营单位 LFN 与独立开发者；二者单列在「其他」区块）',
  },
  {
    term: '独立开发者',
    def: '生效归属为伪组织 unattributed（type=individual）、且非机器账号的 GitHub 贡献者数；生效归属 = 人工认领优先于采集推断，改完即时生效（不落盘、不等采集）',
  },
  { term: '社区峰会', def: 'summits.json 中全部峰会条目数' },
  { term: '应用案例', def: '年度案例登记表中通过评审的案例数' },
  {
    term: '投入人数（组织卡片）',
    def: '归属该组织的自然人数（Person.orgId = 该组织），与「贡献人数」不同口径；点击数字可查看全部人员名单，并跳到活跃度页个人视角看画像',
  },
  {
    term: '贡献组织',
    def: 'TSC 成员单位与参与单位按运营人工排位的展示顺序（displayOrder）升序排列，同值/缺失按名称升序兜底；两项贡献量均为 0 的组织显示「暂无贡献」。卡片按平台拆成 GitHub / Confluence 两个区块',
  },
  {
    term: '其他',
    def: '运营单位（LFN）与独立开发者（伪组织 unattributed）单独列在贡献组织之后；卡片指标与贡献组织同口径，但不计入伙伴单位数',
  },
  {
    term: 'GitHub 区块',
    def: '代码变更量 = 已合并 PR 的新增 + 删除行数（github.linesChanged，累计流水，非存量）；提交数 = 已合并 PR 内提交总数（github.commits）；贡献人数 = 有任一 GitHub 贡献记录（PR / 提交 / Issue）的非机器账号去重数。三项均由事件明细读时派生、按生效归属求和。本页恒为累计值（全量口径）',
  },
  {
    term: 'Confluence 区块',
    def: '编辑次数 = 编辑量（作为页面版本作者的版本条数，含创建那一次，ADR-0011）；贡献人数 = 有任一 Confluence 贡献记录（编辑 / 需求 / 议题分享）的账号去重数。本页恒为累计值（全量口径）',
  },
  {
    term: '贡献明细',
    def: '卡片页脚的「贡献明细」跳到活跃度页并选中该组织（/activity?org=<orgId>，GitHub 视图）；区间与仓库筛选需在该页自行选择',
  },
  {
    term: '数据刷新时间',
    def: 'GitHub 取 github-events.json、Confluence 取 confluence-accounts.json 的信封 updatedAt——即最近一次采集落盘的时刻（不做时区改写，按浏览器本地时区展示）。home.json 的 updatedAt 由人工维护，不代表采集新鲜度，故不在此展示',
  },
  {
    term: '时间口径',
    def: '本页（首页）所有数字恒为**全量口径**（累计），没有区间筛选器；活跃度页的 GitHub 数字可按时间区间（半开区间 from ≤ 事件时间 < to，日界按北京时间）过滤，未选区间时同为全量口径。Confluence 侧无时间维度明细，任何视图下都是全量累计',
  },
];

/** 单个来源的刷新时间：小圆点 + 来源名 + 时刻；null（首次采集前）显示「待采集」 */
function FreshnessItem({
  label,
  dotClass,
  updatedAt,
  isLoading,
  sourceFile,
}: {
  label: string;
  dotClass: string;
  updatedAt?: string | null;
  isLoading: boolean;
  sourceFile: string;
}) {
  const text = isLoading ? '加载中…' : updatedAt ? formatDateTime(updatedAt) : '待采集';
  return (
    <span
      className="inline-flex items-center gap-1.5 text-xs text-slate-500"
      title={`最近一次采集写入 ${sourceFile} 的时间（按浏览器本地时区展示）`}
    >
      <span className={cn('h-1.5 w-1.5 rounded-full', dotClass)} aria-hidden />
      <span>{label} 数据刷新</span>
      <span className={cn('numeric', updatedAt ? 'font-medium text-slate-300' : 'text-slate-500')}>
        {text}
      </span>
    </span>
  );
}

export function HomePage() {
  const summary = useHomeSummary();
  const organizations = useContributingOrganizations();
  /** 全部自然人：首页「社区贡献人数」总数与各组织「投入人数」名单的同一份来源 */
  const persons = useIdentityPersons();
  /** 组件数：采集范围内仓库总数（版本发布页同源分母） */
  const releases = useRepoReleases();
  /** 代码量：全量口径提交总数（不带区间，与首页其余数字同口径） */
  const commitTotals = useContributionSummary();
  /** 组件版图：仓库维度贡献（全量口径，与提交总数同源） */
  const repoContributions = useRepoContributions();

  /**
   * 「代码量」这一格的口径：提交数（默认）/ 代码行数。
   * 一个开关同时驱动台账第 4 格、今日脉冲与组件版图，避免同屏出现两套口径。
   */
  const [codeMetric, setCodeMetric] = useState<CodeMetric>('commits');
  const codeMetricInfo = codeMetricOf(codeMetric);

  /**
   * 今日脉冲的取数窗口（挂载时算一次，避免每次渲染都把「今天」推进一格）：
   * 近 30 天（含今天），日界按 Asia/Shanghai，半开区间 [今天-29 零点, 明天零点)。
   */
  const pulseWindow = useMemo(() => {
    const today = shanghaiDate(Date.now());
    return {
      today,
      from: toInstant(shanghaiStartOfDay(shiftDate(today, -(PULSE_DAYS - 1)))),
      to: toInstant(shanghaiStartOfDay(shiftDate(today, 1))),
    };
  }, []);

  const daily = useDailyContributions({
    from: pulseWindow.from,
    to: pulseWindow.to,
    tzOffsetMinutes: SHANGHAI_OFFSET_MINUTES,
  });

  /** 采集时刻：数字「截至哪一刻」的唯一真相（事件文件信封 updatedAt） */
  const asOfMs = daily.data ? Date.parse(daily.data.updatedAt) : undefined;

  /**
   * 昨日同期：昨日零点 → 昨日的**同一时刻**（用采集时刻的钟点截断）。
   * 只在采集发生在今天之后才可比——采集早于今天零点时窗口为负，直接不发请求。
   */
  const yesterdaySameTime = useDailyContributions(
    (() => {
      const todayStart = shanghaiStartOfDay(pulseWindow.today);
      const yesterdayStart = shanghaiStartOfDay(shiftDate(pulseWindow.today, -1));
      const elapsed = asOfMs === undefined ? -1 : asOfMs - todayStart;
      return {
        from: toInstant(yesterdayStart),
        to: toInstant(yesterdayStart + Math.max(0, elapsed)),
        tzOffsetMinutes: SHANGHAI_OFFSET_MINUTES,
      };
    })(),
    asOfMs !== undefined && asOfMs >= shanghaiStartOfDay(pulseWindow.today),
  );

  /** 近 30 天连续序列（前端补 0；今日 / 昨日值由 `TodayPulse` 按新鲜度自己取） */
  const pulse = useMemo(() => {
    if (daily.isError) return undefined;
    const byDate = new Map(
      (daily.data?.days ?? []).map((bucket) => [
        bucket.date,
        { commits: bucket.commits, lines: bucket.linesChanged },
      ]),
    );
    const series: PulsePoint[] = [];
    for (let index = PULSE_DAYS - 1; index >= 0; index -= 1) {
      const date = shiftDate(pulseWindow.today, -index);
      const bucket = byDate.get(date);
      series.push({ date, commits: bucket?.commits ?? 0, lines: bucket?.lines ?? 0 });
    }
    const sameTimeTotals = yesterdaySameTime.data?.totals;
    return {
      series,
      yesterdaySameTime:
        sameTimeTotals === undefined
          ? undefined
          : codeMetric === 'commits'
            ? sameTimeTotals.commits
            : sameTimeTotals.linesChanged,
      asOfMs,
      todayDate: pulseWindow.today,
      metric: codeMetric,
      isLoading: daily.isLoading,
      isError: daily.isError,
    };
  }, [
    daily.data,
    daily.isLoading,
    daily.isError,
    yesterdaySameTime.data,
    asOfMs,
    pulseWindow.today,
    codeMetric,
  ]);

  const [membersDrawer, setMembersDrawer] = useState<{ orgId: string; name: string } | null>(null);

  const allOrganizations = organizations.data ?? [];
  const contributingOrganizations = allOrganizations.filter(
    (org) => org.type === 'tsc' || org.type === 'participant',
  );
  const otherOrganizations = allOrganizations.filter(
    (org) => org.type === 'operation' || org.type === 'individual',
  );
  const operationCount = otherOrganizations.filter((org) => org.type === 'operation').length;

  /** orgId → 归属该组织的自然人（服务端已按展示名升序，分组保持原序） */
  const membersByOrg = useMemo(() => {
    if (!persons.data) return undefined;
    const map = new Map<string, PersonListItem[]>();
    for (const person of persons.data) {
      if (!person.orgId) continue;
      const bucket = map.get(person.orgId) ?? [];
      bucket.push(person);
      map.set(person.orgId, bucket);
    }
    return map;
  }, [persons.data]);

  /**
   * 社区名册分簇：按 `Person.orgId` 分组、按人数降序，未归属单列末尾。
   * 组织展示名取自组织档案；档案里没有的 orgId（数据漂移）退化为显示 orgId，不静默丢簇。
   */
  const rosterGroups = useMemo<RosterGroup[]>(() => {
    if (!persons.data) return [];
    const nameById = new Map(allOrganizations.map((org) => [org.orgId, org.name]));
    const byOrg = new Map<string, PersonListItem[]>();
    const unassigned: PersonListItem[] = [];
    for (const person of persons.data) {
      if (!person.orgId) {
        unassigned.push(person);
        continue;
      }
      const bucket = byOrg.get(person.orgId) ?? [];
      bucket.push(person);
      byOrg.set(person.orgId, bucket);
    }
    const groups: RosterGroup[] = [...byOrg.entries()]
      .map(([orgId, members]) => ({ orgId, name: nameById.get(orgId) ?? orgId, persons: members }))
      .sort((a, b) => b.persons.length - a.persons.length || a.name.localeCompare(b.name, 'zh-Hans-CN'));
    if (unassigned.length > 0) groups.push({ orgId: null, name: '未归属', persons: unassigned });
    return groups;
  }, [persons.data, allOrganizations]);

  const drawerMembers = membersDrawer ? (membersByOrg?.get(membersDrawer.orgId) ?? []) : [];

  const openMembers = (orgId: string, name: string) => setMembersDrawer({ orgId, name });

  return (
    <div className="space-y-10">
      {/* ── Hero：OpenAN 品牌标识 + 标题（不再展示版本号） ─────────────── */}
      <header className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
        <div className="min-w-0">
          <p className="text-[0.7rem] font-semibold uppercase tracking-[0.22em] text-brand-400/90">
            Operation Insights
          </p>
          <div className="mt-4 flex items-center gap-4">
            <BrandMark size={68} />
            {/* 与官网 Navbar 字标同款：Geist 字体，「AN」用官网信号色 */}
            <span className="font-display text-5xl font-medium leading-none tracking-tight text-slate-50 sm:text-6xl">
              Open<span className="text-openan">AN</span>
            </span>
          </div>
          <p className="mt-3 text-xs font-medium tracking-[0.08em] text-slate-500">
            版本 <span className="numeric text-slate-400">{APP_VERSION}</span>
          </p>
        </div>
        <div className="flex shrink-0 flex-col items-start gap-2 lg:items-end">
          <Badge tone="brand">数据契约 v1</Badge>
          <div className="flex flex-col items-start gap-1.5 lg:items-end">
            <FreshnessItem
              label="GitHub"
              dotClass="bg-brand-500"
              updatedAt={summary.data?.githubUpdatedAt}
              isLoading={summary.isLoading}
              sourceFile="github-events.json"
            />
            <FreshnessItem
              label="Confluence"
              dotClass="bg-accent-500"
              updatedAt={summary.data?.confluenceUpdatedAt}
              isLoading={summary.isLoading}
              sourceFile="confluence-accounts.json"
            />
          </div>
          {SHOW_DATA_UPDATED_AT && summary.data ? (
            <span className="text-xs text-slate-500">
              数据更新于 {formatDateTime(summary.data.updatedAt)}
            </span>
          ) : null}
          {summary.isFetching ? <span className="text-xs text-slate-500">同步中…</span> : null}
        </div>
      </header>

      {/* ── 运营概览：台账带 + 今日脉冲 + 组件版图 + 社区名册 ─────────────── */}
      <CommunityOverview
        figures={[
          {
            label: '伙伴单位',
            unit: '家',
            hint: '伙伴单位：TSC 成员单位与参与单位',
            value: summary.data?.partnerCount.value,
            isLoading: summary.isLoading,
            isError: summary.isError,
          },
          {
            label: '社区贡献人数',
            unit: '人',
            hint: '社区贡献人数：自然人档案总数（跨来源去重，含未归属组织者）',
            value: persons.data?.length,
            isLoading: persons.isLoading,
            isError: persons.isError,
          },
          {
            label: '组件数',
            unit: '个',
            hint: '组件数：采集范围内的仓库（组件）总数',
            value: releases.data?.totalInScope,
            isLoading: releases.isLoading,
            isError: releases.isError,
          },
          {
            label: codeMetricInfo.label,
            unit: codeMetricInfo.unit,
            hint: `${codeMetricInfo.label}：${codeMetricInfo.hint}（累计，含机器账号）`,
            value:
              codeMetric === 'commits'
                ? commitTotals.data?.totals.commits
                : commitTotals.data?.totals.linesChanged,
            isLoading: commitTotals.isLoading,
            isError: commitTotals.isError,
            // 标签即口径：下拉直接顶替纯文本标签，切换后数字、单位、提示一起换
            control: <CodeMetricSelect value={codeMetric} onChange={setCodeMetric} />,
          },
        ]}
        minorStats={[
          {
            key: 'summits',
            label: '社区峰会',
            unit: '场',
            value: summary.data?.summitCount.value,
            isLoading: summary.isLoading,
          },
          {
            key: 'useCases',
            label: '应用案例',
            unit: '个',
            value: summary.data?.useCaseCount.value,
            isLoading: summary.isLoading,
          },
          {
            key: 'independents',
            label: '独立开发者',
            unit: '人',
            value: summary.data?.externalDeveloperCount.value,
            isLoading: summary.isLoading,
          },
        ]}
        pulse={pulse}
        groups={rosterGroups}
        onOpenOrg={openMembers}
        repos={repoContributions.data ?? []}
        reposLoading={repoContributions.isLoading}
        reposError={repoContributions.isError}
        codeMetric={codeMetric}
      />

      {/* ── 下一次峰会：无框横条 ─────────────────────── */}
      <NextSummitBanner summit={summary.data?.nextSummit ?? null} isLoading={summary.isLoading} />

      {/* ── 贡献组织卡片墙（TSC 成员单位 + 参与单位）────── */}
      <section aria-label="贡献组织" className="space-y-5">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-[0.7rem] font-semibold uppercase tracking-[0.22em] text-slate-500">
              Contributing Organizations
            </p>
            <h2 className="mt-2 flex items-center gap-2.5 text-xl font-semibold tracking-tight text-slate-50 sm:text-2xl">
              <IconBolt width={20} height={20} className="text-accent-600" />
              贡献组织
            </h2>
            <p className="mt-1.5 max-w-2xl text-xs leading-relaxed text-slate-400">
              展示 TSC 成员单位与参与单位，按运营指定的展示顺序排列。卡片先给出该组织投入的自然人数（点击数字看名单），
              再按平台分成两个区块：GitHub（代码变更量 / 提交数 / 贡献人数）与 Confluence（编辑次数 / 贡献人数），各带 top3 贡献者。
            </p>
          </div>
          {organizations.data ? (
            <span className="text-xs text-slate-500">
              共{' '}
              <span className="numeric font-semibold text-slate-300">
                {contributingOrganizations.length}
              </span>{' '}
              家贡献组织
            </span>
          ) : null}
        </div>

        <AsyncState
          isLoading={organizations.isLoading}
          isError={organizations.isError}
          error={organizations.error}
          isEmpty={contributingOrganizations.length === 0}
          onRetry={() => void organizations.refetch()}
          emptyTitle="暂无贡献组织"
          emptyHint="仅当 organizations.json 中没有 TSC 成员单位或参与单位时才会出现此空态。"
          skeleton={
            <div className="glass-card p-5">
              <SkeletonList rows={4} />
            </div>
          }
        >
          <OrganizationWall
            organizations={contributingOrganizations}
            membersByOrg={membersByOrg}
            onOpenMembers={(org) => openMembers(org.orgId, org.name)}
          />
        </AsyncState>
      </section>

      {/* ── 其他：运营单位 + 独立开发者（与贡献组织平行）── */}
      {otherOrganizations.length > 0 ? (
        <section aria-label="其他" className="space-y-5">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <p className="text-[0.7rem] font-semibold uppercase tracking-[0.22em] text-slate-500">
                Other Participants
              </p>
              <h2 className="mt-2 flex items-center gap-2.5 text-xl font-semibold tracking-tight text-slate-50 sm:text-2xl">
                <IconLayers width={20} height={20} className="text-slate-500" />
                其他
              </h2>
              <p className="mt-1.5 max-w-2xl text-xs leading-relaxed text-slate-400">
                运营单位与独立开发者单独列出，不计入伙伴单位数；卡片指标与贡献组织同口径。
              </p>
            </div>
            <span className="text-xs text-slate-500">
              {operationCount > 0 ? (
                <>
                  <span className="numeric font-semibold text-slate-300">{operationCount}</span> 家运营单位
                  {' · '}
                </>
              ) : null}
              <span className="numeric font-semibold text-slate-300">
                {summary.data?.externalDeveloperCount.value ?? 0}
              </span>{' '}
              位独立开发者
            </span>
          </div>

          <OrganizationWall
            organizations={otherOrganizations}
            individualCount={summary.data?.externalDeveloperCount.value}
            membersByOrg={membersByOrg}
            onOpenMembers={(org) => openMembers(org.orgId, org.name)}
          />
        </section>
      ) : null}

      {/* ── 指标口径：默认折叠 ───────────────────────── */}
      <section aria-label="指标口径">
        <details className="group border-t border-ink-950/[0.07] pt-5">
          <summary className="flex cursor-pointer list-none items-center gap-2.5 text-sm font-medium text-slate-400 transition-colors hover:text-slate-200 [&::-webkit-details-marker]:hidden">
            <IconChevronRight
              width={14}
              height={14}
              className="shrink-0 text-slate-600 group-open:hidden"
            />
            <IconChevronDown
              width={14}
              height={14}
              className="hidden shrink-0 text-slate-600 group-open:block"
            />
            指标口径
            <span className="hidden text-xs font-normal text-slate-600 sm:inline">
              数据只读展示；口径变更须同步修改后端契约与前端类型
            </span>
          </summary>
          <dl className="details-body mt-5 grid gap-4 text-xs sm:grid-cols-2 lg:grid-cols-4">
            {METRIC_DEFINITIONS.map((item) => (
              <div key={item.term} className="rounded-xl border border-ink-950/[0.07] bg-ink-950/[0.02] p-3.5">
                <dt className="font-semibold text-slate-200">{item.term}</dt>
                <dd className="mt-1.5 leading-relaxed text-slate-500">{item.def}</dd>
              </div>
            ))}
          </dl>
        </details>
      </section>

      {/* ── 组织投入人员名单（点击卡片「投入人数」或概览人力构成条打开）── */}
      <OrgMembersDrawer
        open={membersDrawer !== null}
        orgName={membersDrawer?.name ?? ''}
        members={drawerMembers}
        onClose={() => setMembersDrawer(null)}
      />
    </div>
  );
}
