import { IsIn, IsOptional, IsString, Length, MaxLength } from 'class-validator';
import { ToTrimmedString } from '../../../common/dto/transforms';
import { IdentitySource } from '../../../contract/entities';

/** 认领来源账号（04 §5.3.14 ⑤） */
export class CreateClaimDto {
  @IsString()
  @Length(1, 128)
  @ToTrimmedString()
  personId!: string;

  /**
   * 来源类型：例会（`meeting`）已移出认领范围（2026-12-18），**不再接受新建**。
   * 存量 `meeting` 认领边原样保留、仍可读可解除，故 `IdentitySource` 枚举与落盘校验不变。
   */
  @IsIn(['github', 'confluence'])
  source!: IdentitySource;

  /** 来源内稳定标识：github=githubId、confluence=accountId（**不 trim**，须与候选池逐字一致） */
  @IsString()
  @Length(1, 256)
  accountKey!: string;

  @IsOptional()
  @IsString()
  @MaxLength(128)
  displayName?: string;
}
