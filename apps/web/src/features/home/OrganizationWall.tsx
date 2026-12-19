import { useEffect, useState, type ReactNode } from 'react';
import { Avatar } from '@/components/ui/Avatar';
import { Badge, OrganizationTypeBadge } from '@/components/ui/Badge';
import { IconArrowRight, IconExternal, IconUsers } from '@/components/icons';
import { cn } from '@/lib/cn';
import { formatNumber, initialsOf } from '@/lib/format';
import type { OrganizationCard, OrganizationTopContributor } from '@/types/contract';

/**
 * 组织卡片墙（ADR-0016）：
 * - 顺序由后端按 displayOrder 排好，前端直接渲染、不做二次排序；
 * - 卡片按平台拆成**两个区块**（v1.45）：
 *   - GitHub 区块：代码量（linesChanged）/ 提交数（commits）/ 贡献总人数（githubContributorCount）；
 *   - Confluence 区块：编辑次数（confluenceEdits）/ 贡献人数（confluenceContributorCount）；
 *   两个「人数」都由服务端按生效归属去重派生，前端只展示；
 * - 每个区块各带该维度 top3 贡献者（20px 头像 + 姓名 + 数字，不可点击）；
 * - 两项贡献量均为 0 的组织显示「暂无贡献」灰色徽章；
 * - 所有数字恒为**全量口径**（累计），区块右上角标「累计」，不受活跃度页区间筛选影响（ADR-0018 决策 7）；
 * - 首页改版「零动效」：无进场动画、无 hover 位移，仅保留颜色/边框的即时反馈。
 */

/** 20px 个人圆形头像：avatarUrl 缺失或加载失败时降级为首字母色块（Confluence 账号无头像字段，恒走降级） */
function TopAvatar({ src, name }: { src?: string; name: string }) {
  const [broken, setBroken] = useState(false);
  const url = src?.trim();

  useEffect(() => {
    setBroken(false);
  }, [url]);

  const showImage = Boolean(url) && !broken;

  return (
    <span
      className={cn(
        'flex h-5 w-5 shrink-0 items-center justify-center overflow-hidden rounded-full border text-[0.5rem] font-semibold leading-none',
        showImage
          ? 'border-ink-950/12 bg-ink-950/[0.05]'
          : 'border-brand-400/25 bg-gradient-to-br from-brand-400/30 to-accent-400/20 text-brand-800',
      )}
      title={name}
    >
      {showImage ? (
        <img
          src={url}
          alt={`${name} 的头像`}
          loading="lazy"
          decoding="async"
          className="h-full w-full object-cover"
          onError={() => setBroken(true)}
        />
      ) : (
        initialsOf(name)
      )}
    </span>
  );
}

/** 单维度 top3 列表：标签 + 至多 3 行（头像 + 姓名 + 数字）；该维度无人时显示「—」占位 */
function TopList({ title, items }: { title: string; items: OrganizationTopContributor[] }) {
  return (
    <div className="min-w-0">
      <div className="text-[0.7rem] font-medium text-slate-400">{title}</div>
      <ul className="mt-1.5 space-y-1.5">
        {items.length === 0 ? (
          <li className="flex h-5 items-center text-sm text-slate-500">—</li>
        ) : (
          items.map((person, index) => (
            <li key={`${person.name}-${index}`} className="flex items-center gap-1.5">
              <TopAvatar src={person.avatarUrl} name={person.name} />
              <span className="min-w-0 flex-1 truncate text-sm text-slate-300" title={person.name}>
                {person.name}
              </span>
              <span className="numeric shrink-0 text-sm font-semibold text-slate-200">
                {formatNumber(person.value)}
              </span>
            </li>
          ))
        )}
      </ul>
    </div>
  );
}

/** 区块内的单个数字：标签在上、数值 + 单位在下；value 缺失显示「—」 */
function MetricStat({ label, value, unit }: { label: string; value?: number; unit: string }) {
  return (
    <div className="min-w-0">
      <p className="truncate text-[0.7rem] text-slate-400" title={label}>
        {label}
      </p>
      {typeof value === 'number' ? (
        <p className="numeric mt-1 text-lg font-semibold leading-none tracking-tight text-slate-100">
          {formatNumber(value)}
          <span className="ml-1 text-[0.7rem] font-normal tracking-normal text-slate-500">{unit}</span>
        </p>
      ) : (
        <p className="mt-1 text-lg font-semibold leading-none text-slate-500">—</p>
      )}
    </div>
  );
}

/** 指标行：标签 text-xs（放大一档），数字强调；value 缺失显示「—」（独立开发者卡的人数行沿用） */
function MetricRow({ label, value, unit }: { label: string; value?: number; unit: string }) {
  return (
    <div className="flex items-center justify-between text-sm">
      <span className="text-slate-400">{label}</span>
      {typeof value === 'number' ? (
        <span className="numeric font-semibold text-slate-200">
          {formatNumber(value)}
          <span className="ml-1 text-xs font-normal text-slate-400">{unit}</span>
        </span>
      ) : (
        <span className="text-slate-500">—</span>
      )}
    </div>
  );
}

/** 平台区块：标题（色点 + 平台名 + 「累计」角标）+ 指标格 + 该维度 top3 */
function PlatformSection({
  title,
  dotClass,
  metrics,
  topTitle,
  topItems,
}: {
  title: string;
  dotClass: string;
  metrics: Array<{ label: string; value?: number; unit: string }>;
  topTitle: string;
  topItems: OrganizationTopContributor[];
}) {
  return (
    <section className="rounded-xl border border-ink-950/[0.07] bg-ink-950/[0.025] p-3.5">
      <header className="flex items-center justify-between gap-2">
        <h4 className="flex items-center gap-1.5 text-xs font-semibold tracking-tight text-slate-200">
          <span className={cn('h-1.5 w-1.5 shrink-0 rounded-full', dotClass)} aria-hidden />
          {title}
        </h4>
        <span className="text-[0.6rem] font-medium uppercase tracking-[0.14em] text-slate-500">
          累计
        </span>
      </header>
      <div
        className={cn(
          'mt-3 grid gap-2',
          metrics.length >= 3 ? 'grid-cols-3' : 'grid-cols-2',
        )}
      >
        {metrics.map((metric) => (
          <MetricStat key={metric.label} {...metric} />
        ))}
      </div>
      <div className="mt-3 border-t border-ink-950/[0.06] pt-3">
        <TopList title={topTitle} items={topItems} />
      </div>
    </section>
  );
}

/** 两个平台区块；header 用于独立开发者卡追加「人数」行 */
function ContributionPanel({ org, header }: { org: OrganizationCard; header?: ReactNode }) {
  return (
    <div className="space-y-3">
      {header}
      {/* 首页恒为**全量口径**：区块角标写「累计」，与活跃度页区间视图明确区分（ADR-0018 决策 7） */}
      <PlatformSection
        title="GitHub"
        dotClass="bg-brand-500"
        metrics={[
          { label: '代码量', value: org.linesChanged ?? 0, unit: '行' },
          { label: '提交数', value: org.commits ?? 0, unit: '次' },
          { label: '贡献总人数', value: org.githubContributorCount ?? 0, unit: '人' },
        ]}
        topTitle="代码 top3"
        topItems={org.topContributors?.github ?? []}
      />
      <PlatformSection
        title="Confluence"
        dotClass="bg-accent-500"
        metrics={[
          { label: '编辑次数', value: org.confluenceEdits ?? 0, unit: '次' },
          { label: '贡献人数', value: org.confluenceContributorCount ?? 0, unit: '人' },
        ]}
        topTitle="文档 top3"
        topItems={org.topContributors?.confluence ?? []}
      />
    </div>
  );
}

/** 两项贡献量均为 0 = 暂无贡献（ADR-0016 判据，承接 ADR-0001 呈现意图） */
function hasNoContribution(org: OrganizationCard): boolean {
  return (org.commits ?? 0) === 0 && (org.confluenceEdits ?? 0) === 0;
}

function OrganizationTile({ org }: { org: OrganizationCard }) {
  return (
    <article className="glass-card group flex flex-col p-5 transition-colors duration-200 hover:border-ink-950/[0.14] hover:bg-ink-950/[0.045]">
      {/* Logo 通栏横幅（3:1），占满卡片内容宽度，避免挤压下方信息 */}
      <Avatar src={org.logoUrl} name={org.name} size="banner" className="w-full" />

      <div className="mt-4 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="truncate text-[1.2rem] font-semibold text-slate-50" title={org.name}>
            {org.name}
          </h3>
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
            <OrganizationTypeBadge type={org.type} />
          </div>
        </div>
        {hasNoContribution(org) ? <Badge tone="neutral">暂无贡献</Badge> : null}
      </div>

      {org.description ? (
        <p className="mt-4 line-clamp-2 text-base leading-relaxed text-slate-400">{org.description}</p>
      ) : null}

      {org.tags.length > 0 ? (
        <div className="mt-4 flex flex-wrap gap-1.5">
          {org.tags.slice(0, 4).map((tag) => (
            <span key={tag} className="chip text-xs">
              {tag}
            </span>
          ))}
        </div>
      ) : null}

      {/* 内容顶对齐：贡献面板紧跟上方信息区，避免矮卡片把空白堆在徽章与指标之间 */}
      <div className="mt-5">
        <ContributionPanel org={org} />
      </div>

      <div className="mt-auto flex items-center justify-between pt-5">
        {org.homepageUrl ? (
          <a
            href={org.homepageUrl}
            target="_blank"
            rel="noreferrer noopener"
            className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-400 transition hover:text-brand-600"
          >
            组织主页
            <IconExternal width={13} height={13} />
          </a>
        ) : (
          <span className="text-sm text-slate-500">无公开主页</span>
        )}

        <span className="inline-flex items-center gap-1 text-sm font-medium text-brand-600/0 transition-colors group-hover:text-brand-600">
          贡献明细
          <IconArrowRight width={13} height={13} />
        </span>
      </div>
    </article>
  );
}

/**
 * 独立开发者卡片（伪组织 unattributed，type='individual'）。
 * 中性色 + 个人图标，与组织卡片视觉区分；人数来自 home/summary 的 externalDeveloperCount
 * （ADR-0017 起为**读时派生**：生效归属 = `unattributed` 且非机器人），
 * 两个平台区块与 top3 取 unattributed 桶（ADR-0016；top3 已由 API 侧排除机器账号，ADR-0017 决策 5）。
 */
function IndividualTile({
  org,
  memberCount,
}: {
  org: OrganizationCard;
  memberCount?: number;
}) {
  return (
    <article className="glass-card group flex flex-col border border-dashed border-ink-950/15 p-5 transition-colors duration-200 hover:border-ink-950/[0.22] hover:bg-ink-950/[0.045]">
      {/* 占位横幅：与组织 Logo 区同为 3:1 通栏，保持网格对齐 */}
      <span className="flex aspect-[3/1] w-full shrink-0 items-center justify-center rounded-xl border border-ink-950/10 bg-ink-950/[0.03] text-slate-300">
        <IconUsers width={30} height={30} />
      </span>

      <div className="mt-4 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="truncate text-[1.2rem] font-semibold text-slate-50" title={org.name}>
            {org.name}
          </h3>
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
            <Badge tone="neutral">未归属组织</Badge>
          </div>
        </div>
        {hasNoContribution(org) ? <Badge tone="neutral">暂无贡献</Badge> : null}
      </div>

      <p className="mt-4 line-clamp-2 text-base leading-relaxed text-slate-400">
        {org.description ?? '未归属到任何组织的独立贡献者聚合。'}
      </p>

      {/* 内容顶对齐：与组织卡一致，贡献面板紧跟上方信息区 */}
      <div className="mt-5">
        <ContributionPanel
          org={org}
          header={<MetricRow label="独立开发者人数" value={memberCount} unit="人" />}
        />
      </div>
    </article>
  );
}

export function OrganizationWall({
  organizations,
  individualCount,
}: {
  organizations: OrganizationCard[];
  /** 独立开发者人数（home/summary 的 externalDeveloperCount） */
  individualCount?: number;
}) {
  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
      {organizations.map((org) =>
        org.type === 'individual' ? (
          <IndividualTile key={org.orgId} org={org} memberCount={individualCount} />
        ) : (
          <OrganizationTile key={org.orgId} org={org} />
        ),
      )}
    </div>
  );
}