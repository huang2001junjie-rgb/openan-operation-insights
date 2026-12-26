import { Segmented } from '@/components/ui/Segmented';

/** 账号榜的排行主体维度：平台账号 / 自然人（ADR-0027 后续修订三） */
export type RankDimension = 'account' | 'person';

const OPTIONS: Array<{ value: RankDimension; label: string }> = [
  { value: 'account', label: '账号' },
  { value: 'person', label: '自然人' },
];

/** 维度切换器：放在榜单卡标题右上角（`CardTitle` 的 `action` 槽） */
export function RankDimensionSwitch({
  value,
  onChange,
}: {
  value: RankDimension;
  onChange: (next: RankDimension) => void;
}) {
  return <Segmented options={OPTIONS} value={value} onChange={onChange} size="sm" />;
}
