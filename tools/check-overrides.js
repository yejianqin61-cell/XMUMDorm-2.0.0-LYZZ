#!/usr/bin/env node
'use strict';

/**
 * overrides 长期维护检查器（2026-12-04 依赖漏洞修复后的配套工具）。
 *
 * 背景：三个工程用 `overrides` 把传递依赖强行抬到修复版本（根 4 项、app 12 项含 2 条嵌套）。
 * `overrides` 是**本仓库的显式取舍** —— 它会覆盖上游声明的版本范围，
 * 所以上游升级大版本时必须复查：覆盖是否还必要、是否已经和上游的新范围冲突。
 *
 * 这个脚本回答三个问题：
 *   1. 每条覆盖规则现在**实际管着哪些依赖边**、解析成了哪个版本？
 *   2. 有哪些依赖边**声明的范围不允许**这个版本？（= 强制覆盖，升级上游时最容易出事的地方）
 *   3. 三个工程的生产依赖 audit 是否仍然干净？
 *
 * ⛔ 判定模型（第一版曾算错，这里写清楚以免再错）：
 *   npm 的 `overrides` 作用在**依赖边**（谁 → 依赖什么）上，不是作用在「实例」上。
 *   同一个包可以有多份副本（`node_modules/ws`、`node_modules/expo/node_modules/ws`…），
 *   每条边按 **node_modules 向上查找**决定自己实际用哪一份；
 *   而哪条覆盖规则管这条边，取决于**边的发起方是否位于某个嵌套 scope 的子树里**（含它自己），
 *   嵌套规则优先于顶层规则，最内层的 scope 优先。
 *   因此「把某包所有副本 × 所有依赖方」做笛卡尔积会凭空造出冲突 —— 不要那样算。
 *
 * 用法：
 *   node tools/check-overrides.js              文本报告，并写入 docs/engineering/overrides-check-report.txt
 *   node tools/check-overrides.js --json       机器可读输出（不写报告文件）
 *   node tools/check-overrides.js --no-audit   离线时跳过 npm audit
 *   node tools/check-overrides.js --strict     moderate/low 漏洞或存在强制覆盖也返回 1
 * 退出码：0 = 无 high/critical；1 = 存在 high/critical（或 --strict 下不干净）；2 = 工具自身出错
 */

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const ARGS = process.argv.slice(2);
const AS_JSON = ARGS.includes('--json');
const NO_AUDIT = ARGS.includes('--no-audit');
const STRICT = ARGS.includes('--strict');

const PROJECTS = [
  { name: 'root', dir: ROOT },
  { name: 'app', dir: path.join(ROOT, 'app') },
  { name: 'frontend', dir: path.join(ROOT, 'frontend') },
];

const DEP_FIELDS = ['dependencies', 'optionalDependencies', 'peerDependencies', 'devDependencies'];

/** 借根工程的 semver；没有就退化成「无法判定」，绝不假装判定成功 */
let semver = null;
try {
  semver = require(path.join(ROOT, 'node_modules', 'semver'));
} catch {
  semver = null;
}

const lines = [];
const add = (s = '') => lines.push(s);

/* ------------------------------------------------------------------ */
/* overrides 解析                                                      */
/* ------------------------------------------------------------------ */
/** 支持 string / { child: range } / { ".": range, child: range } */
function flattenOverrides(overrides) {
  const out = [];
  for (const [key, value] of Object.entries(overrides || {})) {
    if (typeof value === 'string') {
      out.push({ name: key, range: value, scope: null });
      continue;
    }
    if (!value || typeof value !== 'object') continue;
    for (const [child, range] of Object.entries(value)) {
      if (child === '.') {
        if (typeof range === 'string') out.push({ name: key, range, scope: null });
        continue;
      }
      if (typeof range === 'string') out.push({ name: child, range, scope: key });
    }
  }
  return out;
}

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
  } catch {
    return null;
  }
}

/* ------------------------------------------------------------------ */
/* 锁文件里的 node_modules 解析                                         */
/* ------------------------------------------------------------------ */
/** 把 `node_modules/a/node_modules/@scope/b` 拆成由外到内的节点链（含自身） */
function nodeChain(pkgPath) {
  const out = [];
  if (!pkgPath) return out;
  const re = /node_modules\/((?:@[^/]+\/)?[^/]+)/g;
  let m;
  while ((m = re.exec(pkgPath))) {
    out.push({ name: m[1], path: pkgPath.slice(0, m.index + m[0].length) });
  }
  return out;
}

/** 从 depPath 出发按 node_modules 向上查找 name 实际解析到哪个副本 */
function resolveInstancePath(pkgs, depPath, name) {
  let base = depPath;
  for (;;) {
    const candidate = (base ? `${base}/` : '') + `node_modules/${name}`;
    if (pkgs[candidate]) return candidate;
    if (!base) return null;
    const idx = base.lastIndexOf('node_modules/');
    if (idx < 0) return null;
    base = base.slice(0, idx).replace(/\/$/, '');
  }
}

function satisfies(version, range) {
  if (!semver || !version) return null;
  if (semver.validRange(range) === null) return null;
  try {
    return semver.satisfies(version, range, { includePrerelease: true });
  } catch {
    return null;
  }
}

/** 解析版本相对声明范围的最低版本是否跨了破坏性版本（major 不同；0.x 下 minor 不同即破坏性） */
function crossesMajor(version, range) {
  if (!semver || !version) return false;
  try {
    const min = semver.minVersion(range);
    if (!min) return false;
    if (semver.major(version) !== semver.major(min.version)) return true;
    return semver.major(min.version) === 0 && semver.minor(version) !== semver.minor(min.version);
  } catch {
    return false;
  }
}

/** 找出所有声明了 name 的依赖边 */
function collectEdges(pkgs, name) {
  const edges = [];
  for (const [depPath, meta] of Object.entries(pkgs)) {
    for (const field of DEP_FIELDS) {
      const deps = meta && meta[field];
      if (deps && typeof deps[name] === 'string') {
        edges.push({
          fromPath: depPath,
          from: depPath || '(root)',
          field,
          range: deps[name],
        });
      }
    }
  }
  return edges;
}

/** 哪条覆盖规则管这条边：嵌套优先，且取最内层 scope */
function governingRule(rules, edge, name) {
  const chain = nodeChain(edge.fromPath);
  for (let i = chain.length - 1; i >= 0; i -= 1) {
    const scoped = rules.nested.get(chain[i].name);
    if (scoped && scoped.has(name)) {
      return { range: scoped.get(name), scope: chain[i].name, scopePath: chain[i].path };
    }
  }
  if (rules.top.has(name)) return { range: rules.top.get(name), scope: null, scopePath: null };
  return null;
}

function analyseProject(pkg, lock) {
  const pkgs = (lock && lock.packages) || {};
  const flat = flattenOverrides(pkg.overrides);
  const rules = { top: new Map(), nested: new Map() };
  for (const ov of flat) {
    if (ov.scope) {
      if (!rules.nested.has(ov.scope)) rules.nested.set(ov.scope, new Map());
      rules.nested.get(ov.scope).set(ov.name, ov.range);
    } else {
      rules.top.set(ov.name, ov.range);
    }
  }

  const ruleReports = flat.map((ov) => {
    const edges = collectEdges(pkgs, ov.name);
    const governed = [];
    for (const edge of edges) {
      const rule = governingRule(rules, edge, ov.name);
      if (!rule) continue;
      if ((rule.scope || null) !== (ov.scope || null)) continue;
      const resolvedPath = resolveInstancePath(pkgs, edge.fromPath, ov.name);
      const resolvedVersion = resolvedPath ? pkgs[resolvedPath].version : null;
      governed.push({
        ...edge,
        resolvedPath,
        resolvedVersion,
        declaredOk: resolvedVersion ? satisfies(resolvedVersion, edge.range) : null,
        ruleOk: resolvedVersion ? satisfies(resolvedVersion, ov.range) : null,
        crossMajor: resolvedVersion ? crossesMajor(resolvedVersion, edge.range) : false,
      });
    }

    const conflicts = governed.filter((e) => e.declaredOk === false);
    const ruleViolations = governed.filter((e) => e.ruleOk === false);
    const unresolved = governed.filter((e) => !e.resolvedVersion);
    const unknown = governed.filter((e) => e.declaredOk === null && e.resolvedVersion);

    return {
      name: ov.name,
      scope: ov.scope,
      range: ov.range,
      rangeValid: ov.range === '*' ? true : semver ? semver.validRange(ov.range) !== null : null,
      governedCount: governed.length,
      resolvedVersions: [...new Set(governed.map((e) => e.resolvedVersion).filter(Boolean))],
      edges: governed,
      conflicts,
      crossMajorConflicts: conflicts.filter((e) => e.crossMajor),
      ruleViolations,
      unresolved,
      unknown,
    };
  });

  // 没有任何边解析到的副本（孤儿副本）
  const usedPaths = new Set();
  for (const r of ruleReports) for (const e of r.edges) if (e.resolvedPath) usedPaths.add(e.resolvedPath);
  const orphans = [];
  for (const [pkgPath, meta] of Object.entries(pkgs)) {
    if (!pkgPath) continue;
    const chain = nodeChain(pkgPath);
    const self = chain[chain.length - 1];
    if (!self) continue;
    const governedNames = new Set(ruleReports.map((r) => r.name));
    if (!governedNames.has(self.name)) continue;
    if (usedPaths.has(pkgPath)) continue;
    orphans.push({ path: pkgPath, version: meta && meta.version });
  }

  return { rules: ruleReports, orphans };
}

/* ------------------------------------------------------------------ */
/* npm audit --omit=dev --json                                         */
/* ------------------------------------------------------------------ */
function runAudit(dir) {
  const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';
  const res = spawnSync(npmCmd, ['audit', '--omit=dev', '--json'], {
    cwd: dir,
    encoding: 'utf8',
    // Node 18.20+/20.12+ 起在 Windows 上不经 shell 启动 .cmd 会直接 EINVAL
    shell: process.platform === 'win32',
    timeout: 180000,
    maxBuffer: 32 * 1024 * 1024,
  });
  if (res.error) return { ok: false, error: String(res.error.message || res.error) };
  const raw = String(res.stdout || '').replace(/^\uFEFF/, '').trim();
  if (!raw) return { ok: false, error: (res.stderr || '').trim().split('\n')[0] || 'audit 无输出' };
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { ok: false, error: 'audit 输出不是合法 JSON' };
  }
  const v = (parsed.metadata && parsed.metadata.vulnerabilities) || {};
  return {
    ok: true,
    counts: {
      info: v.info || 0,
      low: v.low || 0,
      moderate: v.moderate || 0,
      high: v.high || 0,
      critical: v.critical || 0,
      total: v.total || 0,
    },
  };
}

/* ------------------------------------------------------------------ */
/* 主流程                                                              */
/* ------------------------------------------------------------------ */
const result = { semverAvailable: !!semver, projects: [] };
let exitCode = 0;

for (const project of PROJECTS) {
  const pkg = readJson(path.join(project.dir, 'package.json'));
  const lock = readJson(path.join(project.dir, 'package-lock.json'));

  if (!pkg) {
    result.projects.push({ name: project.name, error: `读不到 ${project.dir}\\package.json` });
    exitCode = 2;
    continue;
  }

  const { rules, orphans } = analyseProject(pkg, lock);
  const audit = NO_AUDIT ? { ok: false, skipped: true } : runAudit(project.dir);

  result.projects.push({
    name: project.name,
    dir: path.relative(ROOT, project.dir) || '.',
    lockPresent: !!lock,
    overrideCount: rules.length,
    overrides: rules,
    orphans,
    audit,
  });

  if (audit.ok && (audit.counts.high > 0 || audit.counts.critical > 0)) exitCode = 1;
  if (STRICT && audit.ok && audit.counts.total > 0) exitCode = 1;
  if (STRICT && rules.some((r) => r.conflicts.length > 0)) exitCode = 1;
}

if (AS_JSON) {
  console.log(JSON.stringify(result, null, 2));
  process.exit(exitCode);
}

/* ------------------------------ 文本报告 ------------------------------ */
add('overrides 长期维护检查报告');
add(`生成时间：${new Date().toISOString()}`);
add(`semver：${result.semverAvailable ? '可用（可判定范围冲突）' : '不可用（范围冲突一律标为「无法判定」）'}`);
add('判定模型：按依赖边（谁 → 依赖什么）判定；嵌套覆盖优先于顶层覆盖，最内层 scope 优先');
add('');

let totalRules = 0;
let totalConflicts = 0;
let totalCrossMajor = 0;
let totalDeadRules = 0;

for (const p of result.projects) {
  add(`=== ${p.name}（${p.dir}） ===`);
  if (p.error) {
    add(`  [ERROR] ${p.error}`);
    add('');
    continue;
  }
  if (!p.lockPresent) add('  [WARN] 没有 package-lock.json，无法解析实际版本');

  if (p.overrideCount === 0) {
    add('  overrides：无');
  } else {
    add(`  overrides：${p.overrideCount} 条规则`);
    for (const r of p.overrides) {
      totalRules += 1;
      const title = r.scope ? `${r.scope} → ${r.name}` : `${r.name}（顶层）`;
      add(`  · ${title}  覆盖范围 ${r.range}`);

      if (r.rangeValid === false) add(`      [WARN] 覆盖范围 ${r.range} 不是合法 semver 范围`);

      if (r.governedCount === 0) {
        totalDeadRules += 1;
        add('      [WARN] 这条覆盖当前没有管到任何依赖边 —— 可能已失效（上游改了依赖，或包已不存在）');
        continue;
      }

      add(`      管到 ${r.governedCount} 条边，解析版本：${r.resolvedVersions.join(', ') || '(未解析)'}`);

      for (const e of r.edges) {
        const tag = e.declaredOk === false ? '强制覆盖' : e.declaredOk === null ? '无法判定' : 'OK';
        const cross = e.declaredOk === false && e.crossMajor ? '，跨破坏性版本' : '';
        const where = e.resolvedPath ? ` → ${e.resolvedPath}` : ' → (未解析)';
        add(
          `        [${tag}${cross}] ${e.from}（${e.field}）声明 ${e.range}，实际 ${e.resolvedVersion || '无'}${where}`
        );
      }

      if (r.conflicts.length > 0) {
        totalConflicts += r.conflicts.length;
        totalCrossMajor += r.crossMajorConflicts.length;
        add(`      [WARN] 强制覆盖 ${r.conflicts.length} 条边（其中跨破坏性版本 ${r.crossMajorConflicts.length} 条）`);
        add('             → 升级这些上游大版本时必须复查：上游是否已放开范围、覆盖是否还能删掉');
      } else if (r.unknown.length === 0) {
        add('      [INFO] 所有边的声明范围都已允许当前版本：覆盖技术上可移除');
        add('             ⚠ 但移除后 npm 会按上游范围重新解析（可能回落到有漏洞的旧版本），必须同时跑 audit 确认');
      }

      if (r.ruleViolations.length > 0) {
        add(`      [WARN] ${r.ruleViolations.length} 条边的解析版本不满足覆盖范围 ${r.range} —— 覆盖没有真正生效`);
      }
      if (r.unresolved.length > 0) {
        add(`      [INFO] ${r.unresolved.length} 条边在锁文件里解析不到副本（peer / optional 未安装属正常）`);
      }
      if (r.unknown.length > 0) {
        add(`      [INFO] ${r.unknown.length} 条边的声明范围无法判定（非 semver 范围）`);
      }
    }

    if (p.orphans.length > 0) {
      add('  [INFO] 被覆盖包里没有任何边解析到的副本：');
      for (const o of p.orphans) add(`        ${o.version}  ${o.path}`);
    }
  }

  if (p.audit.skipped) {
    add('  audit：已跳过（--no-audit）');
  } else if (!p.audit.ok) {
    add(`  [WARN] audit 未能完成：${p.audit.error}`);
  } else {
    const c = p.audit.counts;
    const tag = c.total === 0 ? '[PASS]' : c.high + c.critical > 0 ? '[FAIL]' : '[WARN]';
    add(`  ${tag} audit --omit=dev：total ${c.total}（critical ${c.critical} / high ${c.high} / moderate ${c.moderate} / low ${c.low}）`);
  }
  add('');
}

add('=== 汇总 ===');
add(`  覆盖规则总数：${totalRules}`);
add(`  强制覆盖的依赖边：${totalConflicts} 条（其中跨破坏性版本 ${totalCrossMajor} 条）`);
add(`  未管到任何边的覆盖：${totalDeadRules} 条`);
const audits = result.projects.filter((p) => p.audit && p.audit.ok);
if (audits.length > 0) {
  const sum = audits.reduce(
    (acc, p) => {
      for (const k of Object.keys(acc)) acc[k] += p.audit.counts[k];
      return acc;
    },
    { info: 0, low: 0, moderate: 0, high: 0, critical: 0, total: 0 }
  );
  add(`  audit 合计（${audits.length} 个工程）：total ${sum.total}（critical ${sum.critical} / high ${sum.high} / moderate ${sum.moderate} / low ${sum.low}）`);
}
add(`  退出码：${exitCode}`);

const out = lines.join('\n');
console.log(out);
fs.mkdirSync(path.join(ROOT, 'docs', 'engineering'), { recursive: true });
fs.writeFileSync(path.join(ROOT, 'docs', 'engineering', 'overrides-check-report.txt'), `${out}\n`, 'utf8');

process.exit(exitCode);
