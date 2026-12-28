#!/usr/bin/env node
// 一把尺子：一次跑完本仓库所有必过门禁。
//
// 设计依据（docs/governance/team/协助者Agent守则.md §五 验证门槛 + 博客《从 Agent 信任到工程落地》§4 命令行工具准则）：
//   非交互、有超时、输出结构化（--json）、退出码语义明确、证据落固定目录、可重复执行。
//
// 用法：
//   node scripts/verify.mjs            必过门禁，人读摘要
//   node scripts/verify.mjs --json     机器读（JSON 一行）
//   node scripts/verify.mjs --app      追加 App 门禁（类型检查 + 单测 + 四把尺子）
//   node scripts/verify.mjs --full     全部门禁（含 App 与前端构建）
//   node scripts/verify.mjs --only=jest,web-lint
//   node scripts/verify.mjs --hook     Stop 钩子模式：只在有未提交改动时跑，按改动范围选门禁
//
// 门禁分组：core（默认必跑）｜ app（--app / --full，或 hook 检测到 app/ tokens/ shared/ 改动）｜ full（仅 --full）
// 新增门禁 = 在 STEPS 里加一项。这是「渐进式测试沉淀」的落点，见 docs/testing/渐进式测试沉淀机制.md
//
// 退出码：0 全过 ｜ 1 有门禁未过 ｜ 2 环境错误（缺依赖 / 超时）

import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const ARTIFACTS = path.join(ROOT, '.verify');
const STATE = path.join(ARTIFACTS, 'state.json');
const MAX_HOOK_ATTEMPTS = 3;

const args = process.argv.slice(2);
const flag = (name) => args.includes(`--${name}`);
const onlyArg = args.find((a) => a.startsWith('--only='));
const only = onlyArg ? new Set(onlyArg.slice('--only='.length).split(',').map((s) => s.trim()).filter(Boolean)) : null;

const FRONTEND = path.join(ROOT, 'frontend');
const APP = path.join(ROOT, 'app');

/** 门禁清单。group 决定何时跑：core 默认必跑；app 见 --app；full 只在 --full。 */
const STEPS = [
  {
    name: 'doc-links',
    why: 'docs/ 与根目录 Markdown 没有断链（LS-017）',
    command: [process.execPath, ['scripts/check-doc-links.mjs']],
    cwd: ROOT,
    timeoutMs: 60_000,
    group: 'core',
    docs: true,
  },
  {
    name: 'lessons',
    why: '教训登记册格式合规、守护物路径存在',
    command: [process.execPath, ['scripts/check-lessons.mjs']],
    cwd: ROOT,
    timeoutMs: 60_000,
    group: 'core',
    docs: true,
  },
  {
    name: 'routes-cjs',
    why: '路由文件必须是 CommonJS',
    command: [process.execPath, ['scripts/check-commonjs-routes.js']],
    cwd: ROOT,
    timeoutMs: 120_000,
    group: 'core',
  },
  {
    name: 'server-load',
    why: 'server.js 能加载（路由/中间件无语法或依赖错误）',
    command: [process.execPath, ['scripts/check-server-load.js']],
    cwd: ROOT,
    timeoutMs: 240_000,
    group: 'core',
  },
  {
    name: 'jest',
    why: '__tests__ 全绿',
    command: [process.execPath, ['--experimental-vm-modules', 'node_modules/jest/bin/jest.js', '--silent']],
    cwd: ROOT,
    timeoutMs: 900_000,
    group: 'core',
  },
  {
    name: 'web-lint',
    why: '前端 eslint 通过',
    command: [process.execPath, [path.join(FRONTEND, 'node_modules', 'eslint', 'bin', 'eslint.js'), '.']],
    cwd: FRONTEND,
    timeoutMs: 300_000,
    group: 'core',
  },
  {
    name: 'app-typecheck',
    why: 'App TypeScript 类型检查',
    command: [process.execPath, [path.join(APP, 'node_modules', 'typescript', 'bin', 'tsc'), '--noEmit']],
    cwd: APP,
    timeoutMs: 300_000,
    group: 'app',
  },
  {
    name: 'app-jest',
    why: 'App 单测全绿',
    command: [process.execPath, [path.join(APP, 'node_modules', 'jest', 'bin', 'jest.js'), '--ci', '--silent']],
    cwd: APP,
    timeoutMs: 900_000,
    group: 'app',
  },
  {
    name: 'app-rulers',
    why: 'App 四把尺子：设计债 / 对比度 / 品牌色阶 / 令牌自校验',
    command: [process.execPath, ['scripts/run-rulers.mjs']],
    cwd: ROOT,
    timeoutMs: 120_000,
    group: 'app',
  },
  {
    name: 'web-build',
    why: '前端能构建',
    command: [process.execPath, [path.join(FRONTEND, 'node_modules', 'vite', 'bin', 'vite.js'), 'build']],
    cwd: FRONTEND,
    timeoutMs: 600_000,
    group: 'full',
  },
];

function gitChangedPaths() {
  const run = (argv) => {
    const r = spawnSync('git', argv, { cwd: ROOT, encoding: 'utf8', shell: false });
    return r.status === 0 ? r.stdout : '';
  };
  const porcelain = run(['status', '--porcelain=v1']);
  return porcelain
    .split(/\r?\n/)
    .filter(Boolean)
    .map((line) => line.slice(3).trim())
    .filter((p) => p && !p.startsWith('.verify/'));
}

/** 指纹只覆盖会影响门禁结果的输入：被改动的路径 + 工作区内容摘要。 */
function fingerprint(changed) {
  const hash = createHash('sha1');
  hash.update(changed.slice().sort().join('\n'));
  for (const rel of changed.slice().sort()) {
    const abs = path.join(ROOT, rel);
    try {
      const st = fs.statSync(abs);
      hash.update(`${rel}:${st.size}:${st.mtimeMs}`);
    } catch {
      hash.update(`${rel}:missing`);
    }
  }
  return hash.digest('hex').slice(0, 16);
}

const isDoc = (p) => /\.md$/i.test(p) || p.startsWith('docs/');
const touchesApp = (changed) => changed.some((p) => p.startsWith('app/') || p.startsWith('tokens/') || p.startsWith('shared/'));

function relevant(changed) {
  return changed.some(
    (p) =>
      isDoc(p) ||
      /\.(c|m)?[jt]sx?$/.test(p) ||
      /\.json$/.test(p) ||
      p.startsWith('__tests__/') ||
      p.startsWith('frontend/src/') ||
      p.startsWith('shared/') ||
      p.startsWith('routes/') ||
      p.startsWith('middleware/') ||
      p.startsWith('services/') ||
      p.startsWith('scripts/'),
  );
}

function readState() {
  try {
    return JSON.parse(fs.readFileSync(STATE, 'utf8'));
  } catch {
    return {};
  }
}

function writeState(state) {
  fs.mkdirSync(ARTIFACTS, { recursive: true });
  fs.writeFileSync(STATE, JSON.stringify(state, null, 2));
}

function runStep(step) {
  const started = Date.now();
  const [cmd, argv] = step.command;
  const result = spawnSync(cmd, argv, {
    cwd: step.cwd,
    encoding: 'utf8',
    shell: false,
    timeout: step.timeoutMs,
    env: { ...process.env, FORCE_COLOR: '0', CI: '1' },
  });
  const elapsedMs = Date.now() - started;
  const timedOut = result.error && result.error.code === 'ETIMEDOUT';
  const envError = Boolean(result.error) && !timedOut;
  const code = typeof result.status === 'number' ? result.status : timedOut ? 124 : 2;
  const tail = (text, n) => {
    const lines = String(text ?? '').trimEnd().split(/\r?\n/);
    return lines.slice(Math.max(0, lines.length - n)).join('\n');
  };
  return {
    name: step.name,
    why: step.why,
    code,
    elapsedMs,
    ok: code === 0,
    timedOut: Boolean(timedOut),
    envError,
    stdoutTail: tail(result.stdout, 12),
    stderrTail: tail(result.stderr, 12),
  };
}

function summarize(results) {
  const failed = results.filter((r) => !r.ok);
  const lines = results.map((r) => `${r.ok ? 'PASS' : 'FAIL'}  ${r.name.padEnd(14)} ${(r.elapsedMs / 1000).toFixed(1)}s  ${r.ok ? '' : `exit=${r.code}${r.timedOut ? ' (timeout)' : ''}`}`);
  if (failed.length === 0) return lines.join('\n');
  return [
    lines.join('\n'),
    '',
    ...failed.map((r) => [`--- ${r.name} (${r.why}) exit=${r.code} ---`, r.stdoutTail, r.stderrTail].filter(Boolean).join('\n')),
  ].join('\n');
}

const changed = gitChangedPaths();
const dirty = relevant(changed);
const print = (payload) => {
  if (flag('json') || flag('hook')) console.log(JSON.stringify(payload));
  else {
    console.log(summarize(payload.results ?? []));
    if (!flag('json') && payload.artifacts) console.log(`\n证据: ${path.relative(ROOT, payload.artifacts)}`);
  }
};

// ---------------------------------------------------------------- hook 模式
if (flag('hook')) {
  // 钩子配置是进程级的：别的项目里工作时直接放行，不改写本仓库状态。
  let payloadCwd = '';
  if (!process.stdin.isTTY) {
    try {
      const raw = fs.readFileSync(0, 'utf8').trim();
      if (raw.startsWith('{')) payloadCwd = String(JSON.parse(raw).cwd ?? '');
    } catch {
      // 没有 payload 就按本仓库处理
    }
  }
  if (payloadCwd && !path.resolve(payloadCwd).toLowerCase().startsWith(ROOT.toLowerCase())) {
    process.exit(0);
  }
  const fp = fingerprint(changed);
  const state = readState();
  if (!dirty) {
    print({ ok: true, skipped: 'no relevant changes', fingerprint: fp });
    process.exit(0);
  }
  if (state.passingFingerprint === fp) {
    print({ ok: true, skipped: 'already verified this exact working tree', fingerprint: fp });
    process.exit(0);
  }
  const attempts = state.failingFingerprint === fp ? (state.attempts ?? 0) + 1 : 1;
  // 只改了文档 → 只跑文档门禁；动了 app/ tokens/ shared/ → 追加 App 门禁
  const docsOnly = changed.every(isDoc);
  const wanted = STEPS.filter((s) => (docsOnly ? s.docs : s.group === 'core' || (s.group === 'app' && touchesApp(changed))));
  const runnable = wanted.filter((s) => fs.existsSync(path.join(s.cwd, 'node_modules')) || s.cwd === ROOT);
  const results = runnable.map(runStep);
  const ok = results.every((r) => r.ok);
  // hook 模式也落证据，方便事后复核"当时到底哪道门挂了"
  try {
    fs.mkdirSync(path.join(ARTIFACTS, 'history'), { recursive: true });
    fs.writeFileSync(
      path.join(ARTIFACTS, 'latest.json'),
      JSON.stringify({ mode: 'hook', ok, fingerprint: fp, at: new Date().toISOString(), results }, null, 2),
    );
  } catch {
    // 证据写不进不影响判定
  }
  if (ok) {
    writeState({ passingFingerprint: fp, attempts: 0, at: new Date().toISOString() });
    print({ ok: true, results, fingerprint: fp });
    process.exit(0);
  }
  writeState({ failingFingerprint: fp, attempts, at: new Date().toISOString() });
  const reason = `verify 未过（第 ${attempts}/${MAX_HOOK_ATTEMPTS} 次）：${results.filter((r) => !r.ok).map((r) => `${r.name} exit=${r.code}`).join(', ')}。先跑 \`node scripts/verify.mjs\` 看完整输出并修好，再收尾。`;
  if (attempts >= MAX_HOOK_ATTEMPTS) {
    console.error(`[verify] 连续 ${attempts} 次未过，停止强制继续以免死循环。请人工介入。`);
    print({ ok: false, exhausted: true, reason, results, fingerprint: fp });
    process.exit(0);
  }
  console.log(JSON.stringify({ decision: 'block', reason }));
  process.exit(0);
}

// -------------------------------------------------------------- 普通模式
const selected = STEPS.filter((s) => {
  if (only) return only.has(s.name);
  if (flag('full')) return true;
  return s.group === 'core' || (s.group === 'app' && flag('app'));
});
if (selected.length === 0) {
  console.error(`没有匹配的门禁。可选: ${STEPS.map((s) => s.name).join(', ')}`);
  process.exit(2);
}

const needsNodeModules = selected.filter((s) => !s.docs);
const missing = [...new Set(needsNodeModules.map((s) => s.cwd))].filter((dir) => !fs.existsSync(path.join(dir, 'node_modules')));
if (missing.length) {
  for (const dir of missing) {
    console.error(`[verify] 环境错误：${path.relative(ROOT, dir) || '.'}/node_modules 不存在，先在该目录 npm ci`);
  }
  process.exit(2);
}

const startedAt = new Date();
const results = selected.map(runStep);
const ok = results.every((r) => r.ok);
const envError = results.some((r) => r.envError || r.timedOut);

fs.mkdirSync(path.join(ARTIFACTS, 'history'), { recursive: true });
const stamp = startedAt.toISOString().replace(/[:.]/g, '-');
const artifactPath = path.join(ARTIFACTS, 'history', `${stamp}.json`);
const payload = {
  ok,
  exitCode: ok ? 0 : envError ? 2 : 1,
  startedAt: startedAt.toISOString(),
  elapsedMs: results.reduce((sum, r) => sum + r.elapsedMs, 0),
  changedFiles: changed.length,
  fingerprint: fingerprint(changed),
  results,
};
fs.writeFileSync(artifactPath, JSON.stringify(payload, null, 2));
fs.writeFileSync(path.join(ARTIFACTS, 'latest.json'), JSON.stringify(payload, null, 2));
if (ok) writeState({ passingFingerprint: payload.fingerprint, attempts: 0, at: new Date().toISOString() });

print({ ...payload, artifacts: artifactPath });
process.exit(payload.exitCode);
