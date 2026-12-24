// 只跑 090（推送闭环）。可重复执行：列已存在时跳过。
const fs = require('fs');
const path = require('path');
const { pool } = require('../database');

(async () => {
  const sql = fs.readFileSync(path.join(__dirname, '..', 'migrations', '090_push_triggers.sql'), 'utf8').replace(/^--.*$/gm, '');
  try {
    for (const statement of sql.split(';').map((s) => s.trim()).filter(Boolean)) {
      try {
        await pool.query(statement);
      } catch (error) {
        if (error.code !== 'ER_DUP_FIELDNAME') throw error;
      }
    }
    console.log('090 完成');
  } finally {
    await pool.end();
  }
})().catch((err) => {
  console.error('090 失败:', err.message);
  process.exit(1);
});
