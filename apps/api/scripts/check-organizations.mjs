/**
 * 组织档案轻量自检（无需网络 / 无需 token / 无需先 build）
 *
 * 只检查 **API 启动校验覆盖不到、且真实出过问题** 的项：
 *   1. `home.json` 的 `partnerCount` == `organizations.json` 中 `type` 为 `tsc` / `participant` 的条数
 *      （历史 10 vs 11 vs 12 的同屏数字打架；v1.43 起 operation / individual 单列「其他」，不计入）
 *   2. `logoUrl` 指向 `/logos/...` 时，`apps/web/public` 下文件必须真实存在
 *   3. `orgId` / `name` 不重复（重复会让派生桶与展示错乱）
 *   4. `displayOrder` 重复 / 缺失告警；伪组织 `unattributed` 必须排在最后
 *
 * 字段形状、schemaVersion、枚举合法性由后端启动期的 `validators.ts` fail-fast 负责，
 * 本脚本刻意不重复一遍。
 *
 * 用法：`npm run check:organizations`（仓库根目录）
 * 退出码：有 ERROR → 1；只有 WARN → 0。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '../../..');
const orgFile = path.join(repoRoot, 'data', 'organizations.json');
const homeFile = path.join(repoRoot, 'data', 'home.json');
const publicDir = path.join(repoRoot, 'apps', 'web', 'public');

const errors = [];
const warnings = [];
const fail = (msg) => errors.push(msg);
const warn = (msg) => warnings.push(msg);

function readJson(file, label) {
  if (!fs.existsSync(file)) {
    fail(`${label} 不存在：${path.relative(repoRoot, file)}`);
    return null;
  }
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (err) {
    fail(`${label} 不是合法 JSON：${err.message}`);
    return null;
  }
}

const orgsEnvelope = readJson(orgFile, 'organizations.json');
const homeEnvelope = readJson(homeFile, 'home.json');
const organizations = Array.isArray(orgsEnvelope?.data) ? orgsEnvelope.data : [];
if (orgsEnvelope && !Array.isArray(orgsEnvelope.data)) {
  fail('organizations.json 的 data 必须是数组');
}

const seenOrgIds = new Map();
const seenNames = new Map();
const displayOrders = new Map();
const realOrganizations = [];
const partnerOrganizations = [];
let unattributed = null;

organizations.forEach((org, index) => {
  const at = `organizations.data[${index}]`;
  if (!org || typeof org !== 'object') {
    fail(`${at} 不是对象`);
    return;
  }
  if (typeof org.orgId !== 'string' || org.orgId.trim() === '') {
    fail(`${at}.orgId 缺失或为空`);
    return;
  }
  const orgId = org.orgId.trim();

  if (seenOrgIds.has(orgId)) {
    fail(`orgId 重复：${orgId}（${seenOrgIds.get(orgId)} 与 ${at}）`);
  } else {
    seenOrgIds.set(orgId, at);
  }

  if (typeof org.name === 'string' && org.name.trim() !== '') {
    const name = org.name.trim();
    if (seenNames.has(name)) {
      fail(`name 重复：${name}（${seenNames.get(name)} 与 ${at}）`);
    } else {
      seenNames.set(name, at);
    }
  }

  if (typeof org.displayOrder === 'number' && Number.isFinite(org.displayOrder)) {
    if (displayOrders.has(org.displayOrder)) {
      warn(`displayOrder ${org.displayOrder} 重复：${displayOrders.get(org.displayOrder)} 与 ${at}（同值按 name 升序兜底）`);
    } else {
      displayOrders.set(org.displayOrder, at);
    }
  } else if (org.type !== 'individual') {
    warn(`${at}（${orgId}）缺少 displayOrder，将排到末尾并按 name 升序`);
  }

  if (typeof org.logoUrl === 'string' && org.logoUrl.startsWith('/logos/')) {
    const logoPath = path.join(publicDir, org.logoUrl);
    if (!fs.existsSync(logoPath)) {
      fail(`${at}.logoUrl 指向的文件不存在：${path.relative(repoRoot, logoPath)}`);
    }
  } else if (typeof org.logoUrl === 'string' && org.logoUrl.trim() !== '' && !/^https?:\/\//i.test(org.logoUrl)) {
    fail(`${at}.logoUrl 必须是 /logos/... 或 http(s) 地址：${org.logoUrl}`);
  }

  if (org.type === 'individual') {
    unattributed = org;
  } else {
    realOrganizations.push(org);
    if (org.type === 'tsc' || org.type === 'participant') {
      partnerOrganizations.push(org);
    }
  }
});

if (!unattributed) {
  fail('缺少伪组织 unattributed（type=individual）');
} else if (typeof unattributed.displayOrder === 'number') {
  const maxReal = Math.max(
    ...realOrganizations
      .map((o) => o.displayOrder)
      .filter((n) => typeof n === 'number' && Number.isFinite(n)),
    -Infinity,
  );
  if (Number.isFinite(maxReal) && unattributed.displayOrder < maxReal) {
    warn(`unattributed 的 displayOrder=${unattributed.displayOrder} 小于真实组织最大值 ${maxReal}，独立开发者卡不会排在最后`);
  }
}

const partnerCount = homeEnvelope?.data?.partnerCount?.value;
if (typeof partnerCount !== 'number') {
  fail('home.json data.partnerCount.value 必须是数字');
} else if (partnerCount !== partnerOrganizations.length) {
  fail(`partnerCount 不一致：home.json=${partnerCount}，组织档案 TSC+participant 实际=${partnerOrganizations.length}`);
}

console.log('\n组织档案轻量自检');
console.log(`  ${'档案条数'.padEnd(14)} ${organizations.length}`);
console.log(`  ${'真实组织数'.padEnd(14)} ${realOrganizations.length}`);
console.log(`  ${'伙伴单位数'.padEnd(14)} ${partnerOrganizations.length}`);
console.log(`  ${'displayOrder'.padEnd(14)} ${displayOrders.size === 0 ? '（全部缺失）' : [...displayOrders.keys()].sort((a, b) => a - b).join(' → ')}`);
console.log(`  ${'partnerCount'.padEnd(14)} ${partnerCount ?? '（不可读）'}`);

if (warnings.length > 0) {
  console.log(`\nWARN（${warnings.length}）`);
  for (const msg of warnings) console.log(`  - ${msg}`);
}
if (errors.length > 0) {
  console.log(`\nERROR（${errors.length}）`);
  for (const msg of errors) console.log(`  - ${msg}`);
  process.exit(1);
}

console.log('\nOK：partnerCount / logo / orgId / displayOrder 一致\n');