import { useId } from 'react';
import { cn } from '@/lib/cn';
import { IconChevronDown, IconExternal, IconPin } from '@/components/icons';
import { daysUntil } from '@/lib/format';
import { formatShowDates, hasStarted, summitMonogram } from './summit-display';
import type { SummitDetail } from '@/types/contract';

/**
 * 时间轴上的一场展会。
 *
 * - 折叠态只有票面（缩写 + 名称 + 会期地点 + 状态），整块可点；
 * - 展开态接一段详情：简介、议程、以及「查看详情」外链按钮（`reportUrl`，没有就不显示）；
 * - 参会人数 / 成果 / 参会组织**不在卡片上**，统一交给外部详情页；
 * - **已参展用深墨票面、未参加用浅色**，两者都带同一条撕票带（两侧真挖缺口）——
 *   状态差异只靠底色表达，票的形制一致。
 */

export type SummitVariant = 'past' | 'next' | 'future';

export interface SummitNodeCardProps {
  summit: SummitDetail;
  variant: SummitVariant;
  expanded: boolean;
  onToggle: () => void;
}

export function SummitNodeCard({ summit, variant, expanded, onToggle }: SummitNodeCardProps) {
  const bodyId = useId();
  const dark = variant === 'past';
  const started = hasStarted(summit);
  const days = daysUntil(summit.startDate);
  const agenda = summit.agendaHighlights;

  const status =
    variant === 'past' ? '已参展' : started ? '进行中' : `距开展 ${days} 天`;

  // 底色分给票面 / 撕票带 / 详情三块，<article> 本身不铺底——撕票带的缺口要真透出页面
  const surface = dark ? 'bg-[#101a2c]' : 'bg-white';
  const perforationLine = dark ? 'border-white/20' : 'border-slate-400/45';

  return (
    <article
      className={cn(
        'overflow-hidden rounded-2xl border transition-colors duration-300',
        // 投影用 drop-shadow 而不是 box-shadow：box-shadow 只画在卡片外侧，缺口（卡片内侧）就比
        // 周围亮一圈、像被白色填了；drop-shadow 按实际轮廓（含缺口）投影，缺口里也会透进阴影。
        dark
          ? 'border-transparent text-white drop-shadow-[0_24px_34px_rgba(16,26,44,0.3)]'
          : 'border-ink-950/[0.07] hover:border-ink-950/[0.16]',
      )}
    >
      <button
        type="button"
        aria-expanded={expanded}
        aria-controls={bodyId}
        onClick={onToggle}
        className={cn(
          'group flex w-full items-start gap-4 p-5 text-left',
          surface,
          expanded ? 'rounded-t-2xl' : 'rounded-2xl',
        )}
      >
        <span
          className={cn(
            'font-display text-3xl font-bold leading-none tracking-tight sm:text-4xl',
            dark ? 'text-white' : 'text-slate-50',
          )}
        >
          {summitMonogram(summit)}
        </span>

        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <span className={cn('text-base font-semibold', dark ? 'text-white' : 'text-slate-50')}>
              {summit.name}
            </span>
            <span className={cn('text-xs', dark ? 'text-white/60' : 'text-slate-500')}>{status}</span>
          </span>
          <span
            className={cn(
              'mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs',
              dark ? 'text-white/60' : 'text-slate-400',
            )}
          >
            <span>{formatShowDates(summit.startDate, summit.endDate)}</span>
            <span className="inline-flex items-center gap-1.5">
              <IconPin width={13} height={13} className={dark ? 'text-white/40' : 'text-slate-500'} />
              {summit.location}
            </span>
          </span>
        </span>

        <IconChevronDown
          width={18}
          height={18}
          className={cn(
            'mt-1 shrink-0 transition-transform duration-300',
            expanded && 'rotate-180',
            dark ? 'text-white/55' : 'text-slate-500 group-hover:text-slate-300',
          )}
        />
      </button>

      {/* 展开态：grid 行高 0fr → 1fr 做高度过渡；折叠时 visibility:hidden，链接不可聚焦也不进无障碍树 */}
      <div
        id={bodyId}
        className={cn(
          'grid transition-[grid-template-rows] duration-300 ease-out',
          expanded ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]',
        )}
      >
        <div className={cn('overflow-hidden', expanded ? 'visible' : 'invisible')}>
          {/* 撕票带：自身铺底色，两侧用 mask 真挖半圆缺口；虚线止于缺口内侧。
              注意不能把它包在另一个有底色的容器里——否则挖穿的洞会透出那个容器的底色，等于没挖。 */}
          <div aria-hidden className={cn('ticket-perforation relative h-6', surface)}>
            <span
              className={cn('absolute inset-x-6 top-1/2 border-t border-dashed', perforationLine)}
            />
          </div>

          <div className={cn('rounded-b-2xl px-5 pb-5 pt-4', surface)}>

            {summit.description ? (
              <p
                className={cn(
                  'max-w-3xl text-sm leading-relaxed',
                  dark ? 'text-white/60' : 'text-slate-400',
                )}
              >
                {summit.description}
              </p>
            ) : null}

            <div className="mt-5">
              <h4 className={cn('text-xs font-medium', dark ? 'text-white/50' : 'text-slate-400')}>
                议程亮点
              </h4>
              {agenda.length === 0 ? (
                <p className={cn('mt-2 text-xs', dark ? 'text-amber-300' : 'text-amber-700')}>
                  {variant === 'past' ? '议程未登记' : '议程待公布'}
                </p>
              ) : (
                <ul className="mt-2 space-y-1.5">
                  {agenda.map((item) => (
                    <li
                      key={item}
                      className={cn(
                        'flex gap-2 text-xs leading-relaxed',
                        dark ? 'text-white/70' : 'text-slate-300',
                      )}
                    >
                      <span
                        aria-hidden
                        className={cn(
                          'mt-1.5 h-1 w-1 shrink-0 rounded-full',
                          dark ? 'bg-white/40' : 'bg-slate-400',
                        )}
                      />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <footer className="mt-6 flex flex-wrap items-center gap-x-4 gap-y-3">
              {summit.reportUrl ? (
                <a
                  href={summit.reportUrl}
                  target="_blank"
                  rel="noreferrer noopener"
                  className={cn(
                    'inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-sm font-medium transition-colors',
                    dark
                      ? 'bg-white text-[#101a2c] hover:bg-white/90'
                      : 'bg-gradient-to-b from-brand-500 to-brand-600 text-white hover:from-brand-400 hover:to-brand-500',
                  )}
                >
                  查看详情
                  <IconExternal width={14} height={14} />
                </a>
              ) : null}

              {/* 有详情页（reportUrl）时只给「查看详情」，不再并列官网——一个主行动就够 */}
              {summit.websiteUrl && !summit.reportUrl ? (
                <a
                  href={summit.websiteUrl}
                  target="_blank"
                  rel="noreferrer noopener"
                  className={cn(
                    'inline-flex items-center gap-1.5 text-xs transition-colors',
                    dark ? 'text-white/70 hover:text-white' : 'text-slate-300 hover:text-slate-50',
                  )}
                >
                  <IconExternal width={13} height={13} />
                  展会官网
                </a>
              ) : null}

              <span className={cn('text-xs lg:ml-auto', dark ? 'text-white/50' : 'text-slate-500')}>
                主办方：{summit.host}
              </span>
            </footer>
            </div>
        </div>
      </div>
    </article>
  );
}
