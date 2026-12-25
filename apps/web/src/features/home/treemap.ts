/**
 * 矩形树图布局（二叉切分）：把一组带权条目铺满给定矩形，面积 ∝ 权重。
 *
 * 为什么自己写：首页「组件版图」只需要「面积正比于提交量 + 不重叠 + 标签不挤」，
 * 引入图表库换不来更多东西，反而多一层样式冲突。
 *
 * 切法：条目先按权重降序，每次取「累计权重最接近一半」处切成两组，
 * 沿当前矩形**较长的一边**按两组权重比切开，递归到单条目。
 * 相比 slice-and-dice（永远横切）长宽比更接近 1，小组件不会被压成细条。
 */

export interface TreemapInput<T> {
  id: string;
  weight: number;
  data: T;
}

export interface TreemapRect<T> {
  id: string;
  /** 相对容器的百分比坐标（0–100） */
  x: number;
  y: number;
  w: number;
  h: number;
  data: T;
}

function sumWeights<T>(items: TreemapInput<T>[]): number {
  return items.reduce((sum, item) => sum + Math.max(0, item.weight), 0);
}

function split<T>(items: TreemapInput<T>[], x: number, y: number, w: number, h: number, out: TreemapRect<T>[]): void {
  if (items.length === 0) return;
  if (items.length === 1) {
    out.push({ id: items[0].id, x, y, w, h, data: items[0].data });
    return;
  }

  const total = sumWeights(items);
  if (total <= 0) return;

  // 找最接近「一半」的切点：逐个累加，一旦过半就停（至少留 1 条给右半）
  let acc = 0;
  let cut = 0;
  for (let index = 0; index < items.length - 1; index += 1) {
    acc += Math.max(0, items[index].weight);
    cut = index + 1;
    if (acc >= total / 2) break;
  }

  const left = items.slice(0, cut);
  const right = items.slice(cut);
  const ratio = sumWeights(left) / total;

  if (w >= h) {
    split(left, x, y, w * ratio, h, out);
    split(right, x + w * ratio, y, w * (1 - ratio), h, out);
  } else {
    split(left, x, y, w, h * ratio, out);
    split(right, x, y + h * ratio, w, h * (1 - ratio), out);
  }
}

/**
 * @param items 任意顺序；内部按权重降序（同权重保持传入顺序，稳定）
 * @returns 百分比矩形；全为 0 权重时返回空数组（调用方据此走空态）
 */
export function layoutTreemap<T>(items: TreemapInput<T>[]): TreemapRect<T>[] {
  const positive = items.filter((item) => item.weight > 0);
  if (positive.length === 0) return [];
  const sorted = [...positive].sort((a, b) => b.weight - a.weight);
  const out: TreemapRect<T>[] = [];
  split(sorted, 0, 0, 100, 100, out);
  return out;
}
