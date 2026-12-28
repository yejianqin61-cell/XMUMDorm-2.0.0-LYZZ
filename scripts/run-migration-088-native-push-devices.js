// 只跑 088（原生推送设备表）。可重复执行。
const fs = require('fs');
const path = require('path');
const { pool } = require('../database');

(async () => {
  const sql = fs.readFileSync(path.join(__dirname, '..', 'migrations', '088_native_push_devices.sql'), 'utf8').replace(/^--.*$/gm, '');
  try {
    for (const statement of sql.split(';').map((s) => s.trim()).filter(Boolean)) {
      await pool.query(statement);
    }
    console.log('088 完成');
  } finally {
    await pool.end();
  }
})().catch((err) => {
  console.error('088 失败:', err.message);
  process.exit(1);
});
