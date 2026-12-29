import { Controller, Get } from '@nestjs/common';
import { CodeLinesData } from '../../contract/entities';
import { CodeLinesService } from './code-lines.service';

@Controller()
export class CodeLinesController {
  constructor(private readonly codeLinesService: CodeLinesService) {}

  /**
   * 代码行数静态快照（docs/13-code-lines-metric.md）：
   * 仓库维度「非测试物理行 + 测试物理行 = 总行数」，含占比与合计。
   */
  @Get('code-lines')
  async getCodeLines(): Promise<CodeLinesData> {
    return this.codeLinesService.getCodeLines();
  }
}