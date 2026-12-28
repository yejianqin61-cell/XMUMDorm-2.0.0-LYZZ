import fs from 'fs';
import path from 'path';
import { formatWhen } from '@/shared/time';

const now = new Date(2026, 11, 25, 15, 0, 0);
const at = (...parts: [number, number, number, number?, number?]) => new Date(parts[0], parts[1], parts[2], parts[3] ?? 0, parts[4] ?? 0);

it('reads like a person would say it', () => {
  expect(formatWhen(new Date(now.getTime() - 20_000), 'zh', { now })).toBe('刚刚');
  expect(formatWhen(at(2026, 11, 25, 14, 55), 'zh', { now })).toBe('5 分钟前');
  expect(formatWhen(at(2026, 11, 25, 9, 30), 'zh', { now })).toBe('今天 09:30');
  expect(formatWhen(at(2026, 11, 24, 18, 2), 'en', { now })).toBe('Yesterday 18:02');
  expect(formatWhen(at(2026, 11, 26, 8, 0), 'zh', { now })).toBe('明天 08:00');
  expect(formatWhen(at(2026, 11, 20, 8, 0), 'zh', { now })).toBe('12月20日');
  expect(formatWhen(at(2025, 0, 3), 'en', { now })).toBe('3 Jan 2025');
  expect(formatWhen(at(2026, 11, 20, 8, 5), 'zh', { now, clock: true })).toBe('12月20日 08:05');
});

it('keeps a plain date on its own day and accepts the database format', () => {
  expect(formatWhen('2026-12-25', 'zh', { now, dateOnly: true })).toBe('12月25日');
  expect(formatWhen('2026-12-20 08:05:00', 'zh', { now })).toBe('12月20日');
  expect(formatWhen('not a time', 'zh', { now })).toBe('');
  expect(formatWhen(null, 'zh', { now })).toBe('');
});

it('no screen formats timestamps on its own', () => {
  const root = path.resolve(__dirname, '..');
  const offenders: string[] = [];
  const walk = (dir: string) => fs.readdirSync(dir, { withFileTypes: true }).forEach((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) { if (entry.name !== '__tests__' && entry.name !== 'dev') walk(full); return; }
    if (!/\.tsx?$/.test(entry.name)) return;
    const source = fs.readFileSync(full, 'utf8');
    if (/formatPostTime|toLocaleString\(|toLocaleDateString\(/.test(source)) offenders.push(path.relative(root, full));
  });
  walk(root);
  expect(offenders).toEqual([]);
});
