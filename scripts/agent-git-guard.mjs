#!/usr/bin/env node
// PreToolUse 守门：把 docs/governance/team/协助者Agent守则.md §四（Agent 专属 Git 禁令）变成机器约束。
//
// 为什么是钩子而不是规则文件（博客 §3 纠错层级）：规则文件靠 Agent 记得住，钩子不靠。
//
// 输入：stdin 一行 JSON，Claude Code / DSH hooks 桥给的 { tool_name, tool_input: { command } }
// 输出：命中禁令时打印 deny JSON（Claude Code 协议），否则什么也不做、退出 0。
// 自限：只匹配明令禁止的那几条，宁可漏也不误杀；命中写到 .verify/guard-log.ndjson 便于事后核查。

import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const LOG = path.join(ROOT, '.verify', 'guard-log.ndjson');

const DENY = [
  { re: /\bgit\s+add\s+(\.|-A|--all)(?=\s*(?:$|[;&|)\n]))/i, why: '禁止 `git add .` / `-A`：会把 .env、临时文件一起提交（守则 §四）。请用显式路径 `git add <file>...`。' },
  { re: /\bgit\s+push\b[^;&|\n]*\s(--force|--force-with-lease|-[a-z]*f[a-z]*)\b/i, why: '禁止强推（守则 §四）：会覆盖别人的提交。' },
  { re: /\bgit\s+reset\s+--hard\b/i, why: '禁止 `git reset --hard`（守则 §四）：会删掉别人的未提交改动。先 `git status` 把现状贴给人类。' },
  { re: /\bgit\s+clean\s+-[a-z]*[fd]/i, why: '禁止 `git clean`（守则 §四）：会删除未跟踪文件。' },
  { re: /\bgit\s+checkout\s+--\s+\./i, why: '禁止 `git checkout -- .`（守则 §四）：会丢掉工作区改动。' },
  { re: /\bgit\s+push\s+(origin\s+)?(main|master)\b/i, why: '禁止直接 push 到 main（守则 §四）：只通过 PR。' },
];

function readStdin() {
  try {
    return fs.readFileSync(0, 'utf8');
  } catch {
    return '';
  }
}

const raw = readStdin();
if (!raw.trim()) process.exit(0);

let payload;
try {
  payload = JSON.parse(raw);
} catch {
  process.exit(0);
}

if ((payload?.tool_name ?? '') !== 'Bash' && (payload?.tool_name ?? '') !== 'pwsh') process.exit(0);

// 钩子配置是进程级的：在别的项目里工作时不插手。
const sessionCwd = String(payload?.cwd ?? '');
if (sessionCwd && !path.resolve(sessionCwd).toLowerCase().startsWith(ROOT.toLowerCase())) process.exit(0);

const command = String(payload?.tool_input?.command ?? '');
if (!command) process.exit(0);

const hit = DENY.find((rule) => rule.re.test(command));
if (!hit) process.exit(0);

try {
  fs.mkdirSync(path.dirname(LOG), { recursive: true });
  fs.appendFileSync(
    LOG,
    JSON.stringify({ at: new Date().toISOString(), command, rule: hit.why }) + '\n',
  );
} catch {
  // 记日志失败不影响拦截
}

console.log(
  JSON.stringify({
    hookSpecificOutput: {
      hookEventName: 'PreToolUse',
      permissionDecision: 'deny',
      permissionDecisionReason: `[git-guard] ${hit.why}`,
    },
  }),
);
process.exit(0);
