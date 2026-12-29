#!/usr/bin/env node
/**
 * 代码行数静态快照采集（docs/13-code-lines-metric.md）。
 *
 * 口径：
 *   totalLines = nonTestLines + testLines
 *   - 物理行：空行、注释行计入；最后一行无换行符也计 1 行；
 *   - 排除锁文件、> `--json-max-kb` 的 JSON 生成数据、依赖/构建目录、二进制；
 *   - 测试行只统计 `test/`、`tests/` 目录下的**代码语言**文件
 *     （shell e2e、fixtures、README 等不计入任何一列）；
 *   - **组织归属**：对同一批文件跑 `git blame -w -C -C --line-porcelain`，
 *     把当前每一行归属到最后修改者，落盘为每仓库 `authors[]`
 *     （只存 login / githubId / 邮箱域名 / 匿名 key，**不落完整邮箱**），
 *     由读时派生映射到 person → org（`Σ组织 + unattributed ≡ 总行数`）。
 *
 * **增量**（默认）：维护每仓库的 bare mirror + 逐文件归属缓存
 * （`data/.code-lines-cache.json`），每次只对**上次快照到本次快照之间变化的文件**重跑 blame，
 * 其余文件直接复用缓存 ⇒ 日常刷新是秒级，可以挂到 GitHub 6 小时采集后面。
 * 触发全量重算的情况：缓存缺失 / 口径参数变了（rulesHash 变）/ 上次 commit 不是本次的祖先（历史被改写）/ `--full`。
 *
 * 用法（在仓库根目录 / apps/api 下均可）：
 *   node scripts/collect-code-lines.mjs
 *   node scripts/collect-code-lines.mjs --at=2026-12-29T23:59:59Z
 *   node scripts/collect-code-lines.mjs --head                # 跳过 API，直接取各仓库 HEAD
 *   node scripts/collect-code-lines.mjs --full                # 强制全量重算（丢弃缓存）
 *   node scripts/collect-code-lines.mjs --no-blame            # 只算仓库行数（tarball 快路径，不做归属）
 *   node scripts/collect-code-lines.mjs --mirror-dir=/var/cache/openan/code-lines
 *   node scripts/collect-code-lines.mjs --source-dir=D:/tmp/openan-src --no-blame
 */
import { execFile, execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import { dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { gunzipSync } from 'node:zlib';

const execFileAsync = promisify(execFile);

const API = 'https://api.github.com';
const CODELOAD = 'https://codeload.github.com';
/** v2：新增每仓库 `authors[]`（blame 归属），旧文件结构不兼容 */
const SCHEMA_VERSION = 2;
const BLAME_FLAGS = ['-w', '-C', '-C'];

const EXCLUDED_DIRS = new Set([
  '.git',
  'node_modules',
  'dist',
  'build',
  'coverage',
  '.venv',
  'venv',
  'vendor',
  'third_party',
  '.next',
  '.nuxt',
  '.cache',
  '__pycache__',
  '.idea',
  '.vscode',
]);

/** 二进制 / 媒体：不读内容，直接跳过 */
const BINARY_EXTS = new Set([
  'png', 'jpg', 'jpeg', 'gif', 'svg', 'ico', 'webp', 'bmp', 'tiff',
  'woff', 'woff2', 'ttf', 'eot', 'otf',
  'pdf', 'zip', 'gz', 'tgz', 'tar', 'jar', 'whl', 'so', 'dll', 'exe', 'class', 'bin',
  'mp4', 'mp3', 'wav', 'ogg', 'webm',
]);

/**
 * 锁文件恒不计入。
 *
 * JSON 由 `--json-max-kb` 控制：
 * - `0` = 全部 JSON 不计；
 * - `>0`（默认 100）= 只排除**大于该体积**的 JSON（生成数据集），小配置 JSON 照常计入。
 *
 * 刻意**不**排除 `.map` / `.min.js` / `.snap`：参考表把它们也当作文本行计入了。
 */
const ALWAYS_EXCLUDED_EXTS = new Set(['lock']);

/** 测试目录里只统计这些代码语言；shell / 配置 / 文档一律不计入任何一列 */
const TEST_CODE_EXTS = new Set([
  'py', 'java', 'js', 'jsx', 'ts', 'tsx', 'vue', 'go', 'rs',
  'c', 'h', 'cc', 'cpp', 'hpp', 'cs', 'kt', 'kts', 'scala',
  'rb', 'php', 'swift', 'm', 'sql', 'lua', 'dart', 'pl', 'r',
]);

function parseArgs(argv) {
  const args = {
    at: new Date().toISOString(),
    repos: [],
    sourceDir: null,
    out: null,
    mirrorDir: null,
    cacheFile: null,
    token: process.env.GITHUB_TOKEN || '',
    noResolve: false,
    jsonMaxKb: 100,
    blame: true,
    full: false,
    jobs: 8,
    head: false,
  };
  for (const raw of argv.slice(2)) {
    if (raw === '--no-resolve') {
      args.noResolve = true;
      continue;
    }
    if (raw === '--no-blame') {
      args.blame = false;
      continue;
    }
    if (raw === '--head') {
      args.head = true;
      continue;
    }
    if (raw === '--full') {
      args.full = true;
      continue;
    }
    const [key, ...rest] = raw.replace(/^--/, '').split('=');
    const value = rest.join('=');
    if (key === 'at') args.at = value;
    else if (key === 'repos') args.repos = value.split(',').map((s) => s.trim()).filter(Boolean);
    else if (key === 'source-dir') args.sourceDir = value;
    else if (key === 'out') args.out = value;
    else if (key === 'mirror-dir') args.mirrorDir = value;
    else if (key === 'cache-file') args.cacheFile = value;
    else if (key === 'token') args.token = value;
    else if (key === 'json-max-kb') args.jsonMaxKb = Number(value);
    else if (key === 'jobs') args.jobs = Math.max(1, Number(value) || 1);
    else throw new Error(`未知参数：${raw}`);
  }
  if (Number.isNaN(Date.parse(args.at))) {
    throw new Error(`--at 不是合法 ISO 时刻：${args.at}`);
  }
  return args;
}

/** 仓库根目录：脚本在 apps/api/scripts/，向上三层即仓库根 */
const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const DATA_DIR = process.env.DATA_DIR ? resolve(process.env.DATA_DIR) : join(REPO_ROOT, 'data');

function readReposFromReleases() {
  const file = join(DATA_DIR, 'github-releases.json');
  if (!existsSync(file)) {
    throw new Error(
      `找不到 ${file}；请用 --repos=owner/repo,... 指定仓库，或先运行 collect:github:full`,
    );
  }
  const envelope = JSON.parse(readFileSync(file, 'utf8'));
  const repositories = envelope?.data?.repositories;
  if (!Array.isArray(repositories) || repositories.length === 0) {
    throw new Error(`${file} 的 data.repositories 为空`);
  }
  return repositories;
}

/** 口径参数指纹：变了就不能复用逐文件缓存（否则旧口径的行会被带进新结果） */
function computeRulesHash(jsonMaxKb) {
  const payload = JSON.stringify({
    excludedDirs: [...EXCLUDED_DIRS].sort(),
    binaryExts: [...BINARY_EXTS].sort(),
    alwaysExcludedExts: [...ALWAYS_EXCLUDED_EXTS].sort(),
    testCodeExts: [...TEST_CODE_EXTS].sort(),
    jsonMaxKb,
    blameFlags: BLAME_FLAGS,
  });
  return createHash('sha1').update(payload).digest('hex').slice(0, 16);
}

async function fetchWithRetry(url, headers, attempts = 3) {
  let lastError;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      return await fetch(url, { headers });
    } catch (error) {
      lastError = error;
      if (attempt < attempts) {
        await new Promise((resolve) => setTimeout(resolve, 1500 * attempt));
      }
    }
  }
  throw lastError;
}

async function githubJson(path, token) {
  const headers = {
    accept: 'application/vnd.github+json',
    'user-agent': 'openan-operation-insights-code-lines',
  };
  if (token) headers.authorization = `Bearer ${token}`;

  let response = await fetchWithRetry(`${API}${path}`, headers);

  // 环境里的 GITHUB_TOKEN 可能是过期 / 占位值：401 时回退匿名请求（公开仓库足够）
  if (response.status === 401 && token) {
    console.warn('[code-lines] GITHUB_TOKEN 无效（HTTP 401），回退匿名请求');
    response = await fetchWithRetry(`${API}${path}`, {
      accept: headers.accept,
      'user-agent': headers['user-agent'],
    });
  }

  if (!response.ok) {
    const body = await response.text();
    throw new Error(`GitHub API ${path} 失败：HTTP ${response.status} ${body.slice(0, 200)}`);
  }
  return response.json();
}

/** 用 git 协议取默认分支 HEAD（不占 GitHub API 配额） */
function resolveHeadByGit(repo) {
  const output = execFileSync('git', ['ls-remote', `https://github.com/${repo}.git`, 'HEAD'], {
    encoding: 'utf8',
  });
  const sha = output.trim().split(/\s+/)[0];
  if (!sha) throw new Error(`${repo} 无法通过 git ls-remote 解析 HEAD`);
  return sha;
}

/**
 * 解析 `at` 之前默认分支的最后一个 commit；同一天重跑结果稳定。
 * `forceHead` = 跳过 API（配额耗尽 / 需要与 HEAD 一致时用），直接取当前 HEAD。
 */
async function resolveCommit(repo, at, token, { forceHead = false } = {}) {
  if (forceHead) return resolveHeadByGit(repo);
  try {
    const commits = await githubJson(
      `/repos/${repo}/commits?until=${encodeURIComponent(at)}&per_page=1`,
      token,
    );
    const sha = Array.isArray(commits) ? commits[0]?.sha : null;
    if (!sha) throw new Error(`${repo} 在 ${at} 之前没有 commit`);
    return sha;
  } catch (error) {
    // 匿名 API 有 60 次/小时配额；耗尽时回退 git 协议取默认分支 HEAD
    console.warn(`[code-lines] ${repo} API 解析 commit 失败（${error.message}），回退 git ls-remote`);
    return resolveHeadByGit(repo);
  }
}

/**
 * 下载 tar.gz 并**在 Node 内解压**（不依赖系统 `tar`）。
 *
 * 为什么不走 `tar` 命令：Windows 的 bsdtar 对非 ASCII 文件名会报
 * `Invalid empty pathname`，把中文文档整片丢掉——统计口径会因此在两台机器上不一致。
 */
async function downloadAndExtract(repo, sha, destination) {
  const url = `${CODELOAD}/${repo}/tar.gz/${sha}`;
  const response = await fetchWithRetry(url, {
    'user-agent': 'openan-operation-insights-code-lines',
  });
  if (!response.ok) {
    throw new Error(`下载 ${url} 失败：HTTP ${response.status}`);
  }
  const compressed = Buffer.from(await response.arrayBuffer());
  extractTar(gunzipSync(compressed), destination);
}

function readTarString(buffer, start, length) {
  const slice = buffer.subarray(start, start + length);
  const end = slice.indexOf(0);
  return (end === -1 ? slice : slice.subarray(0, end)).toString('utf8');
}

/** 极简 tar 读取器：只取普通文件，跳过顶层目录段（等价 `--strip-components=1`） */
function extractTar(tar, destination) {
  let offset = 0;
  let overrideName = null;

  while (offset + 512 <= tar.length) {
    const header = tar.subarray(offset, offset + 512);
    let isEmpty = true;
    for (let i = 0; i < 512; i += 1) {
      if (header[i] !== 0) {
        isEmpty = false;
        break;
      }
    }
    if (isEmpty) break;

    const name = readTarString(header, 0, 100);
    const prefix = readTarString(header, 345, 155);
    const size = Number.parseInt(readTarString(header, 124, 12).trim() || '0', 8) || 0;
    const type = String.fromCharCode(header[156]);
    const dataStart = offset + 512;
    const dataEnd = dataStart + size;
    const data = tar.subarray(dataStart, dataEnd);

    if (type === 'x' || type === 'g') {
      // pax 扩展头：`path=` 覆盖下一条目的文件名
      const text = data.toString('utf8');
      const match = /\d+ path=([^\n]+)\n/.exec(text);
      overrideName = match ? match[1] : null;
    } else if (type === 'L') {
      overrideName = data.toString('utf8').replace(/\0+$/, '');
    } else {
      const rawName = overrideName ?? (prefix ? `${prefix}/${name}` : name);
      overrideName = null;
      const relative = rawName.split('/').slice(1).join('/');
      if ((type === '0' || type === '\0') && relative && !relative.split('/').includes('..')) {
        const target = join(destination, relative);
        mkdirSync(dirname(target), { recursive: true });
        writeFileSync(target, data);
      }
    }

    offset = dataEnd + ((512 - (size % 512)) % 512);
  }
}

function countLines(buffer) {
  let lines = 0;
  for (let i = 0; i < buffer.length; i += 1) {
    if (buffer[i] === 0x0a) lines += 1;
  }
  if (buffer.length > 0 && buffer[buffer.length - 1] !== 0x0a) lines += 1;
  return lines;
}

function isTestPath(relativePath) {
  const segments = relativePath.split(/[\\/]/).map((s) => s.toLowerCase());
  return segments.includes('test') || segments.includes('tests');
}

/**
 * 判断一个文件是否进入统计范围。
 * `sizeBytes` 用于 JSON 体积阈值（blame 模式下来自 `git ls-tree -l`，快路径来自 `stat`）。
 */
function shouldCount(relativePath, sizeBytes, jsonMaxKb) {
  const segments = relativePath.split(/[\\/]/);
  for (const segment of segments.slice(0, -1)) {
    if (EXCLUDED_DIRS.has(segment.toLowerCase())) return { counted: false };
  }
  const name = segments[segments.length - 1];
  const ext = extname(name).slice(1).toLowerCase();

  if (BINARY_EXTS.has(ext)) return { counted: false };
  if (ALWAYS_EXCLUDED_EXTS.has(ext)) return { counted: false };
  if (ext === 'json') {
    if (jsonMaxKb <= 0) return { counted: false };
    if (sizeBytes > jsonMaxKb * 1024) return { counted: false };
  }

  const test = isTestPath(relativePath);
  // 测试目录只统计代码语言；shell e2e / fixtures / README 不进任何一列
  if (test && !TEST_CODE_EXTS.has(ext)) return { counted: false };

  return { counted: true, test };
}

/** 并发池：保持输出顺序，限制同时运行的 git 进程数 */
async function mapPool(items, jobs, worker) {
  const results = new Array(items.length);
  let index = 0;
  async function run() {
    while (index < items.length) {
      const current = index;
      index += 1;
      results[current] = await worker(items[current], current);
    }
  }
  await Promise.all(Array.from({ length: Math.min(jobs, items.length) }, run));
  return results;
}

/** 单文件 blame：返回 { lines, authors: Map<email, lines> } */
async function blameFile(repoDir, commit, relativePath) {
  const { stdout } = await execFileAsync(
    'git',
    [
      '-C',
      repoDir,
      '-c',
      'core.quotepath=false',
      'blame',
      ...BLAME_FLAGS,
      '--line-porcelain',
      commit,
      '--',
      relativePath,
    ],
    { maxBuffer: 256 * 1024 * 1024, encoding: 'utf8' },
  );
  const authors = new Map();
  let lines = 0;
  for (const line of stdout.split('\n')) {
    if (!line.startsWith('author-mail ')) continue;
    const email = line.slice('author-mail '.length).trim().replace(/^<|>$/g, '');
    lines += 1;
    authors.set(email, (authors.get(email) ?? 0) + 1);
  }
  return { lines, authors };
}

/**
 * 读 blob 内容（**不走工作区文件系统**）。
 *
 * 为什么不用 `readFile(join(repoDir, path))`：Windows 下中文文件名在 checkout 后
 * 可能与 `git ls-tree` 给出的名字做不同归一化，`existsSync` 会漏文件（docs 仓库实测少 3 个文件）。
 */
async function readBlob(repoDir, commit, relativePath) {
  const { stdout } = await execFileAsync(
    'git',
    ['-C', repoDir, '-c', 'core.quotepath=false', 'cat-file', 'blob', `${commit}:${relativePath}`],
    { maxBuffer: 256 * 1024 * 1024, encoding: 'buffer' },
  );
  return stdout;
}

/** 把 blame 作者邮箱转成落盘条目（**不落完整邮箱**，只留 login / githubId / 域名 / 匿名 key） */
function toAuthorEntry(email, lines) {
  if (email === '__unresolved__') {
    return { authorKey: 'unresolved', login: null, githubId: null, emailDomain: null, lines };
  }
  const normalized = email.trim().toLowerCase();
  const authorKey = createHash('sha1').update(normalized).digest('hex').slice(0, 16);

  const withId = /^(\d+)\+([^@]+)@users\.noreply\.github\.com$/.exec(normalized);
  if (withId) {
    return { authorKey, login: withId[2], githubId: Number(withId[1]), emailDomain: null, lines };
  }
  const plain = /^([^@]+)@users\.noreply\.github\.com$/.exec(normalized);
  if (plain) {
    return { authorKey, login: plain[1], githubId: null, emailDomain: null, lines };
  }
  const domain = normalized.includes('@') ? normalized.split('@').slice(1).join('@') : null;
  return { authorKey, login: null, githubId: null, emailDomain: domain, lines };
}

/** 仓库维度统计（tarball / --source-dir 快路径，无 blame） */
async function countRepo(rootDir, { jsonMaxKb = 0 } = {}) {
  let nonTestLines = 0;
  let testLines = 0;
  let files = 0;

  async function walk(current) {
    const entries = await readdir(current, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.isSymbolicLink()) continue;
      if (entry.isDirectory()) {
        if (EXCLUDED_DIRS.has(entry.name.toLowerCase())) continue;
        await walk(join(current, entry.name));
        continue;
      }
      if (!entry.isFile()) continue;

      const absolute = join(current, entry.name);
      const relative = absolute.slice(rootDir.length + 1);
      const decision = shouldCount(relative, statSync(absolute).size, jsonMaxKb);
      if (!decision.counted) continue;

      const buffer = await readFile(absolute);
      if (buffer.subarray(0, 8192).includes(0)) continue;

      const lines = countLines(buffer);
      if (decision.test) testLines += lines;
      else nonTestLines += lines;
      files += 1;
    }
  }

  await walk(rootDir);
  return { nonTestLines, testLines, totalLines: nonTestLines + testLines, files };
}

// ── 增量：bare mirror + 逐文件归属缓存 ───────────────────────────────────────

function gitSync(repoDir, args, options = {}) {
  return execFileSync('git', ['-C', repoDir, '-c', 'core.quotepath=false', ...args], {
    encoding: 'utf8',
    maxBuffer: 256 * 1024 * 1024,
    ...options,
  });
}

/** 确保 bare mirror 存在并已 fetch 到最新 */
function ensureMirror(repo, mirrorRoot) {
  const dir = join(mirrorRoot, `${repo.replace('/', '__')}.git`);
  if (!existsSync(dir)) {
    mkdirSync(mirrorRoot, { recursive: true });
    execFileSync('git', ['clone', '--mirror', '--quiet', `https://github.com/${repo}.git`, dir], {
      stdio: 'inherit',
    });
    return { dir, cloned: true };
  }
  gitSync(dir, ['fetch', '--prune', '--quiet', 'origin'], { stdio: 'inherit' });
  return { dir, cloned: false };
}

function hasCommit(repoDir, commit) {
  try {
    gitSync(repoDir, ['cat-file', '-e', `${commit}^{commit}`], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

function isAncestor(repoDir, older, newer) {
  try {
    gitSync(repoDir, ['merge-base', '--is-ancestor', older, newer], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

/** `<old>..<new>` 之间变化的文件路径（含重命名后的新路径） */
function changedPaths(repoDir, older, newer) {
  const output = gitSync(repoDir, ['diff', '--name-only', '-M', older, newer]);
  return new Set(
    output
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean),
  );
}

/** 目标 commit 的全部 blob（路径 + 体积），用于判定统计范围 */
function listBlobs(repoDir, commit) {
  const output = gitSync(repoDir, ['ls-tree', '-r', '-l', commit]);
  const blobs = [];
  for (const line of output.split('\n')) {
    if (!line.trim()) continue;
    const tab = line.indexOf('\t');
    if (tab === -1) continue;
    const meta = line.slice(0, tab).split(/\s+/);
    if (meta[1] !== 'blob') continue;
    blobs.push({ path: line.slice(tab + 1), size: Number.parseInt(meta[3] ?? '0', 10) || 0 });
  }
  return blobs;
}

function loadCache(cacheFile) {
  if (!existsSync(cacheFile)) return { rulesHash: null, repos: {} };
  try {
    const parsed = JSON.parse(readFileSync(cacheFile, 'utf8'));
    return {
      rulesHash: typeof parsed.rulesHash === 'string' ? parsed.rulesHash : null,
      repos: parsed.repos && typeof parsed.repos === 'object' ? parsed.repos : {},
    };
  } catch {
    return { rulesHash: null, repos: {} };
  }
}

function saveCache(cacheFile, cache) {
  mkdirSync(dirname(cacheFile), { recursive: true });
  const tmp = `${cacheFile}.${process.pid}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(cache)}\n`, 'utf8');
  renameSync(tmp, cacheFile);
}

/**
 * 单仓库：增量 blame。
 * 返回 { counts: {nonTestLines,testLines,totalLines,files}, authors, commit, reused, blamed }。
 */
async function collectRepoIncremental(repo, args, { mirrorRoot, cache, rulesHash }) {
  const { dir: repoDir, cloned } = ensureMirror(repo, mirrorRoot);
  const commit = await resolveCommit(repo, args.at, args.token, { forceHead: args.head });
  if (!hasCommit(repoDir, commit)) {
    gitSync(repoDir, ['fetch', '--quiet', 'origin', commit], { stdio: 'inherit' });
  }

  // 统计范围每次都重新判定（文件存在性与体积以本次 commit 为准）
  const universe = new Map();
  for (const blob of listBlobs(repoDir, commit)) {
    const decision = shouldCount(blob.path, blob.size, args.jsonMaxKb);
    if (decision.counted) universe.set(blob.path, decision.test);
  }

  const cached = cache.repos[repo];
  const cacheUsable =
    !args.full &&
    cached &&
    cached.rulesHash === rulesHash &&
    typeof cached.commit === 'string' &&
    typeof cached.files === 'object' &&
    (cached.commit === commit || isAncestor(repoDir, cached.commit, commit));

  const files = new Map();
  let reused = 0;
  const toBlame = [];

  if (cacheUsable) {
    const changed = cached.commit === commit ? new Set() : changedPaths(repoDir, cached.commit, commit);
    for (const [path, test] of universe) {
      const entry = cached.files[path];
      if (entry && !changed.has(path)) {
        files.set(path, { test, lines: entry.lines, authors: entry.authors });
        reused += 1;
      } else {
        toBlame.push({ path, test });
      }
    }
  } else {
    for (const [path, test] of universe) toBlame.push({ path, test });
  }

  let mismatch = 0;
  await mapPool(toBlame, args.jobs, async (item) => {
    const buffer = await readBlob(repoDir, commit, item.path);
    if (buffer.subarray(0, 8192).includes(0)) return; // 二进制：不计入任何一列
    const physical = countLines(buffer);

    let authors;
    try {
      const blamed = await blameFile(repoDir, commit, item.path);
      if (blamed.lines === physical) {
        authors = blamed.authors;
      } else {
        // 行数对不上（极少见）：以物理行为准，整文件归 unresolved，保证 Σauthors ≡ total
        mismatch += 1;
        authors = new Map([['__unresolved__', physical]]);
      }
    } catch {
      mismatch += 1;
      authors = new Map([['__unresolved__', physical]]);
    }

    const authorMap = {};
    for (const [email, count] of authors) {
      const entry = toAuthorEntry(email, count);
      authorMap[entry.authorKey] = {
        login: entry.login,
        githubId: entry.githubId,
        emailDomain: entry.emailDomain,
        lines: entry.lines,
      };
    }
    files.set(item.path, { test: item.test, lines: physical, authors: authorMap });
  });

  // 聚合（Σauthors ≡ totalLines 在此成立：每个文件的 authors 行数合计 = 该文件 physical）
  let nonTestLines = 0;
  let testLines = 0;
  const authorTotals = new Map();
  for (const entry of files.values()) {
    if (entry.test) testLines += entry.lines;
    else nonTestLines += entry.lines;
    for (const [authorKey, author] of Object.entries(entry.authors)) {
      const current = authorTotals.get(authorKey) ?? {
        authorKey,
        login: author.login,
        githubId: author.githubId,
        emailDomain: author.emailDomain,
        lines: 0,
      };
      current.lines += author.lines;
      authorTotals.set(authorKey, current);
    }
  }

  const authors = [...authorTotals.values()].sort(
    (a, b) => b.lines - a.lines || a.authorKey.localeCompare(b.authorKey),
  );

  cache.repos[repo] = {
    commit,
    rulesHash,
    files: Object.fromEntries(files),
  };

  return {
    commit,
    reused,
    blamed: toBlame.length,
    mismatch,
    cloned,
    counts: {
      nonTestLines,
      testLines,
      totalLines: nonTestLines + testLines,
      files: files.size,
    },
    authors,
  };
}

async function main() {
  const args = parseArgs(process.argv);
  const repos = args.repos.length > 0 ? args.repos : readReposFromReleases();
  const outFile = args.out ? resolve(args.out) : join(DATA_DIR, 'code-lines.json');
  const cacheFile = args.cacheFile
    ? resolve(args.cacheFile)
    : join(DATA_DIR, '.code-lines-cache.json');
  const mirrorRoot = args.mirrorDir
    ? resolve(args.mirrorDir)
    : join(REPO_ROOT, '.cache', 'code-lines-mirrors');
  const useBlame = args.blame && !args.sourceDir;
  const rulesHash = computeRulesHash(args.jsonMaxKb);

  console.log(`[code-lines] 快照时间 ${args.at}，仓库 ${repos.length} 个`);
  console.log(`[code-lines] 输出 ${outFile}`);
  console.log(
    `[code-lines] 归属：${useBlame ? `git blame ${BLAME_FLAGS.join(' ')}（增量）` : '关闭（authors 记 unresolved）'}`,
  );
  if (useBlame) {
    console.log(`[code-lines] mirror ${mirrorRoot}`);
    console.log(`[code-lines] cache  ${cacheFile}（rulesHash=${rulesHash}）`);
  }

  const cache = useBlame ? loadCache(cacheFile) : { rulesHash: null, repos: {} };
  if (useBlame && cache.rulesHash && cache.rulesHash !== rulesHash) {
    console.log('[code-lines] 口径参数已变更 → 丢弃缓存，全量重算');
    cache.repos = {};
  }
  cache.rulesHash = rulesHash;

  const tempRoot = join(
    process.env.TEMP || process.env.TMP || '/tmp',
    `openan-code-lines-${process.pid}`,
  );
  mkdirSync(tempRoot, { recursive: true });

  const rows = [];
  let totalReused = 0;
  let totalBlamed = 0;

  try {
    for (const repo of repos) {
      const short = repo.split('/')[1] ?? repo;
      let commit = '';
      let counts;
      let authors;
      let note = '';

      if (args.sourceDir) {
        const sourceRoot = join(args.sourceDir, short);
        if (!existsSync(sourceRoot) || !statSync(sourceRoot).isDirectory()) {
          throw new Error(`--source-dir 下找不到 ${short}/（${sourceRoot}）`);
        }
        commit = args.noResolve
          ? 'unknown'
          : await resolveCommit(repo, args.at, args.token, { forceHead: args.head });
        const plain = await countRepo(sourceRoot, { jsonMaxKb: args.jsonMaxKb });
        counts = plain;
        authors = [
          { authorKey: 'unresolved', login: null, githubId: null, emailDomain: null, lines: plain.totalLines },
        ];
      } else if (useBlame) {
        const result = await collectRepoIncremental(repo, args, { mirrorRoot, cache, rulesHash });
        commit = result.commit;
        counts = result.counts;
        authors = result.authors;
        totalReused += result.reused;
        totalBlamed += result.blamed;
        note =
          `  复用文件 ${result.reused} / 重算 ${result.blamed}` +
          (result.cloned ? '（首次 clone）' : '') +
          (result.mismatch > 0 ? `  ⚠️ blame 行数不一致 ${result.mismatch}` : '');
      } else {
        commit = await resolveCommit(repo, args.at, args.token, { forceHead: args.head });
        const sourceRoot = join(tempRoot, `${short}-src`);
        mkdirSync(sourceRoot, { recursive: true });
        await downloadAndExtract(repo, commit, sourceRoot);
        const plain = await countRepo(sourceRoot, { jsonMaxKb: args.jsonMaxKb });
        counts = plain;
        authors = [
          { authorKey: 'unresolved', login: null, githubId: null, emailDomain: null, lines: plain.totalLines },
        ];
        rmSync(sourceRoot, { recursive: true, force: true });
      }

      rows.push({
        repoId: repo,
        commit,
        nonTestLines: counts.nonTestLines,
        testLines: counts.testLines,
        totalLines: counts.totalLines,
        files: counts.files,
        authors,
      });

      const authorLines = authors.reduce((sum, author) => sum + author.lines, 0);
      console.log(
        `[code-lines] ${repo}  commit=${commit.slice(0, 12)}  ` +
          `nonTest=${counts.nonTestLines}  test=${counts.testLines}  total=${counts.totalLines}  ` +
          `files=${counts.files}  authors=${authors.length}${note}`,
      );

      if (authorLines !== counts.totalLines) {
        throw new Error(
          `${repo} 作者行数合计 ${authorLines} ≠ 总行数 ${counts.totalLines}（blame 归属不完整，拒绝落盘）`,
        );
      }
    }
  } finally {
    rmSync(tempRoot, { recursive: true, force: true });
  }

  rows.sort((a, b) => b.totalLines - a.totalLines || a.repoId.localeCompare(b.repoId));

  const envelope = {
    schemaVersion: SCHEMA_VERSION,
    updatedAt: new Date().toISOString(),
    data: {
      snapshotAt: args.at,
      repos: rows,
    },
  };
  mkdirSync(dirname(outFile), { recursive: true });
  const tmpOut = `${outFile}.${process.pid}.tmp`;
  writeFileSync(tmpOut, `${JSON.stringify(envelope, null, 2)}\n`, 'utf8');
  renameSync(tmpOut, outFile);

  if (useBlame) saveCache(cacheFile, cache);

  const totals = rows.reduce(
    (acc, row) => {
      acc.nonTestLines += row.nonTestLines;
      acc.testLines += row.testLines;
      acc.totalLines += row.totalLines;
      return acc;
    },
    { nonTestLines: 0, testLines: 0, totalLines: 0 },
  );
  console.log(
    `[code-lines] 合计 nonTest=${totals.nonTestLines}  test=${totals.testLines}  total=${totals.totalLines}`,
  );
  if (useBlame) {
    console.log(`[code-lines] 本次重算文件 ${totalBlamed} / 复用缓存 ${totalReused}`);
  }
  console.log('[code-lines] done');
}

main().catch((error) => {
  console.error(`[code-lines] 失败：${error.message}`);
  process.exitCode = 1;
});