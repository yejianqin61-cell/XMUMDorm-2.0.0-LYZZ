// 只跑 092（推送静音）。可重复执行：列已存在时跳过。
const fs = require('fs');
const path = require('path');
const { pool } = require('../database');

(async () => {
  const sql = fs.readFileSync(path.join(__dirname, '..', 'migrations', '092_push_mutes.sql'), 'utf8').replace(/^--.*$/gm, '');
  try {
    for (const statement of sql.split(';').map((s) => s.trim()).filter(Boolean)) {
      try {
        await pool.query(statement);
      } catch (error) {
        if (error.code !== 'ER_DUP_FIELDNAME') throw error;
      }
    }
    console.log('092 完成');
  } finally {
    await pool.end();
  }
})().catch((err) => {
  console.error('092 失败:', err.message);
  process.exit(1);
});
