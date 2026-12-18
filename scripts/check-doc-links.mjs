#!/usr/bin/env node
// 文档链接门禁：检查现行文档（docs/ 下除 archive/ 以外）与根目录 .md 里的相对链接是否都能落到真实文件。
//
// 为什么有它：文档是团队与 Agent 之间的协议（CLAUDE.md 原则 2）。链接一断，"按索引寻址"就失效，
// 读者会退回全文搜索、读到过期文档。归档区（docs/archive/）是历史快照，不强制。
//
// 用法：
//   node scripts/check-doc-links.mjs            人读
//   node scripts/check-doc-links.mjs --json     机器读
//   node scripts/check-doc-links.mjs --all      连归档区一起查（只报告，不改变退出码口径）
// 退出码：0 无断链 ｜ 1 有断链 ｜ 2 环境错误

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const args = new Set(process.argv.slice(2));

let tracked;
try {
  tracked = execFileSync('git', ['ls-files', '-z'], { cwd: ROOT, encoding: 'utf8' }).split('\0').filter(Boolean);
} catch (error) {
  console.error(`[doc-links] 环境错误：git ls-files 失败 —— ${error.message}`);
  process.exit(2);
}

const inScope = (file) =>
  file.endsWith('.md') &&
  (file.startsWith('docs/') ? args.has('--all') || !file.startsWith('docs/archive/') : !file.includes('/')) ;

const LINK = /\]\(<?([^)\s>]+)>?(?:\s+"[^"]*")?\)/g;
const FENCE = /^(```|~~~)/;
const broken = [];

for (const file of tracked.filter(inScope)) {
  const abs = path.join(ROOT, file);
  if (!fs.existsSync(abs)) continue;
  let inFence = false;
  fs.readFileSync(abs, 'utf8')
    .split(/\r?\n/)
    .forEach((line, index) => {
      if (FENCE.test(line.trim())) inFence = !inFence;
      if (inFence) return;
      for (const match of line.replace(/`[^`]*`/g, '').matchAll(LINK)) {
        const target = match[1];
        if (/^[a-z][a-z0-9+.-]*:/i.test(target) || target.startsWith('#') || target.startsWith('/')) continue;
        const [rawPath] = target.split('#');
        if (!rawPath) continue;
        let decoded = rawPath;
        try {
          decoded = decodeURIComponent(rawPath);
        } catch {
          // 非法转义就按原文查
        }
        const resolved = path.resolve(path.dirname(abs), decoded);
        if (!fs.existsSync(resolved)) broken.push({ file, line: index + 1, target });
      }
    });
}

if (args.has('--json')) {
  console.log(JSON.stringify({ ok: broken.length === 0, broken }));
} else if (broken.length === 0) {
  console.log('doc-links: 0 处断链');
} else {
  for (const b of broken) console.log(`${b.file}:${b.line}  →  ${b.target}`);
  console.log(`\ndoc-links: ${broken.length} 处断链`);
}
process.exit(broken.length === 0 ? 0 : 1);
