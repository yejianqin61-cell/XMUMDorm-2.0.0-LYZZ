#!/usr/bin/env node
/**
 * App 四把尺子一次跑完（宪法 14.1），供 scripts/verify.mjs 的 app-rulers 门禁调用。
 * 与 app/package.json 的 `npm run rulers` 和 CI「四把尺子」作业口径一致。
 * 退出码：0 全过 ｜ 1 有尺子未过
 */
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const RULERS = [
  ['设计债', ['scripts/design-debt-report.js', '--path', 'app/src', '--fail-on-zero']],
  ['对比度', ['scripts/contrast-check.js', '--file', 'tokens/generated/tokens.check.json', '--fail']],
  ['品牌色阶', ['scripts/brand-ramp.js', '--hue', '261.2', '--fail']],
  ['令牌自校验', ['scripts/gen-tokens.js', '--check']],
];

let failed = 0;
for (const [name, argv] of RULERS) {
  const r = spawnSync(process.execPath, argv, { cwd: ROOT, encoding: 'utf8' });
  const ok = r.status === 0;
  if (!ok) {
    failed += 1;
    process.stderr.write(`${(r.stdout || '').slice(-2000)}${(r.stderr || '').slice(-2000)}\n`);
  }
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}`);
}
process.exit(failed === 0 ? 0 : 1);
