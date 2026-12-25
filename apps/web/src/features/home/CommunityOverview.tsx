import { type ReactNode } from 'react';
import { Skeleton } from '@/components/ui/Skeleton';
import { formatNumber } from '@/lib/format';
import { ComponentTreemap } from './ComponentTreemap';
import type { CodeMetric } from './CodeMetricSelect';
import { PersonUnitChart, type RosterGroup } from './PersonUnitChart';
import { TodayPulse, type TodayPulseProps } from './TodayPulse';
import type { RepoContribution } from '@/types/contract';

/**
 * 首页「运营概览」（v1.62 重做）：
 *
 * 设计取舍：不做指标卡阵列，也不做「一句话」——首页真正的内容是**人**和**组件**，
 * 把它们画出来比把它们数出来更有信息量：点阵里能看见谁在投入、树图里能看见代码落在哪。
 * 所以这一段只有两件事是主角，其余数字退成旁注：
 *
 * 1. **社区名册（单位点阵）**：一个点 = 一位自然人，按组织分簇，簇头带人数；
 * 2. **组件版图（矩形树图）**：面积 ∝ 提交数，颜色深浅 = 相对量级；
 * 3. **台账带**：社区贡献人数 / 组件数 / 代码量 / 伙伴单位四个数字 + 次要数字一行，
 *    只回答「总量是多少」，口径写在 `title` 与「指标口径」折叠区。
 *
 * 口径：全部为**累计（全量口径）**；各数字来自不同端点，任一失败只让该处降级为「—」。
 */

interface Figure {
  label: string;
  unit: string;
  hint: string;
  value?: number;
  isLoading: boolean;
  isError: boolean;
  /** 传入时用它顶替纯文本标签（「代码量」这一格是口径下拉，标签即口径） */
  control?: ReactNode;
}

export interface OverviewMinorStat {
  key: string;
  label: string;
  unit: string;
  value?: number;
  isLoading: boolean;
}

function LedgerItem({ figure }: { figure: Figure }) {
  return (
    <div className="min-w-0 sm:border-l sm:border-ink-950/[0.1] sm:pl-6 sm:first:border-l-0 sm:first:pl-0">
      {figure.control ?? (
        <p className="text-xs font-medium text-slate-500 sm:text-sm">{figure.label}</p>
      )}
      {/* 用 div 而非 p：加载态骨架是 <div>，放进 <p> 会触发 validateDOMNesting 警告 */}
      <div className="mt-2 flex flex-wrap items-baseline gap-x-2 gap-y-1" title={figure.hint}>
        {figure.isLoading ? (
          <Skeleton className="h-12 w-28 sm:h-16 sm:w-36 xl:h-20 xl:w-44" />
        ) : (
          // 数字是这一行唯一的主角：Geist + 等宽数字 + 品牌深色渐变（浅底上可读），单位退到次级灰。
          // 最大字号只在 xl（≥1280，容器 1216px）以上启用——5.5rem 的「3,801」约 228px，窄于此会挤出格子。
          <span className="numeric whitespace-nowrap font-display text-5xl font-semibold leading-none tracking-tight text-gradient-brand sm:text-6xl xl:text-[5.25rem] 2xl:text-[5.5rem]">
            {figure.isError || figure.value === undefined ? '—' : formatNumber(figure.value)}
          </span>
        )}
        <span className="text-sm text-slate-500">{figure.unit}</span>
      </div>
    </div>
  );
}

export function CommunityOverview({
  figures,
  minorStats,
  pulse,
  groups,
  onOpenOrg,
  repos,
  reposLoading,
  reposError,
  codeMetric,
}: {
  figures: Figure[];
  minorStats: OverviewMinorStat[];
  /** 今日脉冲；缺省则整条不渲染（数据源不可用时也不占位） */
  pulse?: TodayPulseProps;
  groups: RosterGroup[];
  onOpenOrg?: (orgId: string, name: string) => void;
  repos: RepoContribution[];
  reposLoading: boolean;
  reposError: boolean;
  /** 「代码量」口径（提交数 / 代码行数）：台账第 4 格、今日脉冲、组件版图共用同一个开关 */
  codeMetric: CodeMetric;
}) {
  return (
    <section aria-label="社区运营概览" className="space-y-6">
      {/* 台账带：四个总量数字放大成主角，次要数字另起一行 */}
      <div className="border-y border-ink-950/[0.07]">
        <div className="grid grid-cols-2 gap-x-6 gap-y-6 py-6 sm:grid-cols-4">
          {figures.map((figure) => (
            <LedgerItem key={figure.label} figure={figure} />
          ))}
        </div>

        {minorStats.length > 0 ? (
          <div className="flex flex-wrap items-baseline gap-x-6 gap-y-1.5 border-t border-ink-950/[0.06] py-3 text-xs text-slate-500">
            {minorStats.map((stat) => (
              <span key={stat.key} className="inline-flex items-baseline gap-1.5">
                <span>{stat.label}</span>
                <span className="numeric font-semibold text-slate-300">
                  {stat.isLoading ? '…' : stat.value === undefined ? '—' : formatNumber(stat.value)}
                </span>
                <span>{stat.unit}</span>
              </span>
            ))}
          </div>
        ) : null}
      </div>

      {/* 今日脉冲：今天有没有人在写代码（数字 + 截至哪一刻采集 + 近 30 天柱） */}
      {pulse ? <TodayPulse {...pulse} /> : null}

      {/* 主角：组件（树图，视觉密度高、占宽）与 人（点阵，窄栏自然换行成簇） */}
      <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
        <div className="lg:col-span-7">
          <ComponentTreemap
            repos={repos}
            isLoading={reposLoading}
            isError={reposError}
            metric={codeMetric}
          />
        </div>
        <div className="lg:col-span-5">
          <PersonUnitChart groups={groups} onOpenOrg={onOpenOrg} />
        </div>
      </div>
    </section>
  );
}
