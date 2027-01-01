// 漏跑迁移 085 让商家看不到订单（2026-12-31）：检查脚本必须能认出这种情况。
const { expectedSchema, findMissing, readMigrations, NOT_LAUNCHED } = require('../../scripts/check-migrations-applied');

const asRows = (expected) => expected.flatMap(({ table, column }) => [{ t: table, c: column || 'id' }]);
const parse = (...sqls) => expectedSchema(sqls.map((sql, i) => ({ file: `00${i + 1}.sql`, sql })));

describe('检查迁移有没有漏跑', () => {
  test('仓库里的迁移：全都跑过时不报', () => {
    const expected = expectedSchema(readMigrations());
    expect(expected.length).toBeGreaterThan(100);
    expect(findMissing(expected, asRows(expected))).toEqual([]);
  });

  test('漏跑 085 时指出是哪个迁移、缺哪一列', () => {
    const expected = expectedSchema(readMigrations());
    const rows = asRows(expected).filter((r) => !(r.t === 'shop_orders' && r.c === 'deleted_at'));
    expect(findMissing(expected, rows)).toEqual([{ file: '085_shop_order_archive.sql', table: 'shop_orders', column: 'deleted_at' }]);
  });

  test('整张表没有时只报表，不逐列重复报', () => {
    const expected = parse('CREATE TABLE IF NOT EXISTS `a` (id INT);', 'ALTER TABLE a ADD COLUMN x INT, ADD COLUMN y INT;');
    expect(findMissing(expected, [{ t: 'b', c: 'id' }])).toEqual([{ file: '001.sql', table: 'a' }]);
    expect(findMissing(expected, [{ t: 'A', c: 'id' }, { t: 'A', c: 'X' }])).toEqual([{ file: '002.sql', table: 'a', column: 'y' }]);
  });

  test('注释里的语句不算，后来删掉的表和列不要求存在', () => {
    expect(parse('-- reversible: ALTER TABLE a ADD COLUMN z INT;\n/* CREATE TABLE gone (id INT); */ SELECT 1;')).toEqual([]);
    expect(parse('CREATE TABLE a (id INT); ALTER TABLE a ADD COLUMN x INT;', 'ALTER TABLE a DROP COLUMN x;')).toEqual([{ file: '001.sql', table: 'a' }]);
    expect(parse('CREATE TABLE a (id INT); ALTER TABLE a ADD COLUMN x INT;', 'DROP TABLE IF EXISTS a;')).toEqual([]);
  });

  test('标为未上线的迁移文件确实存在', () => {
    const files = readMigrations().map((m) => m.file);
    for (const file of Object.keys(NOT_LAUNCHED)) expect(files).toContain(file);
  });
});
