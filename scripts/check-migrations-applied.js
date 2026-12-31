/**
 * 部署前检查：迁移文件里建的表、加的列，数据库里是不是都有。只读，不改数据库。
 *
 *   npm run check:migrations                                   # 用当前环境变量或 .env 的连接
 *   node --env-file=<生产 .env> scripts/check-migrations-applied.js
 *
 * 退出码：0 都跑过 ｜ 1 有漏跑 ｜ 2 连不上数据库或读不到迁移
 * 只看表和列；索引、数据回填和建表后改类型看不出来。
 */
const fs = require('fs');
const path = require('path');

const MIGRATIONS_DIR = path.join(__dirname, '..', 'migrations');

/** 有意没在生产库跑的迁移：照样列出来，但不算失败。上线该功能时从这里删掉。 */
const NOT_LAUNCHED = { '083_md_pay.sql': '付费功能还没上线' };

const stripComments = (sql) => sql.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*(--|#).*$/gm, '').replace(/\s--\s.*$/gm, '');

/** 按顺序读迁移，得出最后应该有的表和列：[{ file, table, column? }] */
function expectedSchema(files) {
  const expected = new Map();
  const key = (table, column) => `${table}.${column || ''}`.toLowerCase();
  for (const { file, sql } of files) {
    for (const statement of stripComments(sql).split(';')) {
      for (const [, action, table] of statement.matchAll(/\b(CREATE|DROP)\s+TABLE\s+(?:IF\s+(?:NOT\s+)?EXISTS\s+)?`?(\w+)`?/gi)) {
        if (action.toUpperCase() === 'CREATE') {
          if (!expected.has(key(table))) expected.set(key(table), { file, table });
        } else {
          for (const name of [...expected.keys()]) if (name.startsWith(`${table.toLowerCase()}.`)) expected.delete(name);
        }
      }
      // 一条语句里可能有多个 ALTER（IF(..., 'ALTER TABLE ...', 'SELECT 1') 的写法也在内）
      for (const part of statement.split(/\bALTER\s+TABLE\s+/i).slice(1)) {
        const table = part.match(/^`?(\w+)`?/)?.[1];
        if (!table) continue;
        for (const [, action, column] of part.matchAll(/\b(ADD|DROP)\s+COLUMN\s+(?:IF\s+(?:NOT\s+)?EXISTS\s+)?`?(\w+)`?/gi)) {
          if (action.toUpperCase() === 'DROP') expected.delete(key(table, column));
          else if (!expected.has(key(table, column))) expected.set(key(table, column), { file, table, column });
        }
      }
    }
  }
  return [...expected.values()];
}

/** rows：information_schema.COLUMNS 的 { t, c }。整张表都没有时只报表，不再逐列报。 */
function findMissing(expected, rows) {
  const tables = new Set(rows.map((r) => r.t.toLowerCase()));
  const columns = new Set(rows.map((r) => `${r.t}.${r.c}`.toLowerCase()));
  return expected.filter(({ table, column }) => (column
    ? tables.has(table.toLowerCase()) && !columns.has(`${table}.${column}`.toLowerCase())
    : !tables.has(table.toLowerCase())));
}

function readMigrations(dir = MIGRATIONS_DIR) {
  return fs.readdirSync(dir, { recursive: true })
    .map(String)
    .filter((file) => /^\d{3}_.*\.sql$/i.test(path.basename(file)))
    // 根目录的编号迁移先跑，子目录的后跑
    .sort((a, b) => a.split(path.sep).length - b.split(path.sep).length || a.localeCompare(b))
    .map((file) => ({ file, sql: fs.readFileSync(path.join(dir, file), 'utf8') }));
}

async function main() {
  require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
  const files = readMigrations();
  if (!files.length) throw new Error('没有找到迁移文件');
  const { pool } = require('../database');
  let rows;
  try {
    [rows] = await pool.query('SELECT TABLE_NAME AS t, COLUMN_NAME AS c FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE()');
  } finally {
    await pool.end();
  }
  if (!rows.length) throw new Error('数据库里一张表都没有，请确认连对了库');

  const byFile = new Map();
  for (const item of findMissing(expectedSchema(files), rows)) {
    byFile.set(item.file, [...(byFile.get(item.file) || []), item.column ? `${item.table}.${item.column}` : `表 ${item.table}`]);
  }
  const failed = [...byFile].filter(([file]) => !NOT_LAUNCHED[file]);
  for (const [file, names] of byFile) {
    console.log(`${NOT_LAUNCHED[file] ? `略过（${NOT_LAUNCHED[file]}）` : '漏跑'}  ${file}：缺 ${names.join('、')}`);
  }
  console.log(failed.length ? `有 ${failed.length} 个迁移没跑，先跑完再部署。` : `检查了 ${files.length} 个迁移，没有漏跑。`);
  return failed.length ? 1 : 0;
}

if (require.main === module) {
  main().then((code) => { process.exitCode = code; }, (err) => {
    console.error('检查没跑成:', err.code || err.message);
    process.exitCode = 2;
  });
}

module.exports = { expectedSchema, findMissing, readMigrations, NOT_LAUNCHED };
