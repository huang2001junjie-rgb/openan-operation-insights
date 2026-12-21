/**
 * 一次性数据迁移：把 `data/github-accounts.json` 的信封 `schemaVersion` 从 2 提升到 3
 * （ADR-0023：`github-accounts.json` 收敛为纯自动采集产物，删除人工字段 `joinedAt` / `description`）。
 *
 * 为什么需要：v3 契约移除了 `Contributor` 的 `joinedAt` / `description` 两个人工字段，
 * 采集器也改为采集覆盖并显式重建标准字段；`repositories.module.ts` 期望版本同步升到 3。
 * 现网数据实测这两个字段均为 0 次出现，因此迁移通常只是改信封版本号，**无需重跑采集器**
 * （重跑要打外部 API，还会把 `updatedAt` 改成采集时刻，掩盖真实采集时间）。
 *
 * 安全设计（与 `bump-github-events-schema.mjs` 同构）：
 * - 默认 dry-run，`--write` 才落盘；
 * - 临时文件 + rename 原子切换，命名与 `JsonRepository.writeToDisk` 一致；
 * - `updatedAt` 原样保留（它记录的是**采集时刻**，不是迁移时刻）；
 * - 幂等：已是 v3 时直接返回，不重写文件；
 * - 若任一账号仍含 `joinedAt` / `description`（人工字段），拒绝迁移并退出码 1——不静默丢弃
 *   可能的人工数据；此时先在部署机人工确认后再处理（或重跑 `collect:github:full` 重建）。
 *
 * 用法：
 *   npm run migrate:github-accounts-v3 -- --dry-run   # 只报告，不写盘（默认）
 *   npm run migrate:github-accounts-v3 -- --write     # 落盘
 */
import { readFileSync, writeFileSync, renameSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const TARGET_SCHEMA_VERSION = 3;

const projectRoot = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const dataDir = process.env.DATA_DIR || join(projectRoot, 'data');
const accountsPath = join(dataDir, 'github-accounts.json');

const write = process.argv.includes('--write');
const dryRun = !write;

if (!existsSync(accountsPath)) {
  console.error(`[migrate] 无法读取 ${accountsPath}`);
  process.exit(1);
}

let envelope;
try {
  envelope = JSON.parse(readFileSync(accountsPath, 'utf-8'));
} catch (error) {
  console.error(`[migrate] 无法解析 ${accountsPath}：${error.message}`);
  process.exit(1);
}

if (!envelope || !Array.isArray(envelope.data)) {
  console.error('[migrate] github-accounts.json 结构非法：顶层必须是 { schemaVersion, updatedAt, data[] }');
  process.exit(1);
}

const accounts = envelope.data;
const withManualFields = accounts
  .map((account, index) => ({ account, index }))
  .filter(({ account }) => account && ('joinedAt' in account || 'description' in account));

console.log('[migrate] github-accounts.json schemaVersion 2 → 3（ADR-0023：删除人工字段 joinedAt / description）');
console.log(`  账号 ${accounts.length} 条`);
console.log(
  `  信封 schemaVersion ${envelope.schemaVersion} → ${TARGET_SCHEMA_VERSION}（updatedAt 保持 ${envelope.updatedAt} 不变）`,
);

if (withManualFields.length > 0) {
  console.error(`\n[migrate] ❌ ${withManualFields.length} 条账号仍含人工字段（joinedAt / description），拒绝静默丢弃：`);
  for (const { account, index } of withManualFields.slice(0, 10)) {
    console.error(`     #${index} contributorId=${account?.contributorId ?? '?'}`);
  }
  if (withManualFields.length > 10) {
    console.error(`     …（其余 ${withManualFields.length - 10} 条略）`);
  }
  console.error('     请先在部署机确认这些人工值是否还需要保留；本迁移只抬信封，不删除数据。');
  process.exit(1);
}

if (envelope.schemaVersion === TARGET_SCHEMA_VERSION) {
  console.log(`\n[migrate] 已是 v${TARGET_SCHEMA_VERSION}，无需迁移（幂等退出）。`);
  process.exit(0);
}
if (envelope.schemaVersion !== 2) {
  console.error(`\n[migrate] ❌ 意外的 schemaVersion=${envelope.schemaVersion}（只处理 v2 → v${TARGET_SCHEMA_VERSION}），未写盘。`);
  process.exit(1);
}

if (dryRun) {
  console.log(`\n[migrate] dry-run：${accounts.length} 条账号均无人工字段，可安全提升版本，未写盘。确认无误后加 --write 落盘。`);
  process.exit(0);
}

envelope.schemaVersion = TARGET_SCHEMA_VERSION;
// 临时文件 + rename 原子切换，命名与 JsonRepository.writeToDisk 一致（同分区，磁盘上不存在半截 JSON）
const tmpPath = join(dataDir, `.github-accounts.json.${process.pid}.${Date.now()}.tmp`);
writeFileSync(tmpPath, `${JSON.stringify(envelope, null, 2)}\n`, 'utf-8');
renameSync(tmpPath, accountsPath);
console.log(`\n[migrate] ✅ 已写入 ${accountsPath}（schemaVersion ${TARGET_SCHEMA_VERSION}，${accounts.length} 条账号不变）`);
