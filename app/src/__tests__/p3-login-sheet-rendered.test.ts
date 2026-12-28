/** issue 160 回归：调用了 `useLoginSheet` 就必须把 `sheet` 渲染出来，否则游客点了没反应（#273 的万能墙）。 */
import * as fs from 'fs';
import * as path from 'path';

const SRC = path.resolve(__dirname, '..');
const walk = (dir: string): string[] =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.name === '__tests__' ? [] : entry.isDirectory() ? walk(path.join(dir, entry.name)) : [path.join(dir, entry.name)]
  );

const users = walk(SRC).filter((file) => /=\s*useLoginSheet\(\)/.test(fs.readFileSync(file, 'utf8')));

it('找得到调用方', () => expect(users.length).toBeGreaterThan(5));

it.each(users.map((file) => [path.relative(SRC, file), file]))('%s 渲染了提示层', (_name, file) => {
  expect(fs.readFileSync(file as string, 'utf8')).toContain('{login.sheet}');
});
