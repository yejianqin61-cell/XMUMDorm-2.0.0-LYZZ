#!/usr/bin/env node
/**
 * 教训登记册校验（docs/lessons/教训登记册.md）
 *
 * 校验：
 *   1. 表头齐全、编号 LS-NNN 唯一且连续
 *   2. 层级 ∈ L1..L5；状态 ∈ 已守护 / 待升级 / 观察中
 *   3. 层级与状态一致：L1–L3 必须是「已守护」，L4–L5 不能是「已守护」
 *   4. L1–L3 的守护物是真实存在的仓库路径（反引号包住）
 *   5. 状态行「登记 **N 条**」与表格行数一致
 *
 * 用法：node scripts/check-lessons.mjs [--json]
 * 退出码：0 通过 ｜ 1 有问题 ｜ 2 环境错误（找不到登记册）
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FILE = path.join(ROOT, 'docs', 'lessons', '教训登记册.md');
const asJson = process.argv.includes('--json');

const LEVELS = new Set(['L1', 'L2', 'L3', 'L4', 'L5']);
const STATES = new Set(['已守护', '待升级', '观察中']);

function finish(problems, count) {
  if (asJson) {
    process.stdout.write(`${JSON.stringify({ ok: problems.length === 0, entries: count, problems }, null, 2)}\n`);
  } else if (problems.length === 0) {
    console.log(`lessons: ${count} 条，全部合规`);
  } else {
    console.error(`lessons: ${problems.length} 处问题`);
    for (const p of problems) console.error(`  - ${p}`);
  }
  process.exit(problems.length === 0 ? 0 : 1);
}

if (!fs.existsSync(FILE)) {
  console.error(`lessons: 找不到 ${path.relative(ROOT, FILE)}`);
  process.exit(2);
}

const text = fs.readFileSync(FILE, 'utf8');
const lines = text.split('\n');
const problems = [];

const headerIdx = lines.findIndex((l) => /^\|\s*ID\s*\|/.test(l));
if (headerIdx < 0) finish(['找不到登记表表头（以「| ID |」开头的行）'], 0);

const header = lines[headerIdx].split('|').slice(1, -1).map((s) => s.trim());
const col = (name) => header.indexOf(name);
for (const need of ['ID', '层级', '守护物', '状态']) {
  if (col(need) < 0) problems.push(`表头缺少列「${need}」`);
}
if (problems.length) finish(problems, 0);

const rows = [];
for (let i = headerIdx + 2; i < lines.length; i += 1) {
  const line = lines[i];
  if (!line.startsWith('|')) break;
  rows.push({ lineNo: i + 1, cells: line.split('|').slice(1, -1).map((s) => s.trim()) });
}

const seen = new Set();
let expected = 1;
for (const { lineNo, cells } of rows) {
  const id = cells[col('ID')];
  const level = cells[col('层级')];
  const guard = cells[col('守护物')];
  const state = cells[col('状态')];
  const where = `第 ${lineNo} 行 ${id || '(无编号)'}`;

  if (!/^LS-\d{3}$/.test(id)) problems.push(`${where}：编号格式应为 LS-NNN`);
  else {
    if (seen.has(id)) problems.push(`${where}：编号重复`);
    seen.add(id);
    const n = Number(id.slice(3));
    if (n !== expected) problems.push(`${where}：编号不连续（应为 LS-${String(expected).padStart(3, '0')}）`);
    expected = n + 1;
  }
  if (!LEVELS.has(level)) problems.push(`${where}：层级「${level}」不在 L1–L5`);
  if (!STATES.has(state)) problems.push(`${where}：状态「${state}」应为 已守护 / 待升级 / 观察中`);

  const automated = ['L1', 'L2', 'L3'].includes(level);
  if (automated && state !== '已守护') problems.push(`${where}：${level} 已自动守护，状态应为「已守护」`);
  if (!automated && state === '已守护') problems.push(`${where}：${level} 没有自动守护，不能标「已守护」`);

  if (automated) {
    const paths = [...guard.matchAll(/`([^`]+)`/g)].map((m) => m[1]);
    if (paths.length === 0) problems.push(`${where}：${level} 的守护物必须是反引号包住的仓库路径`);
    for (const p of paths) {
      if (!fs.existsSync(path.join(ROOT, p))) problems.push(`${where}：守护物 \`${p}\` 不存在`);
    }
  }
}

const m = text.match(/登记\s*\*\*(\d+)\s*条\*\*/);
if (!m) problems.push('状态行缺少「登记 **N 条**」');
else if (Number(m[1]) !== rows.length) problems.push(`状态行写 ${m[1]} 条，表格实有 ${rows.length} 条`);

for (const s of STATES) {
  const sm = text.match(new RegExp(`\`${s}\`\\s*(\\d+)\\s*条`));
  const actual = rows.filter((r) => r.cells[col('状态')] === s).length;
  if (sm && Number(sm[1]) !== actual) problems.push(`状态行写「${s}」${sm[1]} 条，表格实有 ${actual} 条`);
}

finish(problems, rows.length);
