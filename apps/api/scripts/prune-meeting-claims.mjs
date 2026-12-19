/**
 * 一次性数据清理：删除 `data/identity-claims.json` 中全部 `source === 'meeting'` 的认领边。
 *
 * 为什么需要：例会已移出身份认领范围（2026-12-18）——候选池不再派生例会人名、写接口拒绝新建。
 * 存量边指向的台账列名**原文**（如 `Kailai Zhang(China Mobile)`）与当前 `meetings.json` 的列名
 * （如 `China Mobile(Kailai Zhang)`）逐字对不上，已是**悬空引用**；且所有归属派生与个人模式读路径
 * 都按 `source` 过滤（`common/effective-org.ts`、`modules/person/person-insight.service.ts`），
 * 这些边不参与任何计算，只影响自然人列表的 `claimCount` 与详情抽屉展示。
 *
 * ⚠️ **只能在部署机执行**（`docs/10` §2：部署机是唯一写入者，开发机只读）。
 *
 * 用法：
 *   node apps/api/scripts/prune-meeting-claims.mjs                 # 只报告，不写盘（默认）
 *   node apps/api/scripts/prune-meeting-claims.mjs --write         # 落盘（先备份、再原子替换、最后自检）
 *   可选：--data-dir=<目录>（默认 <仓库根>/data，或取环境变量 DATA_DIR）
 *         --backup-dir=<目录>（默认 <仓库根>/../backups/manual，或取环境变量 BACKUP_DIR）
 *
 * 保证：
 * - **只删 `source === 'meeting'` 的边**，其余边逐字原样保留（含未知字段）；
 * - 结构不符合预期（缺字段 / schemaVersion 不是 1 / JSON 非法）时**拒绝猜测**，退出码 1 且不写盘；
 * - 写盘前把原文件**逐字节备份**到备份目录（默认在 `data/` 与仓库之外，符合 `docs/10` §4 约定）；
 * - 临时文件 + `rename` 原子替换（命名与 `JsonRepository.writeToDisk` 一致），磁盘上不会出现半截 JSON；
 * - 写后**回读自检**（无 meeting 边、条数与保留集一致），不通过则退出码 1 并打印回滚路径；
 * - 幂等：已无 meeting 边时报告 0 条并直接退出，不写盘、不产生备份；
 * - 同步向 `data/.identity-audit.jsonl` 追加 `claim.delete` 审计行（与控制台解除认领同款结构，
 *   审计写失败只告警、不影响主操作）。
 *
 * 退出码：0 = 成功（含 dry-run 与「无需处理」）；1 = 拒绝执行或自检未通过。
 */
import {
  appendFileSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const projectRoot = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');

function argValue(name) {
  const hit = process.argv.find((arg) => arg.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : undefined;
}

const write = process.argv.includes('--write');
const dryRun = !write;

const dataDir = argValue('data-dir')
  ? resolve(argValue('data-dir'))
  : process.env.DATA_DIR?.trim()
    ? resolve(process.env.DATA_DIR.trim())
    : join(projectRoot, 'data');

// 备份目录刻意**不在 `data/` 内、不在仓库内**（docs/10 §4：放 data/ 里会被每日 tar 覆盖）
const backupDir = argValue('backup-dir')
  ? resolve(argValue('backup-dir'))
  : process.env.BACKUP_DIR?.trim()
    ? resolve(process.env.BACKUP_DIR.trim())
    : join(projectRoot, '..', 'backups', 'manual');

const claimsPath = join(dataDir, 'identity-claims.json');
const auditPath = join(dataDir, '.identity-audit.jsonl');

function fail(message) {
  console.error(`[prune-meeting-claims] ❌ ${message}`);
  process.exit(1);
}

function readEnvelope(path) {
  if (!existsSync(path)) fail(`文件不存在：${path}`);
  let parsed;
  try {
    parsed = JSON.parse(readFileSync(path, 'utf8'));
  } catch (error) {
    fail(`${path} 不是合法 JSON：${error.message}`);
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    fail(`${path} 顶层必须是对象（信封结构）`);
  }
  if (parsed.schemaVersion !== 1) {
    fail(`${path} schemaVersion 期望 1，实际 ${String(parsed.schemaVersion)}——拒绝在未知版本上操作`);
  }
  if (typeof parsed.updatedAt !== 'string' || Number.isNaN(Date.parse(parsed.updatedAt))) {
    fail(`${path} 缺少合法的 updatedAt`);
  }
  if (!Array.isArray(parsed.data)) fail(`${path} 的 data 不是数组`);
  return parsed;
}

/** 每条边必须具备定位与判定所需的字段，缺一即拒绝（不猜、不静默丢弃） */
function assertClaimsShape(claims, path) {
  const required = ['claimId', 'personId', 'source', 'accountKey', 'createdAt'];
  claims.forEach((claim, index) => {
    if (typeof claim !== 'object' || claim === null || Array.isArray(claim)) {
      fail(`${path} data[${index}] 不是对象`);
    }
    const missing = required.filter((key) => typeof claim[key] !== 'string' || claim[key].length === 0);
    if (missing.length > 0) {
      fail(`${path} data[${index}] 缺字段或非字符串：${missing.join(', ')}——拒绝猜测`);
    }
  });
}

function timestamp() {
  return new Date().toISOString().replace(/[:.]/g, '-');
}

const envelope = readEnvelope(claimsPath);
assertClaimsShape(envelope.data, claimsPath);

const removed = envelope.data.filter((claim) => claim.source === 'meeting');
const kept = envelope.data.filter((claim) => claim.source !== 'meeting');

console.log('[prune-meeting-claims] 例会认领边清理（例会已移出认领范围，2026-12-18）');
console.log(`  数据文件   ${claimsPath}`);
console.log(`  备份目录   ${backupDir}${dryRun ? '（dry-run 不创建）' : ''}`);
console.log(`  信封       schemaVersion ${envelope.schemaVersion}，updatedAt ${envelope.updatedAt}`);
console.log(`  认领边     共 ${envelope.data.length} 条：待删 ${removed.length} 条，保留 ${kept.length} 条`);

if (removed.length > 0) {
  console.log('  待删明细（source=meeting）：');
  for (const claim of removed) {
    console.log(`    - ${claim.claimId}  ${claim.personId}  ${claim.accountKey}`);
  }
  const affected = [...new Set(removed.map((claim) => claim.personId))];
  console.log(`  受影响自然人 ${affected.length} 位（其 claimCount 各减 1，自然人本体与组织归属不变）：${affected.join(', ')}`);
}

if (removed.length === 0) {
  console.log('\n[prune-meeting-claims] ✅ 无 meeting 认领边，无需处理（幂等，未写盘）。');
  process.exit(0);
}

if (dryRun) {
  console.log(`\n[prune-meeting-claims] dry-run：将删除 ${removed.length} 条 meeting 认领边，未写盘。`);
  console.log('  确认无误后加 --write 落盘（部署机执行）。');
  process.exit(0);
}

// ── 落盘 ───────────────────────────────────────────────────────────────
mkdirSync(backupDir, { recursive: true, mode: 0o700 });
const backupPath = join(backupDir, `identity-claims.json.${timestamp()}.bak`);
if (existsSync(backupPath)) fail(`备份文件已存在，拒绝覆盖：${backupPath}`);
copyFileSync(claimsPath, backupPath);
console.log(`\n  已备份     ${backupPath}`);

const now = new Date().toISOString();
// 与控制台解除认领同源：JsonRepository 写盘时总会把信封 updatedAt 刷成当前时刻
const next = { ...envelope, updatedAt: now, data: kept };

const tmpPath = join(dataDir, `.identity-claims.json.${process.pid}.${Date.now()}.tmp`);
try {
  writeFileSync(tmpPath, `${JSON.stringify(next, null, 2)}\n`, 'utf8');
  // rename 在同分区为原子操作，保证磁盘上永远不存在半截 JSON
  renameSync(tmpPath, claimsPath);
} catch (error) {
  console.error(`[prune-meeting-claims] ❌ 写入失败：${error.message}`);
  console.error(`  原文件未被改动；备份仍在：${backupPath}`);
  process.exit(1);
}
console.log(`  已写入     ${claimsPath}（updatedAt ${envelope.updatedAt} → ${now}）`);

// 审计：与 IdentityAuditService.record 同款 JSON Lines，仅追加；失败只告警
try {
  const lines = removed
    .map((claim) =>
      JSON.stringify({
        at: now,
        action: 'claim.delete',
        personId: claim.personId,
        claimId: claim.claimId,
        source: claim.source,
        accountKey: claim.accountKey,
        detail: { via: 'script:prune-meeting-claims' },
      }),
    )
    .join('\n');
  appendFileSync(auditPath, `${lines}\n`, 'utf8');
  console.log(`  已审计     ${auditPath}（追加 ${removed.length} 行 claim.delete）`);
} catch (error) {
  console.warn(`  ⚠️ 写审计失败（不影响主操作）：${error.message}`);
}

// ── 回读自检 ───────────────────────────────────────────────────────────
const verified = readEnvelope(claimsPath);
const leftover = verified.data.filter((claim) => claim.source === 'meeting');
const keptIds = new Set(kept.map((claim) => claim.claimId));
const lost = kept.filter((claim) => !verified.data.some((item) => item.claimId === claim.claimId));

if (leftover.length > 0 || verified.data.length !== kept.length || lost.length > 0) {
  console.error('[prune-meeting-claims] ❌ 写后自检未通过：');
  console.error(`  残留 meeting 边 ${leftover.length} 条 / 期望条数 ${kept.length} / 实际 ${verified.data.length} / 丢失 ${lost.length} 条`);
  console.error(`  回滚：cp "${backupPath}" "${claimsPath}"`);
  process.exit(1);
}

console.log(`  自检通过   无 meeting 边，保留 ${verified.data.length} 条`);
console.log(`\n[prune-meeting-claims] ✅ 已删除 ${removed.length} 条 meeting 认领边。`);
console.log('  API 按文件 mtime 失效缓存（ADR-0017 决策 12），下一个请求即生效，无需重启。');
console.log(`  回滚（如需）：cp "${backupPath}" "${claimsPath}"`);
