import { AsyncState } from '@/components/ui/AsyncState';
import { EmptyState } from '@/components/ui/States';
import { Card, CardTitle } from '@/components/ui/Card';
import { SkeletonTable } from '@/components/ui/Skeleton';
import { IconConfluence, IconExternal } from '@/components/icons';
import { formatDateTime, formatNumber } from '@/lib/format';
import type { ReactNode } from 'react';
import type { PersonConfluenceRequirementsData } from '@/types/contract';

/**
 * Confluence 需求级事实明细（ADR-0021）：恒全历史（无区间参数），release 解析不到显式标「—」。
 * 文件缺失时 `updatedAt === null`，给「待采集」空态而非报错——明细功能要等 collect:wiki 跑过才可用。
 */
export function PersonConfluenceRequirementsCard({
  title,
  data,
  isLoading,
  isError,
  error,
  onRetry,
  /** 账号下钻模式：需求表上方展示 wiki 基本信息（需求 / 议题分享 / 编辑量，恒全历史） */
  showSummary = false,
  /** 标题右侧的动作（如未认领账号的「去认领」入口） */
  titleAction,
}: {
  title: string;
  data: PersonConfluenceRequirementsData | undefined;
  isLoading: boolean;
  isError: boolean;
  error?: unknown;
  onRetry?: () => void;
  showSummary?: boolean;
  titleAction?: ReactNode;
}) {
  const pendingCollection = !isLoading && !isError && data !== undefined && data.updatedAt === null;

  return (
    <Card className="reveal" padded={false}>
      <div className="p-5 sm:p-6">
        <CardTitle
          title={title}
          description="需求行事实（Requirement Proposal 表格联系人 × @），恒全历史；链接直达 Confluence 原页"
          icon={<IconConfluence width={16} height={16} />}
          action={titleAction}
          size="lg"
        />
      </div>

      <div className="px-5 pb-5 sm:px-6 sm:pb-6">
        <AsyncState
          isLoading={isLoading}
          isError={isError}
          error={error}
          isEmpty={!pendingCollection && (!data || data.total === 0)}
          onRetry={onRetry}
          compact
          emptyTitle="名下账号暂无需求事实"
          emptyHint="该自然人/账号还没有出现在任何 Requirement Proposal 的 Contacts 列。"
          skeleton={<SkeletonTable rows={5} />}
        >
          {pendingCollection ? (
            <EmptyState
              title="Confluence 需求事实待采集"
              hint="数据文件 confluence-requirements.json 还不存在：运行 npm run collect:wiki 后此明细自动可用。"
            />
          ) : null}
          {data && data.total > 0 ? (
            <>
              {showSummary ? (
                <div className="mb-4 grid grid-cols-3 gap-3" aria-label="wiki 基本信息">
                  <div className="rounded-xl border border-ink-950/[0.07] bg-ink-950/[0.03] px-4 py-3">
                    <div className="numeric text-xl font-semibold text-slate-50">{formatNumber(data.summary.requirements)}</div>
                    <div className="mt-0.5 text-xs text-slate-400">需求</div>
                  </div>
                  <div className="rounded-xl border border-ink-950/[0.07] bg-ink-950/[0.03] px-4 py-3">
                    <div className="numeric text-xl font-semibold text-slate-50">{formatNumber(data.summary.topicShares)}</div>
                    <div className="mt-0.5 text-xs text-slate-400">议题分享</div>
                  </div>
                  <div className="rounded-xl border border-ink-950/[0.07] bg-ink-950/[0.03] px-4 py-3">
                    <div className="numeric text-xl font-semibold text-slate-50">{formatNumber(data.summary.edits)}</div>
                    <div className="mt-0.5 text-xs text-slate-400">编辑量</div>
                  </div>
                </div>
              ) : null}
              <div className="overflow-x-auto rounded-xl border border-ink-950/[0.07]">
                <table className="data-table min-w-[760px]">
                  <thead>
                    <tr>
                      <th scope="col">需求</th>
                      <th scope="col">Release</th>
                      <th scope="col">所在页</th>
                      <th scope="col" className="text-right">行号</th>
                      <th scope="col">账号</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.requirements.map((fact) => (
                      <tr key={`${fact.pageId}:${fact.rowIndex}:${fact.accountId}`}>
                        <td className="font-medium text-slate-100">{fact.requirementTitle}</td>
                        <td>
                          {fact.release ? (
                            <span className="rounded-full border border-ink-950/10 bg-ink-950/[0.04] px-2 py-0.5 text-[0.7rem] text-slate-300">
                              {fact.release}
                            </span>
                          ) : (
                            <span className="text-xs text-slate-500" title="祖先链中未找到 Release Planning 之下的层级，原样给出供人工核对">
                              —
                            </span>
                          )}
                        </td>
                        <td>
                          {fact.url ? (
                            <a
                              href={fact.url}
                              target="_blank"
                              rel="noreferrer noopener"
                              className="group inline-flex max-w-full items-center gap-1.5 text-slate-200 transition-colors hover:text-brand-600"
                            >
                              <span className="truncate">{fact.pageTitle}</span>
                              <IconExternal width={12} height={12} className="shrink-0 text-slate-500 transition-colors group-hover:text-brand-600" />
                            </a>
                          ) : (
                            <span className="text-slate-400">{fact.pageTitle}</span>
                          )}
                        </td>
                        <td className="numeric text-right">{fact.rowIndex}</td>
                        <td className="text-xs text-slate-400">{fact.displayName}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <p className="mt-3 text-[0.7rem] text-slate-500">
                共 {data.total} 条需求事实{data.updatedAt ? `；数据更新 ${formatDateTime(data.updatedAt)}` : ''}。
              </p>
            </>
          ) : null}
        </AsyncState>
      </div>
    </Card>
  );
}
