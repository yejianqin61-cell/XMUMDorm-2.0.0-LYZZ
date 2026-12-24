#!/usr/bin/env node
/**
 * 性能测量（#246）。预算见 docs/product/App全阶段排期与issue预拆分.md §四。
 *
 *   node scripts/perf-measure.js api [--base http://127.0.0.1:4040] [--runs 30]
 *   node scripts/perf-measure.js apk <文件.apk>            # 各架构单包大小估算
 *   node scripts/perf-measure.js device [--runs 5]         # 冷启动与滚动掉帧（需 adb 设备上装着 release 包）
 *
 * 只读：api 模式只发 GET。任一项超预算时退出码 1。
 */
const { execFileSync } = require('child_process');
const zlib = require('zlib');
const fs = require('fs');

const BUDGET = { apiP95Ms: 400, apkMb: 40, coldStartMs: 2000, slowFrameRatio: 0.05 };
const PACKAGE = 'com.xmumdorm.app';
/** 各一级页面首屏要拉的公开接口 */
const ENDPOINTS = [
  '/api/posts?page=1&pageSize=20',
  '/api/confessions/window',
  '/api/marketplace/items?page=1&pageSize=20',
  '/api/errands?page=1&pageSize=20',
  '/api/clubs/list?page=1&pageSize=20',
  '/api/clubs/activities?page=1&pageSize=20',
  '/api/canteen/regions',
  '/api/canteen/rankings/hot-products',
  '/api/canteen/rankings/top-shops',
  '/api/shop/merchants',
];

const args = process.argv.slice(2);
const option = (name, fallback) => {
  const at = args.indexOf(`--${name}`);
  return at >= 0 ? args[at + 1] : fallback;
};
const percentile = (values, p) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)];
};
const verdict = (ok) => (ok ? '达标' : '超标');

async function api() {
  const base = option('base', 'http://127.0.0.1:4040');
  const runs = Number(option('runs', 30));
  let failed = false;
  console.log(`| 接口 | 状态 | p50 ms | p95 ms | 字节(解压后) | p95 ≤ ${BUDGET.apiP95Ms} ms |\n|---|---|---|---|---|---|`);
  for (const path of ENDPOINTS) {
    const times = [];
    let status = 0;
    let bytes = 0;
    for (let i = 0; i < runs; i++) {
      const started = performance.now();
      const res = await fetch(base + path);
      const body = await res.arrayBuffer();
      times.push(performance.now() - started);
      status = res.status;
      bytes = body.byteLength;
    }
    const p95 = percentile(times, 95);
    const ok = status === 200 && p95 <= BUDGET.apiP95Ms;
    failed ||= !ok;
    console.log(`| ${path} | ${status} | ${percentile(times, 50).toFixed(0)} | ${p95.toFixed(0)} | ${bytes} | ${verdict(ok)} |`);
  }
  return failed;
}

/** 读 zip 中央目录：按 lib/<abi>/ 归类压缩后大小，单架构包 ≈ 公共部分 + 该架构 */
function apk() {
  const file = args[1];
  const data = fs.readFileSync(file);
  let end = data.length - 22;
  while (end > 0 && data.readUInt32LE(end) !== 0x06054b50) end--;
  let at = data.readUInt32LE(end + 16);
  const count = data.readUInt16LE(end + 10);
  let shared = 0;
  const abis = {};
  for (let i = 0; i < count; i++) {
    const compressed = data.readUInt32LE(at + 20);
    const nameLength = data.readUInt16LE(at + 28);
    const name = data.toString('utf8', at + 46, at + 46 + nameLength);
    const abi = /^lib\/([^/]+)\//.exec(name)?.[1];
    if (abi) abis[abi] = (abis[abi] || 0) + compressed;
    else shared += compressed;
    at += 46 + nameLength + data.readUInt16LE(at + 30) + data.readUInt16LE(at + 32);
  }
  const mb = (n) => (n / 1024 / 1024).toFixed(1);
  console.log(`整包 ${mb(data.length)} MB；公共部分 ${mb(shared)} MB`);
  let failed = false;
  for (const [abi, size] of Object.entries(abis)) {
    const single = (shared + size) / 1024 / 1024;
    failed ||= single > BUDGET.apkMb;
    console.log(`- ${abi}：原生库 ${mb(size)} MB，单架构包约 ${single.toFixed(1)} MB（≤ ${BUDGET.apkMb} MB：${verdict(single <= BUDGET.apkMb)}）`);
  }
  return failed;
}

function device() {
  const adb = (...cmd) => execFileSync(process.env.ADB || 'adb', cmd, { encoding: 'utf8' });
  const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
  const runs = Number(option('runs', 5));
  const times = [];
  for (let i = 0; i < runs; i++) {
    adb('shell', 'am', 'force-stop', PACKAGE);
    sleep(1500);
    const out = adb('shell', 'am', 'start', '-W', '-n', `${PACKAGE}/.MainActivity`);
    times.push(Number(/TotalTime:\s*(\d+)/.exec(out)?.[1]));
    sleep(4000);
  }
  const median = percentile(times, 50);
  console.log(`冷启动到首帧（am start -W，${runs} 次）：${times.join(' / ')} ms，中位 ${median} ms（≤ ${BUDGET.coldStartMs}：${verdict(median <= BUDGET.coldStartMs)}）`);

  adb('shell', 'dumpsys', 'gfxinfo', PACKAGE, 'reset');
  for (let i = 0; i < 8; i++) {
    adb('shell', 'input', 'swipe', '500', i < 4 ? '1800' : '700', '500', i < 4 ? '700' : '1800', '250');
    sleep(700);
  }
  const info = adb('shell', 'dumpsys', 'gfxinfo', PACKAGE);
  const total = Number(/Total frames rendered:\s*(\d+)/.exec(info)?.[1]);
  const janky = Number(/Janky frames:\s*(\d+)/.exec(info)?.[1]);
  const ratio = total ? janky / total : NaN;
  console.log(`滚动 ${total} 帧，卡顿 ${janky}（${(ratio * 100).toFixed(1)}%；≤ ${BUDGET.slowFrameRatio * 100}%：${verdict(ratio <= BUDGET.slowFrameRatio)}）`);
  return !(median <= BUDGET.coldStartMs && ratio <= BUDGET.slowFrameRatio);
}

(async () => {
  const run = { api, apk, device }[args[0]];
  if (!run) {
    console.log('用法：node scripts/perf-measure.js api|apk|device（见文件头）');
    process.exit(2);
  }
  process.exit((await run()) ? 1 : 0);
})().catch((error) => {
  console.error(error.message);
  process.exit(2);
});
