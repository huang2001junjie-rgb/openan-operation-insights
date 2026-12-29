#!/usr/bin/env node
/**
 * 代码行数快照自检（docs/13-code-lines-metric.md）。
 *
 * 断言：
 *   1. schemaVersion / snapshotAt / repos 形状合法；
 *   2. 每仓库 totalLines === nonTestLines + testLines；
 *   3. 总计 = 各仓库求和（非测试 / 测试 / 总行数三条都相等）。
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const DATA_DIR = process.env.DATA_DIR ? resolve(process.env.DATA_DIR) : join(REPO_ROOT, 'data');
const file = join(DATA_DIR, 'code-lines.json');

let failures = 0;
function check(condition, message) {
  if (condition) {
    console.log(`PASS ${message}`);
  } else {
    failures += 1;
    console.error(`FAIL ${message}`);
  }
}

if (!existsSync(file)) {
  console.error(`FAIL 数据文件缺失：${file}（请先运行 npm run collect:code-lines）`);
  process.exit(1);
}

const envelope = JSON.parse(readFileSync(file, 'utf8'));
check(envelope.schemaVersion === 2, 'schemaVersion = 2');
check(typeof envelope.updatedAt === 'string' && !Number.isNaN(Date.parse(envelope.updatedAt)), 'updatedAt 合法');
check(
  typeof envelope.data?.snapshotAt === 'string' && !Number.isNaN(Date.parse(envelope.data.snapshotAt)),
  'data.snapshotAt 合法',
);
check(Array.isArray(envelope.data?.repos) && envelope.data.repos.length > 0, 'repos 非空');

const rows = envelope.data.repos;
let nonTest = 0;
let test = 0;
let total = 0;

for (const row of rows) {
  check(typeof row.repoId === 'string' && row.repoId.length > 0, `${row.repoId ?? '?'} repoId 非空`);
  check(typeof row.commit === 'string' && row.commit.length > 0, `${row.repoId} commit 非空`);
  check(Number.isInteger(row.nonTestLines) && row.nonTestLines >= 0, `${row.repoId} nonTestLines 非负整数`);
  check(Number.isInteger(row.testLines) && row.testLines >= 0, `${row.repoId} testLines 非负整数`);
  check(row.totalLines === row.nonTestLines + row.testLines, `${row.repoId} total = nonTest + test`);
  check(Array.isArray(row.authors), `${row.repoId} authors 是数组`);
  const authorLines = (row.authors ?? []).reduce((sum, author) => sum + (author?.lines ?? 0), 0);
  check(
    authorLines === row.totalLines,
    `${row.repoId} Σauthors = total（${authorLines} vs ${row.totalLines}）`,
  );
  nonTest += row.nonTestLines;
  test += row.testLines;
  total += row.totalLines;
}

const sumOfRows = rows.reduce((acc, row) => acc + row.totalLines, 0);
check(total === sumOfRows, '总计 ≡ 各仓库 totalLines 求和');
check(nonTest + test === total, '总计 total = 总计 nonTest + 总计 test');

console.log('');
console.log(`仓库 ${rows.length} 个`);
console.log(`非测试物理行 ${nonTest}`);
console.log(`测试物理行   ${test}`);
console.log(`总行数       ${total}`);
console.log(`快照         ${envelope.data.snapshotAt}`);
console.log(failures === 0 ? 'code-lines:check 全部通过' : `code-lines:check 失败 ${failures} 项`);
process.exit(failures === 0 ? 0 : 1);