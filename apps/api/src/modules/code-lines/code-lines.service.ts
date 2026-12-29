import { Inject, Injectable } from '@nestjs/common';
import { CodeLinesData } from '../../contract/entities';
import { CodeLinesPort } from '../../providers/ports/code-lines.port';
import { CODE_LINES_PORT } from '../../providers/tokens';

@Injectable()
export class CodeLinesService {
  constructor(
    @Inject(CODE_LINES_PORT) private readonly codeLines: CodeLinesPort,
  ) {}

  /** 代码行数静态快照（docs/13）：非测试 + 测试 = 总行数，占比读时派生 */
  async getCodeLines(): Promise<CodeLinesData> {
    return this.codeLines.getCodeLines();
  }
}