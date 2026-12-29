import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Badge } from '@/components/ui/Badge';
import { Button, DateInput, Field, Select, TextInput } from '@/components/ui/Field';
import { Segmented } from '@/components/ui/Segmented';
import { IconBuilding, IconFile, IconInfo, IconUsers, IconX } from '@/components/icons';
import { cn } from '@/lib/cn';
import { formatDateTime, rangeEndInstant, rangeStartInstant } from '@/lib/format';
import { pushToast } from '@/lib/toast';
import { useHomeSummary } from '@/hooks/useHomeSummary';
import { usePersonCandidates, usePersonRank } from '@/hooks/usePerson';
import { GITHUB_METRICS, type GithubMetricKey } from '@/features/activity/metrics';
import { rankEntries, rankPositionOf } from '@/features/activity/ranking';
import type { Organization } from '@/types/contract';
import { ORG_UNATTRIBUTED } from '@/features/activity/org-display';
import {
  DATA_TOKENS,
  DEFAULT_ANNUAL_TEMPLATE,
  annualLetterFileName,
  fullYearOf,
  periodLabel,
  renderAnnualLetter,
  type AnnualLetterSource,
  type AnnualPeriod,
  type AnnualRankInfo,
  type AnnualTargetKind,
} from './letter';
import { toOrgSource, toPersonSource, type AnnualFreshness } from './sources';
import { useAnnualOrgData, useAnnualOrgRankData, useAnnualPersonData } from './useAnnualLetters';

export interface AnnualLetterDialogProps {
  /** 组织档案（页面已加载，直接复用，不重复请求） */
  organizations: Organization[];
  /** 打开时的默认对象类型（跟随当前视角，仅预填，可改） */
  defaultTarget: AnnualTargetKind;
  /** 打开时预填的组织（来自面板筛选，**预填不改变口径**） */
  presetOrgIds: string[];
  onClose: () => void;
}

interface RecipientOption {
  value: string;
  label: string;
  hint?: string;
}

const CURRENT_YEAR = new Date().getFullYear();
/** 提供「明年」是为了让运营能验证空时间段照实写 0（而不是「待采集」） */
const YEAR_OPTIONS = [CURRENT_YEAR + 1, CURRENT_YEAR, CURRENT_YEAR - 1, CURRENT_YEAR - 2, CURRENT_YEAR - 3];

function yearPeriod(year: number): AnnualPeriod {
  return { from: `${year}-01-01`, to: `${year}-12-31` };
}

/**
 * 贡献感谢信生成器（ADR-0028）：只生成可复制的邮件草稿，**不发送、不落盘、不新增端点**。
 *
 * 口径与活跃度页的筛选器**完全隔离**：只用本对话框内的时间段与对象选择，忽略面板的 from/to、repo、org、source。
 */
export function AnnualLetterDialog({
  organizations,
  defaultTarget,
  presetOrgIds,
  onClose,
}: AnnualLetterDialogProps) {
  const [target, setTarget] = useState<AnnualTargetKind>(defaultTarget);
  const [period, setPeriod] = useState<AnnualPeriod>(() => yearPeriod(CURRENT_YEAR));
  const [template, setTemplate] = useState(DEFAULT_ANNUAL_TEMPLATE);
  const [keyword, setKeyword] = useState('');
  const [generatedAt, setGeneratedAt] = useState<string | null>(null);
  const [showRank, setShowRank] = useState(false);
  const [rankMetric, setRankMetric] = useState<GithubMetricKey>('commits');

  const candidates = usePersonCandidates();
  const homeSummary = useHomeSummary();

  /** 候选：组织只列真实组织（排除伪组织 unattributed / type=individual）；个人只列有贡献的自然人 */
  const orgOptions = useMemo<RecipientOption[]>(
    () =>
      organizations
        .filter((org) => org.type !== 'individual' && org.orgId !== ORG_UNATTRIBUTED)
        .map((org) => ({ value: org.orgId, label: org.name, hint: org.orgId })),
    [organizations],
  );
  const personOptions = useMemo<RecipientOption[]>(
    () =>
      (candidates.data?.persons ?? []).map((person) => ({
        value: person.personId,
        label: person.displayName,
        hint: person.orgName ?? '独立开发者',
      })),
    [candidates.data],
  );
  const options = target === 'org' ? orgOptions : personOptions;

  const [selectedIds, setSelectedIds] = useState<string[]>(() =>
    defaultTarget === 'org' ? presetOrgIds.filter((orgId) => orgOptions.some((o) => o.value === orgId)) : [],
  );

  const handleTargetChange = (next: AnnualTargetKind) => {
    setTarget(next);
    setKeyword('');
    setGeneratedAt(null);
    // 换对象类型即换候选池：组织沿用面板预填，个人清空（两个池子不可混选）
    setSelectedIds(next === 'org' ? presetOrgIds.filter((id) => orgOptions.some((o) => o.value === id)) : []);
  };

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const filteredOptions = useMemo(() => {
    const kw = keyword.trim().toLowerCase();
    if (!kw) return options;
    return options.filter(
      (option) =>
        option.label.toLowerCase().includes(kw) || Boolean(option.hint?.toLowerCase().includes(kw)),
    );
  }, [options, keyword]);

  /** 时间段 → 半开区间时刻（日界 Asia/Shanghai，由前端翻；结束日取次日零点） */
  const range = useMemo(
    () => ({
      from: rangeStartInstant(period.from),
      to: rangeEndInstant(period.to),
    }),
    [period.from, period.to],
  );

  /** 时间段非法（起晚于止）：直接禁用生成，不把 40002 抛给用户 */
  const periodInvalid = Boolean(period.from && period.to && period.from > period.to);

  const enabled = generatedAt !== null && selectedIds.length > 0 && !periodInvalid;
  const orgData = useAnnualOrgData(target === 'org' ? selectedIds : [], range, enabled);
  const personData = useAnnualPersonData(target === 'person' ? selectedIds : [], range, enabled);

  /** 排名分母：组织取全量组织行（剔除伪组织），个人取 person-rank 全量自然人矩阵 */
  const orgRankData = useAnnualOrgRankData(range, enabled && showRank && target === 'org');
  const personRankData = usePersonRank(
    { from: range.from, to: range.to },
    enabled && showRank && target === 'person',
  );

  const freshness: AnnualFreshness = {
    githubCollected: Boolean(homeSummary.data?.githubUpdatedAt),
    confluenceCollected: Boolean(homeSummary.data?.confluenceUpdatedAt),
  };

  /** 名次表：复用 `ranking.ts`（与榜单 / 画像卡同源：竞争名次、零值参与排名、分母含零值） */
  const rankById = useMemo(() => {
    const map = new Map<string, AnnualRankInfo>();
    if (!showRank || !enabled) return map;
    const metricLabel = GITHUB_METRICS.find((metric) => metric.value === rankMetric)?.label ?? rankMetric;
    if (target === 'org') {
      const realOrgIds = new Set(orgOptions.map((option) => option.value));
      const rows = (orgRankData.data ?? []).filter((row) => realOrgIds.has(row.orgId));
      const entries = rankEntries(
        rows,
        (row) => row.github[rankMetric],
        (row) => row.orgId,
      );
      for (const row of rows) {
        const position = rankPositionOf(entries, (item) => item.orgId, row.orgId);
        if (position) {
          map.set(row.orgId, {
            metricLabel,
            rank: position.rank,
            total: position.total,
            tieCount: position.tieCount,
            scopeLabel: '全部真实组织（不含独立开发者）',
          });
        }
      }
      return map;
    }
    const items = personRankData.data?.rank ?? [];
    const entries = rankEntries(
      items,
      (item) => item.github[rankMetric],
      (item) => item.personId,
    );
    for (const item of items) {
      const position = rankPositionOf(entries, (entry) => entry.personId, item.personId);
      if (position) {
        map.set(item.personId, {
          metricLabel,
          rank: position.rank,
          total: position.total,
          tieCount: position.tieCount,
          scopeLabel: '已认领自然人（不含未认领账号与 bot）',
        });
      }
    }
    return map;
  }, [
    showRank,
    enabled,
    target,
    rankMetric,
    orgOptions,
    orgRankData.data,
    personRankData.data,
  ]);

  const letters = useMemo(() => {
    if (!generatedAt) return [];
    const ctx = {
      period,
      template,
      generatedAt,
      githubUpdatedAt: homeSummary.data?.githubUpdatedAt ?? null,
      confluenceUpdatedAt: homeSummary.data?.confluenceUpdatedAt ?? null,
    };
    const sources: AnnualLetterSource[] =
      target === 'org'
        ? selectedIds.map((orgId) =>
            toOrgSource(
              orgId,
              orgOptions.find((option) => option.value === orgId)?.label ?? orgId,
              {
                contributions: orgData.contributions ?? [],
                wiki: orgData.wiki ?? [],
                reposByOrg: orgData.reposByOrg,
              },
              freshness,
            ),
          )
        : personData.persons
            .map((data) => (data ? toPersonSource(data, freshness) : null))
            .filter((source): source is NonNullable<typeof source> => source !== null);
    return sources.map((source) => {
      // 排名只对「GitHub 侧已采到数据」的对象有意义；待采集时不给名次
      const id = source.kind === 'org' ? source.orgId : source.personId;
      const rank = source.github ? (rankById.get(id) ?? null) : null;
      const withRank = { ...source, rank };
      return {
        key: id,
        title: source.kind === 'org' ? source.orgName : source.displayName,
        fileName: annualLetterFileName(source, period),
        text: renderAnnualLetter(withRank, ctx),
      };
    });
    // freshness 由 homeSummary.data 派生，已在依赖里
  }, [
    generatedAt,
    period,
    template,
    target,
    selectedIds,
    orgOptions,
    orgData.contributions,
    orgData.wiki,
    orgData.reposByOrg,
    personData.persons,
    rankById,
    homeSummary.data,
  ]);

  const activeState = target === 'org' ? orgData : personData;
  const rankState = target === 'org' ? orgRankData : personRankData;
  const isLoading =
    enabled && (activeState.isLoading || activeState.isFetching || (showRank && (rankState.isLoading || rankState.isFetching)));
  const isError = enabled && (activeState.isError || (showRank && rankState.isError));
  const activeError = activeState.error ?? (showRank ? rankState.error : null);

  const toggle = (value: string) => {
    setSelectedIds((prev) =>
      prev.includes(value) ? prev.filter((item) => item !== value) : [...prev, value],
    );
    setGeneratedAt(null);
  };

  const updatePeriod = (next: AnnualPeriod) => {
    setPeriod(next);
    setGeneratedAt(null);
  };

  const handleGenerate = () => {
    if (selectedIds.length === 0 || periodInvalid) return;
    setGeneratedAt(new Date().toISOString());
  };

  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      pushToast({ tone: 'success', title: '已复制到剪贴板' });
    } catch {
      pushToast({
        tone: 'error',
        title: '复制失败',
        description: '浏览器未授权剪贴板，请手动选中预览区文本复制。',
      });
    }
  };

  const download = (fileName: string, text: string) => {
    const url = URL.createObjectURL(new Blob([text], { type: 'text/markdown;charset=utf-8' }));
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = fileName;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
  };

  const candidatesLoading = target === 'person' && candidates.isLoading;
  const derivedYear = fullYearOf(period);
  const isAllTime = !period.from && !period.to;
  const yearSelectValue = derivedYear ? String(derivedYear) : isAllTime ? 'all' : 'custom';

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div
        className="absolute inset-0 bg-ink-950/70 backdrop-blur-sm animate-fade-in"
        onClick={onClose}
        aria-hidden
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="贡献感谢信生成"
        className="glass-card relative flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl animate-fade-in"
      >
        <header className="flex items-start justify-between gap-3 border-b border-ink-950/[0.07] p-5">
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-slate-50">贡献感谢信生成</h2>
            <p className="mt-1 text-xs leading-relaxed text-slate-400">
              只生成可复制的邮件草稿，<strong className="text-slate-200">不发送、不落盘</strong>。
              按所选时间段统计，<strong className="text-slate-200">与页面筛选器无关</strong>；恒含 GitHub +
              Confluence 双来源数据。
            </p>
          </div>
          <button
            type="button"
            aria-label="关闭"
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 transition hover:bg-ink-950/[0.06] hover:text-slate-50"
          >
            <IconX width={16} height={16} />
          </button>
        </header>

        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-5">
          <div className="flex flex-wrap items-end gap-4">
            <Field label="收信对象" className="w-40">
              <Segmented
                options={[
                  { value: 'org', label: '组织' },
                  { value: 'person', label: '个人' },
                ]}
                value={target}
                onChange={handleTargetChange}
              />
            </Field>
            <Field label="快捷年份" className="w-36">
              <Select
                value={yearSelectValue}
                onChange={(event) => {
                  const value = event.target.value;
                  if (value === 'all') updatePeriod({ from: '', to: '' });
                  else if (value !== 'custom') updatePeriod(yearPeriod(Number(value)));
                }}
              >
                <option value="all">全部时间</option>
                {YEAR_OPTIONS.map((option) => (
                  <option key={option} value={option}>
                    {option} 年
                  </option>
                ))}
                <option value="custom" disabled>
                  自定义
                </option>
              </Select>
            </Field>
            <Field label="开始日期" className="w-40">
              <DateInput
                value={period.from}
                onChange={(event) => updatePeriod({ ...period, from: event.target.value })}
              />
            </Field>
            <Field label="结束日期" className="w-40">
              <DateInput
                value={period.to}
                onChange={(event) => updatePeriod({ ...period, to: event.target.value })}
              />
            </Field>
          </div>

          <p className="flex items-center gap-1.5 text-[0.7rem] text-slate-500">
            <IconInfo width={13} height={13} />
            GitHub 统计区间：{periodLabel(period)}（半开，日界按北京时间）；Confluence 恒全历史、不随时间段变化。
          </p>
          {periodInvalid ? (
            <p className="text-[0.7rem] text-rose-600">开始日期晚于结束日期，请修正后再生成。</p>
          ) : null}

          <Field
            label={`收信对象（已选 ${selectedIds.length}）`}
            hint="名单完全由人工勾选，系统不自动排名、不做加权总分。"
          >
            <div className="space-y-2">
              <div className="flex items-center gap-2">
                <TextInput
                  value={keyword}
                  onChange={(event) => setKeyword(event.target.value)}
                  placeholder={target === 'org' ? '搜索组织' : '搜索姓名 / 组织'}
                />
                <Button
                  className="h-10 shrink-0 px-3 text-xs"
                  disabled={filteredOptions.length === 0}
                  onClick={() => {
                    setSelectedIds(filteredOptions.map((option) => option.value));
                    setGeneratedAt(null);
                  }}
                >
                  全选当前结果
                </Button>
                <Button
                  className="h-10 shrink-0 px-3 text-xs"
                  disabled={selectedIds.length === 0}
                  onClick={() => {
                    setSelectedIds([]);
                    setGeneratedAt(null);
                  }}
                >
                  清空
                </Button>
              </div>
              <ul className="max-h-48 overflow-y-auto rounded-xl border border-ink-950/10 bg-ink-950/[0.02] py-1">
                {candidatesLoading ? (
                  <li className="px-3 py-4 text-center text-xs text-slate-500">加载候选中…</li>
                ) : filteredOptions.length === 0 ? (
                  <li className="px-3 py-4 text-center text-xs text-slate-500">无匹配项</li>
                ) : (
                  filteredOptions.map((option) => {
                    const checked = selectedIds.includes(option.value);
                    return (
                      <li key={option.value}>
                        <button
                          type="button"
                          role="option"
                          aria-selected={checked}
                          onClick={() => toggle(option.value)}
                          className="flex w-full items-center gap-2.5 px-3 py-2 text-left text-xs transition hover:bg-ink-950/[0.05]"
                        >
                          <span
                            className={cn(
                              'flex h-4 w-4 shrink-0 items-center justify-center rounded border transition',
                              checked
                                ? 'border-brand-400 bg-brand-500 text-white'
                                : 'border-ink-950/20 bg-ink-950/[0.03]',
                            )}
                          >
                            {checked ? '✓' : null}
                          </span>
                          <span className="min-w-0 flex-1 truncate text-slate-200">{option.label}</span>
                          {option.hint ? (
                            <span className="shrink-0 text-[0.68rem] text-slate-500">{option.hint}</span>
                          ) : null}
                        </button>
                      </li>
                    );
                  })
                )}
              </ul>
            </div>
          </Field>

          <div className="flex flex-wrap items-end gap-4">
            <Field label="排名" className="w-40">
              <Button
                className="h-10 px-3 text-xs"
                aria-pressed={showRank}
                onClick={() => {
                  setShowRank((prev) => !prev);
                  setGeneratedAt(null);
                }}
              >
                {showRank ? '隐藏排名' : '显示排名'}
              </Button>
            </Field>
            {showRank ? (
              <Field label="排名指标（仅 GitHub 侧）" className="w-44">
                <Select
                  value={rankMetric}
                  onChange={(event) => {
                    setRankMetric(event.target.value as GithubMetricKey);
                    setGeneratedAt(null);
                  }}
                >
                  {GITHUB_METRICS.map((metric) => (
                    <option key={metric.value} value={metric.value}>
                      {metric.label}
                    </option>
                  ))}
                </Select>
              </Field>
            ) : null}
            {showRank ? (
              <p className="pb-2 text-[0.7rem] text-slate-500">
                名次与活跃度页榜单同源（竞争名次、零值参与排名）。Confluence 恒全历史、与时间段无关，不参与排名。
              </p>
            ) : null}
          </div>

          <Field
            label="感谢文案（可编辑，仅本次会话生效）"
            hint="数据节（GitHub + Confluence）恒包含、不可删除；文案里可用下列占位符嵌入数据。"
          >
            <textarea
              value={template}
              rows={5}
              onChange={(event) => setTemplate(event.target.value)}
              className="w-full rounded-xl border border-ink-950/10 bg-ink-950/[0.04] p-3 text-sm leading-relaxed text-slate-100 transition placeholder:text-slate-500 focus:border-brand-400/60 focus:outline-none"
            />
            <span className="mt-1 flex flex-wrap gap-1.5">
              {DATA_TOKENS.map((item) => (
                <span
                  key={item.token}
                  title={item.label}
                  className="rounded border border-ink-950/10 bg-ink-950/[0.04] px-1.5 py-0.5 text-[0.65rem] text-slate-400"
                >
                  {item.token}
                </span>
              ))}
            </span>
          </Field>

          <div className="flex flex-wrap items-center gap-3">
            <Button
              variant="primary"
              disabled={selectedIds.length === 0 || periodInvalid}
              onClick={handleGenerate}
            >
              {selectedIds.length > 0 ? `生成 ${selectedIds.length} 封草稿` : '生成草稿'}
            </Button>
            <span className="flex items-center gap-1.5 text-[0.7rem] text-amber-700/85">
              <IconInfo width={13} height={13} />
              邮件发出后不可撤回，发送前请人工核对数字。
            </span>
          </div>

          {isLoading ? (
            <p className="rounded-xl border border-dashed border-ink-950/10 px-3 py-6 text-center text-xs text-slate-500">
              正在按所选时间段取数…
            </p>
          ) : null}

          {isError ? (
            <div className="space-y-2 rounded-xl border border-rose-400/30 bg-rose-500/[0.07] px-3 py-3">
              <p className="text-xs leading-relaxed text-rose-700/85">
                取数失败：{activeError instanceof Error ? activeError.message : '未知错误'}
              </p>
              <Button
                className="h-8 px-3 text-xs"
                onClick={() => {
                  activeState.refetch();
                  if (showRank) void rankState.refetch();
                }}
              >
                重试
              </Button>
            </div>
          ) : null}

          {!isLoading && !isError && letters.length > 0 ? (
            <div className="space-y-4">
              <p className="text-[0.7rem] text-slate-500">
                数据截止：GitHub {formatDateTime(homeSummary.data?.githubUpdatedAt)} · Confluence{' '}
                {formatDateTime(homeSummary.data?.confluenceUpdatedAt)} · 生成于{' '}
                {formatDateTime(generatedAt)}
              </p>
              {letters.map((letter) => (
                <section
                  key={letter.key}
                  className="rounded-xl border border-ink-950/10 bg-ink-950/[0.02] p-4"
                >
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                    <span className="flex items-center gap-2 text-sm font-medium text-slate-100">
                      {target === 'org' ? (
                        <IconBuilding width={15} height={15} />
                      ) : (
                        <IconUsers width={15} height={15} />
                      )}
                      {letter.title}
                      <Badge tone="neutral">{periodLabel(period)}</Badge>
                    </span>
                    <span className="flex items-center gap-2">
                      <Button className="h-8 px-3 text-xs" onClick={() => void copy(letter.text)}>
                        复制
                      </Button>
                      <Button
                        className="h-8 px-3 text-xs"
                        onClick={() => download(letter.fileName, letter.text)}
                      >
                        <IconFile width={13} height={13} />
                        导出 .md
                      </Button>
                    </span>
                  </div>
                  <pre className="max-h-96 overflow-y-auto whitespace-pre-wrap break-words rounded-lg bg-ink-950/[0.04] p-3 text-xs leading-relaxed text-slate-200">
                    {letter.text}
                  </pre>
                </section>
              ))}
            </div>
          ) : null}
        </div>
      </div>
    </div>,
    document.body,
  );
}
