// 商家设接单时间 → 顾客看到时段 → 下单，走真实路由和真实 MySQL。
// 与 shopCoupons.integration 同一约定：只连本机一次性库，SHOP_COUPON_TEST_DATABASE=coupon_test_xxx 时才跑。
const fs = require('fs'), path = require('path'), mysql = require('mysql2/promise'), express = require('express'), request = require('supertest'), jwt = require('jsonwebtoken');
const schema = process.env.SHOP_COUPON_TEST_DATABASE && `${process.env.SHOP_COUPON_TEST_DATABASE}_window`;
if (schema && !/^coupon_test_[a-z0-9_]+$/.test(schema)) throw Error('DEDICATED_COUPON_TEST_SCHEMA_REQUIRED');
const connect = { host: '127.0.0.1', port: 3308, user: 'root', password: '' };
const migration = file => fs.readFileSync(path.join(__dirname, '../../migrations', file), 'utf8');

(schema ? describe : describe.skip)('接单窗口（真实 MySQL）', () => {
  let pool, app, s, api;
  const query = async (sql, args) => (await pool.execute(sql, args))[0];
  const day = offset => new Date(Date.parse(`${s.campusNow().slice(0, 10)}T00:00:00Z`) + offset * 86400000).toISOString().slice(0, 10);
  const catalog = async () => (await request(app).get('/api/shop/catalog')).body.data;
  const slotBody = extra => ({ delivery_date: day(2), delivery_date_end: day(4), delivery_start: '18:00', delivery_end: '20:00', order_close_days: 1, order_close_time: '22:00', label_zh: '晚间', label_en: 'Evening', ...extra });
  const buy = (slotId, key) => api('post', '/orders').set('Idempotency-Key', key).send({ address: { contact_name: 'Demo', contact: '1', building: 'A', room: '1' }, slot_id: slotId, expected_total_cents: 600, payment_method: 'qr' });
  const fillCart = () => query('INSERT INTO shop_cart_items(user_id,product_id,quantity) VALUES (1,1,1) ON DUPLICATE KEY UPDATE quantity=1,deleted_at=NULL');

  beforeAll(async () => {
    const conn = await mysql.createConnection({ ...connect, multipleStatements: true });
    await conn.query(`DROP DATABASE IF EXISTS \`${schema}\`; CREATE DATABASE \`${schema}\`; USE \`${schema}\``);
    await conn.query("CREATE TABLE users(id INT PRIMARY KEY,status VARCHAR(30) DEFAULT 'active',role VARCHAR(30)) ENGINE=InnoDB; INSERT INTO users(id,role) VALUES (1,'student'),(2,'merchant')");
    await conn.query('CREATE TABLE user_sanctions (id INT PRIMARY KEY,user_id INT,type VARCHAR(20),ends_at DATETIME,revoked_at DATETIME)');
    for (const file of ['071_campus_shop.sql', '072_shop_merchants.sql', '073_daily_delivery_schedule.sql', '074_special_date_delivery_slots.sql', '075_shop_store_soft_delete.sql', '085_shop_order_archive.sql', '086_account_deletion.sql']) await conn.query(migration(file));
    await conn.query("INSERT INTO shop_merchants(id,slug,name_zh,name_en) VALUES (1,'water-home','水站','Water'); INSERT INTO shop_merchant_members(merchant_id,user_id) VALUES (1,2)");
    await conn.query("INSERT INTO shop_settings(id,delivery_notice_zh,delivery_notice_en,payment_zh,payment_en,payment_methods) VALUES (1,'','','','',?)", [JSON.stringify([{ id: 'qr', name_zh: '收款', name_en: 'QR', qr_url: '/q.png' }])]);
    await conn.query("INSERT INTO shop_products(id,merchant_id,category,name_zh,name_en,spec_zh,spec_en,description_zh,description_en,image_url,price_cents,stock) VALUES (1,1,'water','水','Water','','','','','/w.png',600,50)");
    await conn.end();
    // 与 database.js 一致：不开 dateStrings，DATETIME 会读成 Date
    pool = mysql.createPool({ ...connect, database: schema, connectionLimit: 5 });
    jest.resetModules();
    jest.doMock('../../database', () => ({ query, pool }));
    jest.doMock('../../services/auditLog', () => ({ logAudit: jest.fn() }));
    process.env.JWT_SECRET ||= 'test-secret-for-order-window';
    s = require('../../services/shop');
    app = express(); app.use(express.json()); app.use('/api/shop', require('../../routes/shop'));
    api = (method, url, user = 1) => request(app)[method](`/api/shop${url}`).set('Authorization', `Bearer ${jwt.sign({ id: user, role: user === 2 ? 'merchant' : 'student' }, process.env.JWT_SECRET)}`);
  }, 60000);
  afterAll(async () => { await pool?.query(`DROP DATABASE IF EXISTS \`${schema}\``); await pool?.end(); });

  test('095 没跑：旧时段照常能提前下单，新建时段说明原因；095 可重复执行', async () => {
    await query("INSERT INTO shop_slots(merchant_id,delivery_date,delivery_start,delivery_end,label_zh,label_en,cutoff_at,capacity,is_special) VALUES (1,?,'18:00','20:00','旧 18:00-20:00','Old 18:00-20:00',?,100,1)", [day(1), `${day(1)} 18:00:00`]);
    const before = await catalog();
    expect(before.slots).toEqual([expect.objectContaining({ order_state: 'open', order_close_at: `${day(1)} 20:00:00` })]);
    expect((await api('post', '/admin/special-slots/bulk', 2).send(slotBody())).status).toBe(503);
    const conn = await mysql.createConnection({ ...connect, database: schema, multipleStatements: true });
    await conn.query(migration('095_shop_slot_order_window.sql')); await conn.query(migration('095_shop_slot_order_window.sql')); await conn.end();
    expect((await catalog()).slots).toHaveLength(1);
    await fillCart();
    expect((await buy(before.slots[0].id, 'legacy-slot-order-1')).status).toBe(201);
  });

  test('开放三天 → 顾客看到并下单 → 暂停后看不到也下不了 → 恢复', async () => {
    const opened = await api('post', '/admin/special-slots/bulk', 2).send(slotBody());
    expect(opened.body.data).toMatchObject({ created: 3, updated: 0 });
    const slots = (await catalog()).slots.filter(slot => slot.delivery_date >= day(2));
    expect(slots.map(slot => [slot.delivery_date, slot.order_close_at])).toEqual([2, 3, 4].map(n => [day(n), `${day(n - 1)} 22:00:00`]));
    await fillCart();
    expect((await buy(slots[0].id, 'normal-slot-order-1')).status).toBe(201);
    expect((await api('patch', '/admin/special-slots/all/accepting', 2).send({ accepting: false })).body.data.count).toBe(4);
    expect(await catalog()).toMatchObject({ slots: [], order_window_open: false });
    await fillCart();
    expect((await buy(slots[1].id, 'paused-slot-order-1')).status).toBe(409);
    await api('patch', `/admin/special-slots/${slots[1].id}/accepting`, 2).send({ accepting: true });
    expect((await catalog()).slots.map(slot => slot.id)).toEqual([slots[1].id]);
  });

  test('重新开放同样的日期：更新接单时间，不产生重复时段；未开始接单时报开始时间', async () => {
    const again = await api('post', '/admin/special-slots/bulk', 2).send(slotBody({ order_open_at: `${day(1)}T00:00` }));
    expect(again.body.data).toMatchObject({ created: 0, updated: 3 });
    await api('patch', '/admin/special-slots/all/accepting', 2).send({ accepting: false });
    const mine = (await api('get', '/admin/special-slots', 2)).body.data;
    expect(mine).toHaveLength(4);
    const target = mine.find(slot => slot.delivery_date === day(3));
    await api('patch', `/admin/special-slots/${target.id}/accepting`, 2).send({ accepting: true });
    expect(await catalog()).toMatchObject({ slots: [], next_open_at: `${day(1)} 00:00:00` });
    expect((await buy(target.id, 'early-slot-order-01')).status).toBe(409);
  });

  test('截单已过的不让开放', async () => {
    const res = await api('post', '/admin/special-slots/bulk', 2).send(slotBody({ order_open_at: `${day(-3)}T09:00`, order_close_days: 7 }));
    expect(res.status).toBe(400);
  });
});
