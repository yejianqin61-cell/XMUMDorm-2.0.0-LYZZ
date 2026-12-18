#!/usr/bin/env node
/**
 * XMUMDorm 安全扫描（静态）。
 *
 * 依据：docs/governance/constitution/policies/安全策略.md 的「禁止事项」逐条落地。
 * 用法：node tools/security-scan.js            （摘要，明细各截断 8 条）
 *       node tools/security-scan.js --all      （打印全部明细）
 * 退出码：0 = 无高危项；1 = 存在高危项（FAIL）
 *
 * 只做静态分析，不联网、不安装依赖，可直接在 CI 里跑。
 *
 * 维护提醒：
 *   - 第 9 项的「安全下限」是 2026-12-04 依据 `npm audit --omit=dev` 的 high/critical
 *     结论手工登记的，不是实时数据。升级依赖后请重跑 audit 并同步 tools/security-floors
 *     逻辑（见下方 floors 常量）。
 *   - 第 6 项只做静态判定：能识别模块级 router.use(鉴权)、路由级中间件、路径前缀守卫；
 *     识别不出的（自定义网关鉴权、cid 身份模块）会落到 WARN，需要人工确认后
 *     记入 docs/archive/08-Test/security-scan-review.md。
 */
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const VERBOSE = process.argv.includes('--all');
const report = [];
let fail = 0;
let warn = 0;

const add = (s) => report.push(s);
const pass = (name) => add(`  [PASS] ${name}`);
const failLine = (name, detail) => {
  add(`  [FAIL] ${name}`);
  const list = Array.isArray(detail) ? detail : [detail];
  const shown = VERBOSE ? list : list.slice(0, 8);
  shown.forEach((d) => add(`         ${d}`));
  if (shown.length < list.length) add(`         …另有 ${list.length - shown.length} 处（加 --all 查看全部）`);
  fail++;
};
const warnLine = (name, detail) => {
  add(`  [WARN] ${name}`);
  const list = Array.isArray(detail) ? detail : [detail];
  const shown = VERBOSE ? list : list.slice(0, 8);
  shown.forEach((d) => add(`         ${d}`));
  if (shown.length < list.length) add(`         …另有 ${list.length - shown.length} 处（加 --all 查看全部）`);
  warn++;
};

/** 收集受检文件 */
function walk(dir, out = []) {
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const e of entries) {
    if (e.name === 'node_modules' || e.name === '.git' || e.name === 'dist' || e.name === 'build') continue;
    const full = path.join(dir, e.name);
    if (e.isDirectory()) walk(full, out);
    else if (e.isFile()) out.push(full);
  }
  return out;
}

const ALL_FILES = walk(ROOT);
const rel = (f) => path.relative(ROOT, f).replace(/\\/g, '/');

const CODE_EXT = new Set(['.js', '.jsx', '.ts', '.tsx', '.mjs', '.cjs']);
const TEXT_EXT = new Set(['.js', '.jsx', '.ts', '.tsx', '.mjs', '.cjs', '.json', '.yml', '.yaml', '.md', '.ps1', '.sh', '.env', '.example']);

const codeFiles = ALL_FILES.filter((f) => CODE_EXT.has(path.extname(f)));
const textFiles = ALL_FILES.filter((f) => TEXT_EXT.has(path.extname(f)) || path.basename(f).startsWith('.env'));

function read(f) {
  try {
    return fs.readFileSync(f, 'utf8');
  } catch {
    return '';
  }
}

/* ============================================================
 * 1. 禁止硬编码密钥 / 私钥（禁止事项 1、6）
 * ========================================================== */
add('=== 1. 硬编码密钥 / 凭据 ===');
{
  const patterns = [
    [/gh[pousr]_[A-Za-z0-9]{20,}/g, 'GitHub token'],
    [/github_pat_[A-Za-z0-9_]{20,}/g, 'fine-grained PAT'],
    [/sk-[A-Za-z0-9]{20,}/g, 'OpenAI-style key'],
    [/AKIA[0-9A-Z]{16}/g, 'AWS access key'],
    [/AIza[0-9A-Za-z\-_]{30,}/g, 'Google API key'],
    [/xox[baprs]-[0-9a-zA-Z\-]{10,}/g, 'Slack token'],
    [/-----BEGIN (RSA |EC |OPENSSH |PGP )?PRIVATE KEY/g, '私钥'],
    [/\b(JWT_SECRET|LICENSE_SECRET|DB_PASSWORD|REDIS_URL)\s*[:=]\s*['"][^'"]{8,}['"]/gi, '硬编码服务端密钥'],
  ];
  const hits = [];
  for (const f of textFiles) {
    const r = rel(f);
    if (r.includes('package-lock.json')) continue;
    // 测试目录里的固定假值不是泄漏
    if (/^(tests|__tests__|app\/src\/__tests__|frontend\/src\/.*\.test\.)/.test(r)) continue;
    const t = read(f);
    if (!t) continue;
    for (const [re, label] of patterns) {
      re.lastIndex = 0;
      const m = t.match(re);
      if (m) hits.push(`${r} → ${label}（${m.length} 处）`);
    }
  }
  if (hits.length === 0) pass('未发现硬编码密钥 / 私钥');
  else failLine('发现疑似硬编码密钥', hits);
}

add('');
/* ============================================================
 * 2. .env 是否被提交（禁止事项 6）
 * ========================================================== */
add('=== 2. 环境变量文件是否入库 ===');
{
  const trackedEnv = ALL_FILES.filter((f) => {
    const base = path.basename(f);
    if (!base.startsWith('.env')) return false;
    return !base.endsWith('.example') && !base.endsWith('.sample');
  });
  const hits = trackedEnv.map(rel);
  if (hits.length === 0) pass('.env / .env.* 未被提交（仅 .example 允许）');
  else failLine('发现疑似入库的 .env 文件', hits);
}

add('');
/* ============================================================
 * 3. SQL 注入面（禁止事项 2）
 *    判定规则：只把「用户可控的值」拼进 SQL 才算高危。
 *    - 纯字面量片段（${where}、${clause}）→ 安全，记为 literal
 *    - 模板 + ? 占位符参数 → 安全，记为 param
 *    - 插值里出现 req.* / req.body / 非白名单表达式 → 高危
 * ========================================================== */
add('=== 3. SQL 注入面（值拼接构造 SQL） ===');
{
  const sqlDirs = ['routes', 'services', 'middleware', 'shared', 'utils'];
  const sqlFiles = [];
  for (const d of sqlDirs) {
    const p = path.join(ROOT, d);
    if (!fs.existsSync(p)) continue;
    for (const f of fs.readdirSync(p)) {
      if (f.endsWith('.js') || f.endsWith('.cjs')) sqlFiles.push(path.join(p, f));
    }
  }
  let literal = 0;
  let param = 0;
  const dangerous = [];
  for (const f of sqlFiles) {
    const t = read(f);
    if (!t) continue;
    const re = /\bquery\s*\(\s*`([^`]*)`/g;
    let m;
    while ((m = re.exec(t))) {
      const body = m[1];
      const interp = [...body.matchAll(/\$\{([^}]*)\}/g)].map((x) => x[1].trim());
      if (!interp.length) continue;
      const line = t.slice(0, m.index).split('\n').length;
      const after = t.slice(m.index + m[0].length, m.index + m[0].length + 30);
      const hasParams = /^\s*,/.test(after);
      // 危险：插值里直接引用请求对象或参数
      const risky = interp.filter((e) => /\breq\b|\bbody\b|\bquery\b|\bparams\b/.test(e));
      if (risky.length) {
        dangerous.push(`${rel(f)}:${line} → \${${risky.join(', ')}}`);
      } else if (interp.every((e) => /^[A-Za-z_$][\w$]*$/.test(e) || /^[A-Za-z_$][\w$]*\s*[\w.]*$/.test(e))) {
        literal++;
      } else if (hasParams) {
        param++;
      }
    }
  }
  if (dangerous.length === 0) {
    pass(`未发现用户可控值直接拼入 SQL（字面量片段 ${literal} 处、模板+占位符 ${param} 处，均为安全模式）`);
  } else {
    failLine('发现用户可控值被拼接进 SQL', dangerous);
  }
}

add('');
/* ============================================================
 * 4. 危险 JS 动态求值
 * ========================================================== */
add('=== 4. 危险动态求值 API ===');
{
  const rules = [
    [/\beval\s*\(/g, 'eval('],
    [/new\s+Function\s*\(/g, 'new Function('],
    [/child_process[\s\S]{0,40}execSync\s*\(/g, 'execSync('],
  ];
  const hits = [];
  for (const f of codeFiles) {
    const r = rel(f);
    // 测试与工具脚本里的 eval/new Function 是测试夹具，不算运行时注入面
    if (/__tests__|\.test\.|\/tests\/|^tools\//.test(r)) continue;
    const t = read(f);
    if (!t) continue;
    for (const [re, label] of rules) {
      re.lastIndex = 0;
      if (re.test(t)) hits.push(`${r} → ${label}`);
    }
  }
  if (hits.length === 0) pass('未使用 eval / new Function / execSync');
  else failLine('发现危险动态求值', hits);
}

add('');
/* ============================================================
 * 5. 日志打印凭据（禁止事项 5）
 * ========================================================== */
add('=== 5. 日志泄漏密码 / Token ===');
{
  const re = /console\.(log|info|warn|error|debug)\s*\([^)]*\b(password|passwd|token|secret|jwt|authorization)\b[^)]*\)/gi;
  const hits = [];
  for (const f of codeFiles) {
    const r = rel(f);
    // 一次性初始化脚本（建管理员）打印初始密码是刻意行为，但需要人工确认
    const t = read(f);
    if (!t) continue;
    let m;
    re.lastIndex = 0;
    while ((m = re.exec(t))) {
      const line = t.slice(0, m.index).split('\n').length;
      hits.push(`${r}:${line}`);
    }
  }
  if (hits.length === 0) pass('未发现打印密码 / Token 的日志');
  else warnLine('疑似日志输出凭据（需人工确认是否为变量名而非真值）', hits);
}

add('');
/* ============================================================
 * 6. 鉴权中间件覆盖（禁止事项 3）
 * ========================================================== */
add('=== 6. 路由鉴权中间件挂载 ===');
{
  const routeDir = path.join(ROOT, 'routes');
  const files = fs.existsSync(routeDir) ? fs.readdirSync(routeDir).filter((f) => f.endsWith('.js')) : [];

  // 鉴权中间件来源：middleware/auth（JWT）、adminAuth（管理员）、optionalAuth（可选登录）
  const AUTH_MODULES = /(?:^|\/)middleware\/(auth|adminAuth|optionalAuth)(\.js)?$/;
  const AUTH_PARAM = /^(auth|authenticate|authenticateToken|requireAdmin|optionalAuth|adminAuth)$/;

  const lineOf = (t, idx) => t.slice(0, idx).split('\n').length;

  /** 从 t[open]（必须是 '('）起读出配平括号的实参原文，跳过字符串字面量 */
  const readArgs = (t, open) => {
    let i = open + 1;
    let depth = 1;
    const start = i;
    let quote = null;
    while (i < t.length && depth > 0) {
      const ch = t[i];
      if (quote) {
        if (ch === '\\') { i += 2; continue; }
        if (ch === quote) quote = null;
      } else if (ch === '"' || ch === "'" || ch === '`') quote = ch;
      else if (ch === '(') depth++;
      else if (ch === ')') depth--;
      i++;
    }
    return t.slice(start, i - 1);
  };

  /** 按顶层逗号切分实参（忽略括号 / 花括号 / 字符串内部） */
  const splitTop = (s) => {
    const out = [];
    let depth = 0;
    let cur = '';
    let quote = null;
    for (let i = 0; i < s.length; i++) {
      const ch = s[i];
      if (quote) {
        cur += ch;
        if (ch === '\\') { cur += s[++i] || ''; continue; }
        if (ch === quote) quote = null;
        continue;
      }
      if (ch === '"' || ch === "'" || ch === '`') { quote = ch; cur += ch; continue; }
      if ('([{'.includes(ch)) depth++;
      if (')]}'.includes(ch)) depth--;
      if (ch === ',' && depth === 0) { out.push(cur); cur = ''; continue; }
      cur += ch;
    }
    if (cur.trim()) out.push(cur);
    return out.map((x) => x.trim()).filter(Boolean);
  };

  const missing = [];
  const moduleGuarded = [];
  let checked = 0;
  let covered = 0;

  for (const name of files) {
    const t = read(path.join(routeDir, name));
    if (!t) continue;

    // 1) 本文件里绑定到鉴权中间件的标识符（含解构 / 改名 / 赋值别名 / 工厂参数）
    const authNames = new Set();
    const addName = (n) => { if (n && /^[A-Za-z_$][\w$]*$/.test(n)) authNames.add(n); };
    for (const m of t.matchAll(/(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*require\s*\(\s*['"`]([^'"`]+)['"`]\s*\)/g)) {
      if (AUTH_MODULES.test(m[2])) addName(m[1]);
    }
    for (const m of t.matchAll(/(?:const|let|var)\s*\{([^}]*)\}\s*=\s*require\s*\(\s*['"`]([^'"`]+)['"`]\s*\)/g)) {
      if (!AUTH_MODULES.test(m[2])) continue;
      splitTop(m[1]).forEach((p) => { const seg = p.split(':'); addName((seg[1] || seg[0]).trim()); });
    }
    // const auth = authenticateToken;  /  { auth = authenticateToken }
    for (const m of t.matchAll(/([A-Za-z_$][\w$]*)\s*=\s*([A-Za-z_$][\w$]*)\s*[,;}]/g)) {
      if (authNames.has(m[2])) addName(m[1]);
    }
    // 工厂参数（调用方注入真实鉴权，导出处已人工核实）
    for (const m of t.matchAll(/function\s+\w+\s*\(\s*\{([^}]*)\}/g)) {
      splitTop(m[1]).forEach((p) => { const n = p.split('=')[0].trim(); if (AUTH_PARAM.test(n)) addName(n); });
    }

    // 2) 模块级 / 路径级守卫：router.use(鉴权...) —— 只对其后注册的路由生效
    const guards = [];
    for (const m of t.matchAll(/router\.use\s*\(/g)) {
      const open = m.index + m[0].length - 1;
      const parts = splitTop(readArgs(t, open));
      if (!parts.length) continue;
      let prefix = '';
      let rest = parts;
      if (/^['"`]/.test(parts[0])) { prefix = parts[0].slice(1, -1); rest = parts.slice(1); }
      if (rest.some((a) => authNames.has(a))) guards.push({ line: lineOf(t, m.index), prefix });
    }
    if (guards.some((g) => !g.prefix)) moduleGuarded.push(name);

    // 3) 逐条路由判定
    for (const m of t.matchAll(/router\.(get|post|put|patch|delete)\s*\(/g)) {
      const open = m.index + m[0].length - 1;
      const parts = splitTop(readArgs(t, open));
      if (!parts.length) continue;
      const method = m[1].toUpperCase();
      const line = lineOf(t, m.index);
      const isLiteral = /^['"`]/.test(parts[0]);
      const url = isLiteral ? parts[0].slice(1, -1) : '<动态路径>';
      checked++;
      const inline = parts.slice(1).some((a) => authNames.has(a));
      const byGuard = guards.some((g) => line > g.line && (!g.prefix || (isLiteral && url.startsWith(g.prefix))));
      if (inline || byGuard) { covered++; continue; }
      missing.push({ file: name, line, method, url });
    }
  }

  if (checked === 0) {
    warnLine('未能解析到路由定义（跳过鉴权覆盖检查）', []);
  } else if (missing.length === 0) {
    pass(`已解析 ${checked} 个路由，全部挂载鉴权中间件或被模块级守卫覆盖`);
  } else {
    const byFile = new Map();
    for (const r of missing) {
      if (!byFile.has(r.file)) byFile.set(r.file, []);
      byFile.get(r.file).push(`${r.method} ${r.url}`);
    }
    const cap = VERBOSE ? Infinity : 6;
    const detail = [...byFile.entries()].map(([f, list]) => `${f}（${list.length}）→ ${list.slice(0, cap).join('、')}${list.length > cap ? ' …' : ''}`);
    add(`  [INFO] 模块级鉴权文件：${moduleGuarded.join('、') || '无'}`);
    warnLine(`已解析 ${checked} 个路由：${covered} 个有鉴权，${missing.length} 个需人工确认为公开接口`, detail);
  }
}

add('');
add('');
/* ============================================================
 * 7. 上传白名单（输入安全）
 * ========================================================== */
add('=== 7. 文件上传白名单 ===');
{
  const f = path.join(ROOT, 'middleware', 'upload.js');
  const t = fs.existsSync(f) ? read(f) : '';
  if (!t) {
    warnLine('未找到 middleware/upload.js，跳过上传白名单检查', []);
  } else {
    const allowed = /allowedExtensions|fileFilter|IMAGE_MIME|image\/|extension/i.test(t);
    const sizeLimit = /limits\s*:|fileSize/i.test(t);
    if (allowed && sizeLimit) pass('上传中间件含扩展名 / 类型 / 大小限制');
    else failLine('上传中间件缺少白名单或大小限制', [allowed ? '缺少大小限制' : '缺少类型白名单', sizeLimit ? '缺少扩展名白名单' : '缺少大小限制']);
  }
}

add('');
/* ============================================================
 * 8. 安全响应头 / 限流（网络安全）
 * ========================================================== */
add('=== 8. helmet 与限流中间件 ===');
{
  const server = read(path.join(ROOT, 'server.js'));
  const checks = [
    [/helmet\s*\(/, 'helmet 安全头'],
    [/rateLimit|express-rate-limit/, '请求限流'],
  ];
  const missing = checks.filter(([re]) => !re.test(server)).map(([, n]) => `server.js 未挂载 ${n}`);
  if (missing.length === 0) pass('server.js 已挂载 helmet 与限流');
  else failLine('server.js 缺少安全中间件', missing);
}

add('');
/* ============================================================
 * 9. 依赖漏洞（安全策略隐含：不得依赖已知漏洞版本）
 * ========================================================== */
add('=== 9. 依赖已知漏洞 ===');
{
  // 安全下限快照：2026-12-04 依据三个工程各自的 `npm audit --omit=dev` 结论登记，
  // 并在当日完成升级后按最新 advisory 口径复核（sanitize-html 需 ≥2.18.1、react-router 需 ≥7.18.5）。
  // 比对的是 package-lock.json 里的**实际安装版本**（含传递依赖），不是 package.json 的声明范围。
  // 升级依赖后请重跑 audit 并更新这里；audit 的 fixAvailable 建议不一定可采纳
  // （例如它会建议把 expo 降级到 52、把 exceljs 降级到 3.4）。
  const PROJECTS = [
    {
      dir: '.',
      floors: {
        'sanitize-html': '2.18.1',        // critical：xmp 原始文本透传 + javascript: URI 绕过 → 存储型 XSS
        'proxy-addr': '2.0.8',            // critical：IPv4-mapped IPv6 信任网段伪造 → 可绕过基于 IP 的限流
        nodemailer: '10.1.4',             // high：CRLF 头注入 / jsonTransport 绕过文件访问限制
        multer: '2.5.0',                  // high：深层字段名 DoS / 中断上传清理不完整
        sharp: '0.35.6',                  // high：libvips / libheif / librsvg
        'body-parser': '1.20.9',          // high：无效 limit 静默关闭体积限制 / 压缩体尾随字节 DoS
        'ip-address': '10.7.4',           // high：Address6 HTML 输出 XSS / 前导零八进制解析导致 SSRF
        'fast-xml-builder': '1.1.7',      // high：属性值引号绕过
        nanoid: '3.3.18',                 // high：非安全生成器死循环
        postcss: '8.5.23',                // high：sourceMappingURL 任意文件读取
        'source-map-js': '1.2.2',         // high：事件循环 DoS
        'express-rate-limit': '8.5.1',    // moderate：依赖 ip-address
        mysql2: '3.23.1',                 // moderate：压缩协议解压炸弹 DoS
        'fast-xml-parser': '5.12.1',      // moderate：二次方 CPU 消耗
        qs: '6.16.1',                     // moderate：可远程触发的 DoS
        uuid: '11.1.1',                   // moderate：v3/v5/v6 缓冲区越界
      },
    },
    {
      dir: 'app',
      // expo-router 57 的 advisory 链条（query-string → decode-uri-component）已用 overrides
      // 修掉实际有漏洞的包，因此这里按「实际漏洞包」比对，而不是要求把 Expo SDK 整套升到 58。
      floors: {
        'decode-uri-component': '0.5.1',  // high：畸形百分号编码 DoS（expo-router 运行时链路）
        'cross-spawn': '7.1.0',           // critical：Windows 下生成批处理文件的命令注入（构建期）
        'markdown-it': '14.3.3',          // high：内联 HTML 解析二次方 DoS（App 内渲染 Markdown）
        'node-forge': '1.4.4',            // high：多处签名伪造 / DoS
        ws: '7.5.14',                     // high：自动 pong 响应导致内存耗尽
        terser: '5.51.3',                 // moderate：sourcemap sourcesContent 泄漏源码
        uuid: '11.1.1',                   // moderate：v3/v5/v6 缓冲区越界
        glob: '14.0.6',                   // moderate：ignore 模式缺少 braceExpandMax 限制
        minimatch: '11.0.8',              // moderate：globparts 放大 DoS / escape() 语义偏差
        zod: '4.6.6',                     // high：校验超大受限集合时内存耗尽（@expo/cli 依赖）
      },
    },
    {
      dir: 'frontend',
      floors: {
        'react-router-dom': '7.18.5',     // high：turbo-stream 反序列化原型污染 / 未授权 RCE、开放重定向、XSS 等
        'react-router': '7.18.5',
      },
    },
  ];

  const cmp = (a, b) => {
    const pa = String(a).split('.').map((n) => parseInt(n, 10) || 0);
    const pb = String(b).split('.').map((n) => parseInt(n, 10) || 0);
    for (let i = 0; i < 3; i += 1) {
      if (pa[i] !== pb[i]) return pa[i] - pb[i];
    }
    return 0;
  };

  const hits = [];
  const skipped = [];
  for (const proj of PROJECTS) {
    const base = path.join(ROOT, proj.dir);
    const pkg = JSON.parse(read(path.join(base, 'package.json')) || '{}');
    const direct = new Set(Object.keys(pkg.dependencies || {}));
    const lockPath = path.join(base, 'package-lock.json');
    if (!fs.existsSync(lockPath)) {
      skipped.push(`${proj.dir}/package-lock.json 不存在，跳过`);
      continue;
    }
    const lock = JSON.parse(read(lockPath) || '{}');
    const pkgs = lock.packages || {};
    for (const [name, floor] of Object.entries(proj.floors)) {
      // 顶层与所有嵌套副本都要查（例如 expo/node_modules/ws 可能与顶层版本不同）
      const re = new RegExp('(?:^|/)node_modules/' + name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '$');
      const tag = proj.dir === '.' ? '' : proj.dir + '/';
      for (const [key, entry] of Object.entries(pkgs)) {
        if (!re.test(key)) continue;
        const cur = entry && entry.version;
        if (!cur) continue;
        if (cmp(cur, floor) >= 0) continue;
        const nested = key.includes('/node_modules/') ? `（嵌套于 ${key.replace(/^.*?node_modules\//, '').replace(/\/node_modules\/.*$/, '')}）` : '';
        hits.push(`${tag}${name}@${cur}${nested} → 需 ≥ ${floor}${direct.has(name) ? '（直接依赖）' : '（传递依赖）'}`);
      }
    }
  }

  if (hits.length === 0) pass('三个工程的关键依赖版本均满足安全下限');
  else failLine(`关键依赖版本低于安全下限（${hits.length} 项）`, hits);
  skipped.forEach((s) => add(`  [INFO] ${s}`));
}

add('');
/* ============================================================
 * 10. 限流是否依赖 NODE_ENV（部署配置风险）
 * ========================================================== */
add('=== 10. 限流生效条件 ===');
{
  const server = read(path.join(ROOT, 'server.js'));
  const gated = /IS_PROD\s*=\s*process\.env\.NODE_ENV\s*===\s*['"`]production['"`]/.test(server)
    && /IS_PROD\s*\?\s*rateLimit\(/.test(server);
  if (!gated) {
    pass('限流中间件未以 NODE_ENV 作为唯一开关');
  } else {
    warnLine('限流仅在 NODE_ENV=production 时启用', [
      'server.js 用 IS_PROD 决定是否挂 rateLimit；未设置 NODE_ENV=production 的部署将完全没有限流',
      '部署平台（Railway / Render / Docker）需显式配置 NODE_ENV=production，否则登录接口可被无限次暴力尝试',
    ]);
  }
}

add('');
/* ============================================================
 * 11. CORS 配置
 * ========================================================== */
add('=== 11. 跨域（CORS）配置 ===');
{
  const server = read(path.join(ROOT, 'server.js'));
  const openCors = /app\.use\s*\(\s*cors\s*\(\s*\)\s*\)/.test(server);
  const credentials = /cors\s*\(\s*\{[^}]*credentials\s*:\s*true/.test(server);
  const originSet = /cors\s*\(\s*\{[^}]*origin\s*:/.test(server);
  if (!openCors) {
    pass('CORS 已显式配置来源（未使用默认全开放）');
  } else if (credentials) {
    failLine('CORS 全开放且允许携带凭据', ['app.use(cors()) 默认 Access-Control-Allow-Origin: *，同时开启了 credentials']);
  } else {
    warnLine('CORS 使用默认全开放配置', [
      'server.js: app.use(cors()) → Access-Control-Allow-Origin: *',
      '当前鉴权走 Authorization 头（Bearer JWT）而非 Cookie，全开放不会直接导致凭据泄漏',
      '若将来改用 Cookie / Session 鉴权，必须改成白名单 origin，否则任何站点都能带凭据调用接口',
    ]);
  }
  if (originSet) add('  [INFO] 已检测到显式 origin 配置');
}

/* ============================================================ */
add('');
add('=== 汇总 ===');
add(`  高危 FAIL: ${fail}`);
add(`  提示 WARN: ${warn}`);

const out = report.join('\n');
console.log(out);
fs.mkdirSync(path.join(ROOT, 'docs', 'testing', 'security'), { recursive: true });
fs.writeFileSync(path.join(ROOT, 'docs', '08-Test', 'security-scan-report.txt'), out + '\n', 'utf8');

process.exit(fail > 0 ? 1 : 0);
