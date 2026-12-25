import { IsInt, IsOptional, Max, Min } from 'class-validator';
import { ToStringArray } from '../../../common/dto/transforms';
import { TimeRangeQueryDto } from './activity-query.dto';

/**
 * 日粒度贡献查询（`GET /api/contributions/daily`）。
 *
 * - `orgIds` / `from` / `to` 语义与其它活动查询完全一致（ADR-0018 半开区间）；
 * - `repoIds` 生效：按仓库全名收窄事件（与 `repo-contributions` 的「不收窄、只挑行」不同，
 *   本端点是聚合口径，收窄后才能让「今日」数字与所选仓库一致）；
 * - `tzOffsetMinutes`：**日界偏移（分钟，东为正）**。后端不做时区解析（ADR-0018 决策），
 *   只按该偏移做一次加法再取日期部分；前端按 Asia/Shanghai 传 `480`，缺省 `0` ≡ UTC。
 */
export class ListDailyContributionsQueryDto extends TimeRangeQueryDto {
  @IsOptional()
  @ToStringArray()
  repoIds?: string[];

  @IsOptional()
  @IsInt()
  @Min(-720)
  @Max(840)
  tzOffsetMinutes?: number;
}
