import { Segmented } from '@/components/ui/Segmented';
import type { MetricOption } from './metrics';

export interface MetricPickerProps<T extends string> {
  options: Array<MetricOption<T>>;
  value: T;
  onChange: (value: T) => void;
}

/**
 * 「组织贡献分布 + 个人贡献排行」**共用**的指标选择器（每个来源视图一个）。
 *
 * 两个区块必须看同一个指标——环图回答「各组织在该指标上占多少」、排行榜回答「谁在该指标上最多」，
 * 各选各的会出现「环图说提交、榜单说 Issue」的错位。故选择器由页面持有一次、放在两张卡之上，
 * 卡片只接收 `metric`（不再各自内置 `Segmented`）。
 */
export function MetricPicker<T extends string>({ options, value, onChange }: MetricPickerProps<T>) {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">指标</span>
      <Segmented options={options} value={value} onChange={onChange} size="sm" />
      <span className="text-xs text-slate-500">同时作用于左侧分布环图与右侧排行榜</span>
    </div>
  );
}
