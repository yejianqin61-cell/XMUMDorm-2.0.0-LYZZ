// 只跑 089（二手留言与点赞）。可重复执行。
const fs = require('fs');
const path = require('path');
const { pool } = require('../database');

(async () => {
  const sql = fs.readFileSync(path.join(__dirname, '..', 'migrations', '089_marketplace_comments_likes.sql'), 'utf8').replace(/^--.*$/gm, '');
  try {
    for (const statement of sql.split(';').map((s) => s.trim()).filter(Boolean)) {
      await pool.query(statement);
    }
    console.log('089 完成');
  } finally {
    await pool.end();
  }
})().catch((err) => {
  console.error('089 失败:', err.message);
  process.exit(1);
});
