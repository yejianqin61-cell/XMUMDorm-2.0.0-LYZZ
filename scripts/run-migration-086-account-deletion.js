// 只跑 086（账号注销字段）。可重复执行：列已存在时视为完成。
const fs = require('fs');
const path = require('path');
const { pool } = require('../database');

(async () => {
  const sql = fs.readFileSync(path.join(__dirname, '..', 'migrations', '086_account_deletion.sql'), 'utf8');
  try {
    await pool.query(sql.replace(/^--.*$/gm, ''));
    console.log('086 完成');
  } catch (err) {
    if (err.code !== 'ER_DUP_FIELDNAME') throw err;
    console.log('086 已执行过，跳过');
  } finally {
    await pool.end();
  }
})().catch((err) => {
  console.error('086 失败:', err.message);
  process.exit(1);
});
