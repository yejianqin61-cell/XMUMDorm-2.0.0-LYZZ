/**
 * 预览库种子数据（#204）。只由 scripts/preview-backend.js 调用。
 *
 * 可重复跑：账号按邮箱 upsert，内容只在该账号还没有同类内容时插入。
 * 全部是虚构数据；⛔ 不从生产库拷任何行。
 */
const crypto = require('crypto');
const bcrypt = require('bcryptjs');

const ACCOUNTS = [
  { key: 'tester', email: 'preview.tester@xmu.edu.my', username: 'preview_tester', studentId: 'PREVIEW0001', role: 'student', nickname: 'Preview Tester' },
  { key: 'peer', email: 'preview.peer@xmu.edu.my', username: 'preview_peer', studentId: 'PREVIEW0002', role: 'student', nickname: '隔壁同学' },
  { key: 'admin', email: 'preview.admin@xmu.edu.my', username: 'preview_admin', studentId: 'PREVIEW0000', role: 'admin', nickname: '预览管理员' },
];

const newPassword = () => `Pv${crypto.randomBytes(6).toString('hex')}`;

async function one(conn, sql, params) {
  const [rows] = await conn.query(sql, params);
  return rows[0] || null;
}

async function upsertAccount(conn, account, password) {
  const hash = await bcrypt.hash(password, 10);
  const found = await one(conn, 'SELECT id FROM users WHERE email = ? OR username = ?', [account.email, account.username]);
  if (found) {
    await conn.query(
      'UPDATE users SET email = ?, student_id = ?, password_hash = ?, role = ?, email_verified = 1, nickname = ? WHERE id = ?',
      [account.email, account.studentId, hash, account.role, account.nickname, found.id],
    );
    return found.id;
  }
  const [result] = await conn.query(
    'INSERT INTO users (student_id, dorm_id, username, email, password_hash, role, email_verified, nickname) VALUES (?, ?, ?, ?, ?, ?, 1, ?)',
    [account.studentId, `PV-${account.studentId}`, account.username, account.email, hash, account.role, account.nickname],
  );
  return result.insertId;
}

/** owner 名下该表没有任何行时才执行插入 */
async function seedOnce(conn, table, ownerColumn, ownerId, insert) {
  const row = await one(conn, `SELECT COUNT(*) AS n FROM \`${table}\` WHERE \`${ownerColumn}\` = ?`, [ownerId]);
  if (Number(row.n) > 0) return 0;
  await insert();
  return 1;
}

async function seedContent(conn, ids) {
  const { tester, peer, admin } = ids;
  let added = 0;

  added += await seedOnce(conn, 'posts', 'user_id', peer, () => conn.query(
    'INSERT INTO posts (user_id, title, content, type) VALUES (?, ?, ?, ?), (?, ?, ?, ?)',
    [peer, '图书馆几点关门？', '考试周想多待一会儿，有人知道吗。', 'normal',
      peer, '拼单奶茶', '下午三点 D6 楼下，还差两个人。', 'normal'],
  ));
  added += await seedOnce(conn, 'posts', 'user_id', admin, () => conn.query(
    'INSERT INTO posts (user_id, title, content, type) VALUES (?, ?, ?, ?)',
    [admin, '预览环境公告', '这里的数据都是假的，可以随便改。', 'announcement'],
  ));
  added += await seedOnce(conn, 'confessions', 'user_id', peer, () => conn.query(
    'INSERT INTO confessions (user_id, content) VALUES (?, ?)',
    [peer, '今天食堂阿姨多给了我一勺菜，开心。'],
  ));

  const category = await one(conn, 'SELECT id FROM marketplace_categories ORDER BY id LIMIT 1');
  if (category) {
    added += await seedOnce(conn, 'marketplace_items', 'seller_user_id', peer, () => conn.query(
      'INSERT INTO marketplace_items (category_id, seller_user_id, title, description, price, status) VALUES (?, ?, ?, ?, ?, ?)',
      [category.id, peer, '二手台灯', '用了一学期，灯泡新换过。', 25, 'on_sale'],
    ));
  }
  added += await seedOnce(conn, 'errands', 'owner_user_id', peer, () => conn.query(
    'INSERT INTO errands (owner_user_id, title, description, reward, location) VALUES (?, ?, ?, ?, ?)',
    [peer, '帮取快递', '快递在南门驿站，小件。', 3, '南门驿站'],
  ));

  const region = await one(conn, 'SELECT id FROM regions ORDER BY sort_order, id LIMIT 1');
  if (region) {
    added += await seedOnce(conn, 'shops', 'user_id', admin, async () => {
      const [shop] = await conn.query(
        'INSERT INTO shops (user_id, region_id, name, opening_hours) VALUES (?, ?, ?, ?)',
        [admin, region.id, '预览小食堂', '10:00-20:00'],
      );
      await conn.query(
        'INSERT INTO products (shop_id, name, description, price) VALUES (?, ?, ?, ?), (?, ?, ?, ?)',
        [shop.insertId, '椰浆饭', '招牌款', 6.5, shop.insertId, '冰拉茶', '少糖可选', 2.5],
      );
    });
  }
  return { added, tester };
}

/**
 * @param {import('mysql2/promise').Connection} conn 预览库连接
 * @param {object} saved 之前写出的 test-account.json（复用密码）
 * @returns {Promise<{file: object, added: number}>} 要写回磁盘的账号信息与新增内容组数
 */
async function seed(conn, saved = {}) {
  const ids = {};
  const accounts = {};
  for (const account of ACCOUNTS) {
    // 兼容旧格式：文件顶层就是 tester
    const previous = saved.accounts?.[account.key] || (account.key === 'tester' ? saved : null);
    const password = previous?.password || newPassword();
    ids[account.key] = await upsertAccount(conn, account, password);
    accounts[account.key] = { id: ids[account.key], email: account.email, username: account.username, password, role: account.role };
  }
  const { added } = await seedContent(conn, ids);
  return {
    added,
    file: {
      ...accounts.tester,
      studentId: ACCOUNTS[0].studentId,
      note: '仅存在于本机预览库；随 app/.preview 一起被 gitignore',
      accounts,
    },
  };
}

module.exports = { seed, ACCOUNTS };
