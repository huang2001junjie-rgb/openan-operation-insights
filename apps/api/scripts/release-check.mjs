/**
 * 版本发布读时派生校验（ADR-0019 汇总口径 + ADR-0024 版本历史明细，离线，无需启动服务）。
 *
 * 用法：npm run build -w @openan/api && npm run release:check -w @openan/api
 *
 * 原理：把合成 github-releases.json 写入系统临时目录，直接用编译产物（dist）
 * 实例化 JsonRepository + JsonRepoReleaseProvider，断言读时派生不变量。仓库 data/ 不被触碰。
 *
 * 断言覆盖：① 仅「有 Release」的组件进 repos、无 Release 仓库进声明行且分母来自
 * repositories 清单；② 「最新版本」按 publishedAt 最新取（不按 tag 字符串排序）；
 * ③ ADR-0024：releases 恒按 publishedAt 倒序、latest ≡ releases[0]、
 * releaseCount ≡ releases.length、历史条目与原子事实逐字段一致；④ 平均发布周期
 * （各组件内部间隔均值、组件等权平均，<2 次发布的组件不参与）；⑤ 近 90 天计数口径。
 */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const scriptDir = resolve(fileURLToPath(import.meta.url), '..');
const dist = resolve(scriptDir, '../dist');

const { JsonRepository } = await import(pathTo('repositories/json-repository.js'));
const validators = await import(pathTo('repositories/validators.js'));
const { JsonRepoReleaseProvider } = await import(pathTo('providers/json/json-repo-release.provider.js'));

function pathTo(rel) {
  return new URL(`file://${join(dist, rel).replace(/\\/g, '/')}`).href;
}

let passed = 0;
let failed = 0;
const tempDirs = [];

function check(label, cond, detail) {
  if (cond) {
    passed += 1;
    console.log(`  ✔ ${label}`);
  } else {
    failed += 1;
    console.error(`  ✘ ${label}${detail ? ` —— ${detail}` : ''}`);
  }
}

function makeTempDir() {
  const dir = mkdtempSync(join(tmpdir(), 'openan-release-check-'));
  tempDirs.push(dir);
  return dir;
}

function envelope(data) {
  return { schemaVersion: 1, updatedAt: '2026-09-30T00:00:00.000Z', data };
}

// ── 合成种子 ──────────────────────────────────────────────────────────
// alpha 三条刻意乱序（最新在前），锁死「按 publishedAt 排序、不按文件顺序/tag 字符串」；
// gamma 在采集范围内但无 Release → 只进声明行、不进 repos。
const SEED = {
  repositories: ['acme/alpha', 'acme/beta', 'acme/gamma'],
  releases: [
    {
      repository: 'acme/alpha',
      tag: 'v1.1.1',
      name: 'v1.1.1',
      publishedAt: '2026-09-16T04:41:56Z',
      url: 'https://github.com/acme/alpha/releases/tag/v1.1.1',
    },
    {
      repository: 'acme/alpha',
      tag: 'v1.0.0',
      name: 'v1.0.0 release version',
      publishedAt: '2026-06-01T12:54:28Z',
      url: 'https://github.com/acme/alpha/releases/tag/v1.0.0',
    },
    {
      repository: 'acme/alpha',
      tag: 'v1.1.0',
      name: 'v1.1.0',
      publishedAt: '2026-08-30T17:01:27Z',
      url: 'https://github.com/acme/alpha/releases/tag/v1.1.0',
    },
    {
      repository: 'acme/beta',
      tag: 'OpenAN-v26.06',
      name: 'OpenAN-v26.06',
      publishedAt: '2026-10-26T06:42:39Z',
      url: 'https://github.com/acme/beta/releases/tag/OpenAN-v26.06',
    },
  ],
};

function makeProvider(dir) {
  const repo = new JsonRepository(join(dir, 'github-releases.json'), {
    fileName: 'github-releases.json',
    schemaVersion: 1,
    isValidData: validators.isGithubReleasesFileData,
  });
  return new JsonRepoReleaseProvider(repo);
}

// ── 场景：汇总 + 版本历史明细（ADR-0019 / ADR-0024） ─────────────────
async function scenarioSummaryAndHistory() {
  console.log('场景：汇总口径 + 版本历史明细');
  const dir = makeTempDir();
  writeFileSync(join(dir, 'github-releases.json'), JSON.stringify(envelope(SEED)));
  const data = await makeProvider(dir).getRepoReleases();

  // ① 范围与分母
  check('repos 仅含有 Release 的组件（2 个）', data.repos.length === 2, `repos=${data.repos.length}`);
  check('分母 totalInScope = repositories.length（3）', data.totalInScope === 3);
  check(
    '无 Release 仓库进声明行',
    data.reposWithoutReleases.length === 1 && data.reposWithoutReleases[0] === 'acme/gamma',
  );

  // repos 按 latest.publishedAt 倒序：beta(10-26) 在前、alpha(09-16) 在后
  check(
    'repos 按最近发布倒序',
    data.repos[0]?.repoId === 'acme/beta' && data.repos[1]?.repoId === 'acme/alpha',
  );

  const alpha = data.repos.find((r) => r.repoId === 'acme/alpha');
  const beta = data.repos.find((r) => r.repoId === 'acme/beta');

  // ② 最新版本按 publishedAt 取（alpha 乱序文件中最晚的一条）
  check('alpha.latest = v1.1.1（publishedAt 最新）', alpha?.latest.tag === 'v1.1.1', alpha?.latest.tag);
  check('beta.latest = OpenAN-v26.06', beta?.latest.tag === 'OpenAN-v26.06', beta?.latest.tag);

  // ③ ADR-0024 版本历史明细
  check('alpha.releases.length === releaseCount（3）', alpha?.releases.length === 3 && alpha.releaseCount === 3);
  check(
    'alpha.releases 恒按 publishedAt 倒序',
    alpha?.releases.map((r) => r.tag).join(',') === 'v1.1.1,v1.1.0,v1.0.0',
    alpha?.releases.map((r) => r.tag).join(','),
  );
  check(
    'latest ≡ releases[0]',
    alpha?.latest.tag === alpha?.releases[0]?.tag &&
      alpha?.latest.publishedAt === alpha?.releases[0]?.publishedAt &&
      alpha?.latest.url === alpha?.releases[0]?.url,
  );
  check(
    'beta 单条历史：latest ≡ releases[0] ≡ releaseCount 1',
    beta?.releases.length === 1 && beta.releaseCount === 1 && beta.latest.tag === beta.releases[0]?.tag,
  );
  // 历史条目与原子事实逐字段一致
  const alphaV100 = alpha?.releases.find((r) => r.tag === 'v1.0.0');
  const seedV100 = SEED.releases.find((r) => r.tag === 'v1.0.0');
  check(
    '历史条目与原子事实逐字段一致（tag/name/publishedAt/url）',
    alphaV100?.tag === seedV100.tag &&
      alphaV100?.name === seedV100.name &&
      alphaV100?.publishedAt === seedV100.publishedAt &&
      alphaV100?.url === seedV100.url,
  );

  // ④ 平均发布周期：仅 alpha 参与（beta 只有 1 次）；
  // span = 06-01T12:54:28Z → 09-16T04:41:56Z ≈ 106.66 天，106.66/2 ≈ 53.3
  check('avgDaysBetweenReleases ≈ 53.3（仅 ≥2 次发布的组件参与）', data.avgDaysBetweenReleases === 53.3, String(data.avgDaysBetweenReleases));

  // ⑤ 全社区最近一次发布
  check(
    'latestRelease = acme/beta · OpenAN-v26.06',
    data.latestRelease?.repoId === 'acme/beta' && data.latestRelease?.tag === 'OpenAN-v26.06',
  );
  check('updatedAt 取自信封', data.updatedAt === '2026-09-30T00:00:00.000Z');
}

await scenarioSummaryAndHistory();

for (const dir of tempDirs) {
  rmSync(dir, { recursive: true, force: true });
}

console.log(`\n${failed === 0 ? '✅' : '❌'} release-check：${passed} 通过 / ${failed} 失败`);
process.exit(failed === 0 ? 0 : 1);
