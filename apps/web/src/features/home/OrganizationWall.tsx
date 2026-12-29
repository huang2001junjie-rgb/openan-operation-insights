import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Avatar } from '@/components/ui/Avatar';
import { Badge, OrganizationTypeBadge } from '@/components/ui/Badge';
import { IconArrowRight, IconExternal, IconUsers } from '@/components/icons';
import { cn } from '@/lib/cn';
import { formatDateTime, formatNumber, initialsOf } from '@/lib/format';
import type { OrganizationCard, OrganizationTopContributor, PersonListItem } from '@/types/contract';

/**
 * 组织卡片墙：
 * - 顺序由后端按 displayOrder 排好，前端直接渲染、不做二次排序；
 * - 卡片自上而下四段：**身份**（logo + 名称 + 类型）→ **投入人数**（组织认领的自然人，可点开名单抽屉）
 *   → **两个平台区块**（GitHub / Confluence，各带指标与该维度 top3）→ **页脚**（组织主页 / 贡献明细）；
 * - 「投入人数」与「贡献人数」是两个口径：前者数**自然人**（`Person.orgId`），后者数**平台账号**（生效归属桶内去重）；
 * - 所有数字恒为**全量口径**（累计），区块右上角标「累计」，不受活跃度页区间筛选影响（ADR-0018 决策 7）；
 * - 「贡献明细」跳活跃度页并选中该组织（`/activity?org=<orgId>`）；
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
      <ul className="mt-1.5 space-y-1">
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

/** 区块内的单个数字：标签在上、数值 + 单位在下；value 缺失（undefined / null）显示「—」 */
function MetricStat({
  label,
  value,
  unit,
  hint,
}: {
  label: string;
  value?: number | null;
  unit: string;
  hint?: string;
}) {
  return (
    <div className="min-w-0">
      <p className="truncate text-[0.7rem] text-slate-400" title={hint ?? label}>
        {label}
      </p>
      {typeof value === 'number' ? (
        <p className="numeric mt-1 text-lg font-semibold leading-none tracking-tight text-slate-100">
          {formatNumber(value)}
          <span className="ml-1 text-[0.7rem] font-normal tracking-normal text-slate-500">{unit}</span>
        </p>
      ) : (
        <p className="mt-1 text-lg font-semibold leading-none text-slate-500" title={hint}>
          —
        </p>
      )}
    </div>
  );
}

/** 平台区块：标题（色点 + 平台名 + 「累计」角标）+ 指标格 + 该维度 top3；区块间只用 hairline 分隔，不再套框 */
function PlatformSection({
  title,
  dotClass,
  metrics,
  topTitle,
  topItems,
}: {
  title: string;
  dotClass: string;
  metrics: Array<{ label: string; value?: number | null; unit: string; hint?: string }>;
  topTitle: string;
  topItems: OrganizationTopContributor[];
}) {
  return (
    <section className="border-t border-ink-950/[0.06] pt-4">
      <header className="flex items-center justify-between gap-2">
        <h4 className="flex items-center gap-1.5 text-xs font-semibold tracking-tight text-slate-200">
          <span className={cn('h-1.5 w-1.5 shrink-0 rounded-full', dotClass)} aria-hidden />
          {title}
        </h4>
        <span className="text-[0.6rem] font-medium uppercase tracking-[0.14em] text-slate-500">累计</span>
      </header>
      <div className={cn('mt-2.5 grid gap-2', metrics.length >= 3 ? 'grid-cols-3' : 'grid-cols-2')}>
        {metrics.map((metric) => (
          <MetricStat key={metric.label} {...metric} />
        ))}
      </div>
      <div className="mt-3">
        <TopList title={topTitle} items={topItems} />
      </div>
    </section>
  );
}

/** 两个平台区块；首页恒为**全量口径**（区块角标写「累计」），与活跃度页区间视图明确区分 */
function ContributionPanel({ org }: { org: OrganizationCard }) {
  const snapshotHint = org.codeLinesSnapshotAt
    ? `代码行数：${formatDateTime(org.codeLinesSnapshotAt)} 快照上按 git blame 归属该组织的当前行数（存量，非 PR 变更量）`
    : '代码行数：固定快照上按 git blame 归属该组织的当前行数（存量，非 PR 变更量）';

  return (
    <div className="mt-4 space-y-4">
      <PlatformSection
        title="GitHub"
        dotClass="bg-brand-500"
        metrics={[
          { label: '代码行数', value: org.codeLines ?? null, unit: '行', hint: snapshotHint },
          { label: '提交数', value: org.commits ?? 0, unit: '次' },
          { label: '贡献人数', value: org.githubContributorCount ?? 0, unit: '人' },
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

/**
 * 卡片主数字「投入人数」：组织认领的自然人数。
 * `members` 为 undefined 表示人员名单尚未到位（加载中 / 该来源出错），显示「—」而不是 0。
 */
function HeadcountBlock({
  label,
  hint,
  count,
  onOpen,
}: {
  label: string;
  hint: string;
  count?: number;
  onOpen?: () => void;
}) {
  const clickable = typeof count === 'number' && count > 0 && Boolean(onOpen);

  const number = (
    <span className="numeric font-display text-3xl font-semibold leading-none tracking-tight text-slate-50">
      {typeof count === 'number' ? formatNumber(count) : '—'}
      <span className="ml-1 text-xs font-normal tracking-normal text-slate-500">人</span>
    </span>
  );

  return (
    <div className="mt-4 border-t border-ink-950/[0.06] pt-4">
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-xs font-medium text-slate-400">{label}</span>
        <span className="truncate text-[0.7rem] text-slate-500">{hint}</span>
      </div>
      {clickable ? (
        <button
          type="button"
          onClick={onOpen}
          aria-label={`查看全部 ${count} 位投入人员`}
          className="group mt-2 inline-flex items-baseline gap-2 rounded-lg text-left transition"
        >
          {number}
          <span className="text-xs text-slate-500 underline decoration-dotted underline-offset-4 transition group-hover:text-brand-600">
            查看名单
          </span>
        </button>
      ) : (
        <p className="mt-2">{number}</p>
      )}
    </div>
  );
}

/** 两项贡献量均为 0 = 暂无贡献（ADR-0016 判据，承接 ADR-0001 呈现意图） */
function hasNoContribution(org: OrganizationCard): boolean {
  return (org.commits ?? 0) === 0 && (org.confluenceEdits ?? 0) === 0;
}

/** 页脚：组织主页（外链）+ 贡献明细（跳活跃度页并选中该组织）；`mt-auto` 把页脚压到卡片底部 */
function TileFooter({ org }: { org: OrganizationCard }) {
  return (
    <div className="mt-auto pt-4">
      <div className="flex items-center justify-between gap-3 border-t border-ink-950/[0.06] pt-4">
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

        <Link
          to={`/activity?org=${encodeURIComponent(org.orgId)}`}
          className="inline-flex items-center gap-1 text-sm font-medium text-brand-600 transition hover:text-brand-700"
        >
          贡献明细
          <IconArrowRight width={13} height={13} />
        </Link>
      </div>
    </div>
  );
}

function OrganizationTile({
  org,
  members,
  onOpenMembers,
}: {
  org: OrganizationCard;
  members?: PersonListItem[];
  onOpenMembers?: () => void;
}) {
  return (
    <article className="glass-card flex flex-col p-5 transition-colors duration-200 hover:border-ink-950/[0.14]">
      <header className="flex items-start gap-3.5">
        <Avatar src={org.logoUrl} name={org.name} size="md" />
        <div className="min-w-0 flex-1">
          <h3 className="truncate text-base font-semibold text-slate-50" title={org.name}>
            {org.name}
          </h3>
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
            <OrganizationTypeBadge type={org.type} />
            {hasNoContribution(org) ? <Badge tone="neutral">暂无贡献</Badge> : null}
          </div>
        </div>
      </header>

      {org.description ? (
        <p className="mt-3 line-clamp-2 text-sm leading-relaxed text-slate-400">{org.description}</p>
      ) : null}

      {org.tags.length > 0 ? (
        <div className="mt-3 flex flex-wrap gap-1.5">
          {org.tags.slice(0, 4).map((tag) => (
            <span key={tag} className="chip text-xs">
              {tag}
            </span>
          ))}
        </div>
      ) : null}

      <HeadcountBlock
        label="投入人数"
        hint="组织认领的自然人"
        count={members?.length}
        onOpen={onOpenMembers}
      />

      <ContributionPanel org={org} />

      <TileFooter org={org} />
    </article>
  );
}

/**
 * 独立开发者卡片（伪组织 unattributed，type='individual'）。
 * 伪组织不可被指派为 `Person.orgId`，故这里没有「投入人数」抽屉，只有 home/summary 的
 * 独立开发者人数（生效归属 = `unattributed` 且非机器人，读时派生）。
 */
function IndividualTile({ org, memberCount }: { org: OrganizationCard; memberCount?: number }) {
  return (
    <article className="glass-card flex flex-col border border-dashed border-ink-950/15 p-5 transition-colors duration-200 hover:border-ink-950/[0.22]">
      <header className="flex items-start gap-3.5">
        <span className="flex h-11 aspect-[3/1] shrink-0 items-center justify-center rounded-xl border border-ink-950/10 bg-ink-950/[0.03] text-slate-400">
          <IconUsers width={20} height={20} />
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="truncate text-base font-semibold text-slate-50" title={org.name}>
            {org.name}
          </h3>
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
            <Badge tone="neutral">未归属组织</Badge>
            {hasNoContribution(org) ? <Badge tone="neutral">暂无贡献</Badge> : null}
          </div>
        </div>
      </header>

      <p className="mt-3 line-clamp-2 text-sm leading-relaxed text-slate-400">
        {org.description ?? '未归属到任何组织的独立贡献者聚合。'}
      </p>

      <HeadcountBlock label="独立开发者人数" hint="生效归属为未归属的 GitHub 账号" count={memberCount} />

      <ContributionPanel org={org} />

      <TileFooter org={org} />
    </article>
  );
}

export function OrganizationWall({
  organizations,
  individualCount,
  membersByOrg,
  onOpenMembers,
}: {
  organizations: OrganizationCard[];
  /** 独立开发者人数（home/summary 的 externalDeveloperCount） */
  individualCount?: number;
  /** orgId → 归属该组织的自然人（已按展示名升序）；缺省表示名单未到位 */
  membersByOrg?: Map<string, PersonListItem[]>;
  /** 点击卡片「投入人数」时打开名单抽屉 */
  onOpenMembers?: (org: OrganizationCard) => void;
}) {
  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
      {organizations.map((org) =>
        org.type === 'individual' ? (
          <IndividualTile key={org.orgId} org={org} memberCount={individualCount} />
        ) : (
          <OrganizationTile
            key={org.orgId}
            org={org}
            members={membersByOrg?.get(org.orgId)}
            onOpenMembers={onOpenMembers ? () => onOpenMembers(org) : undefined}
          />
        ),
      )}
    </div>
  );
}
