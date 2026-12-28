// 只跑 087（全局屏蔽表 + 回填 date_blocks）。可重复执行。
const fs = require('fs');
const path = require('path');
const { pool } = require('../database');

(async () => {
  const sql = fs.readFileSync(path.join(__dirname, '..', 'migrations', '087_user_blocks.sql'), 'utf8').replace(/^--.*$/gm, '');
  try {
    for (const statement of sql.split(';').map((s) => s.trim()).filter(Boolean)) {
      await pool.query(statement);
    }
    console.log('087 完成');
  } finally {
    await pool.end();
  }
})().catch((err) => {
  console.error('087 失败:', err.message);
  process.exit(1);
});
