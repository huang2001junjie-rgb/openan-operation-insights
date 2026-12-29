import { CodeLinesData } from '../../contract/entities';

/** 端口 DI Token：见 tokens.ts 的 CODE_LINES_PORT */
export interface CodeLinesPort {
  /**
   * 代码行数静态快照（docs/13）：由 `code-lines.json` 读时派生占比与合计。
   * 口径固定为「非测试物理行 + 测试物理行 = 总行数」。
   */
  getCodeLines(): Promise<CodeLinesData>;
}