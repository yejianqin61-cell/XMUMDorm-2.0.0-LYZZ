// 只跑 091（信箱索引）。可重复执行：索引已存在时跳过。
const fs = require('fs');
const path = require('path');
const { pool } = require('../database');

(async () => {
  const sql = fs.readFileSync(path.join(__dirname, '..', 'migrations', '091_notifications_user_time_index.sql'), 'utf8').replace(/^--.*$/gm, '').trim();
  try {
    await pool.query(sql);
    console.log('091 完成');
  } catch (error) {
    if (error.code !== 'ER_DUP_KEYNAME') throw error;
    console.log('091 索引已存在，跳过');
  } finally {
    await pool.end();
  }
})().catch((err) => {
  console.error('091 失败:', err.message);
  process.exit(1);
});
