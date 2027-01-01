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
    await conn.query("CREATE TABLE users(id INT PRIMARY KEY,status VARCHAR(30) DEFAULT 'active',role VARCHAR(30),username VARCHAR(50)) ENGINE=InnoDB; CREATE TABLE notifications(id INT AUTO_INCREMENT PRIMARY KEY,user_id INT,type VARCHAR(50),post_id INT,comment_id INT,from_user_id INT,extra JSON); INSERT INTO users(id,role) VALUES (1,'student'),(2,'merchant'),(3,'admin'),(4,'merchant'); UPDATE users SET username=CONCAT('user',id)");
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
    api = (method, url, user = 1) => request(app)[method](`/api/shop${url}`).set('Authorization', `Bearer ${jwt.sign({ id: user, role: { 2: 'merchant', 3: 'admin', 4: 'merchant' }[user] || 'student' }, process.env.JWT_SECRET)}`);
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

  test('096 没跑：照常下单；取消说明原因；过期任务不报错。096 可重复执行，旧单永不自动取消', async () => {
    const [before] = await query('SELECT * FROM shop_orders');
    expect(before.pay_by).toBeUndefined();
    expect((await api('patch', `/admin/orders/${before.id}/status`, 2).send({ status: 'cancelled', reason: '测试' })).body).toMatchObject({ code: 'SHOP_MIGRATION_PENDING' });
    expect((await query('SELECT status FROM shop_orders'))[0].status).toBe('pending_verification');
    await require('../../services/shopNotify').runUnpaidExpiry();
    const conn = await mysql.createConnection({ ...connect, database: schema, multipleStatements: true });
    await conn.query(migration('096_shop_order_lifecycle.sql')); await conn.query(migration('096_shop_order_lifecycle.sql')); await conn.end();
    expect(await s.expireUnpaid(query, `${day(300)} 00:00:00`)).toEqual([]);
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

  test('删时段、改时间、删店都不会丢掉已有订单', async () => {
    await query('UPDATE shop_slots SET deleted_at=NOW() WHERE deleted_at IS NULL');
    await api('post', '/admin/special-slots/bulk', 2).send(slotBody({ delivery_date: day(10), delivery_date_end: day(12) }));
    const slots = (await catalog()).slots;
    await fillCart();
    const order = (await buy(slots[0].id, 'delete-slot-order-1')).body.data.order;
    const mine = async () => (await api('get', '/admin/special-slots', 2)).body.data;
    expect((await mine()).find(slot => slot.id === slots[0].id)).toMatchObject({ order_count: 1, active_orders: 1 });
    // 有单：配送时间锁住，接单时间能改；没单的不能改成重复时段
    const put = (id, body) => api('put', `/admin/special-slots/${id}`, 2).send(slotBody(body));
    expect((await put(slots[0].id, { delivery_date: day(10), delivery_end: '21:00' })).status).toBe(409);
    expect((await put(slots[0].id, { delivery_date: day(10), order_close_time: '21:00' })).status).toBe(200);
    expect((await put(slots[1].id, { delivery_date: day(12) })).status).toBe(409);
    const removed = await api('post', '/admin/special-slots/delete', 2).send({ ids: [slots[0].id, slots[1].id] });
    expect(removed.body.data).toEqual({ deleted: 2, active_orders: 1 });
    expect((await catalog()).slots.map(slot => slot.id)).toEqual([slots[2].id]);
    await fillCart();
    expect((await buy(slots[0].id, 'delete-slot-order-2')).status).toBe(409);
    expect((await api('get', '/admin/orders', 2)).body.data.orders.map(item => item.id)).toContain(order.id);
    // 删掉的时段可以重新开放
    expect((await api('post', '/admin/special-slots/bulk', 2).send(slotBody({ delivery_date: day(10), delivery_date_end: day(10) }))).body.data).toMatchObject({ created: 1, updated: 0 });
    // 删店：有未完成订单时拦下；都取消后能删，学生仍看得到原订单
    expect((await api('delete', '/admin/store', 2)).status).toBe(409);
    await query("UPDATE shop_orders SET status='cancelled'");
    expect((await api('delete', '/admin/store', 2)).status).toBe(200);
    expect((await api('get', `/orders/${order.id}`)).body.data.id).toBe(order.id);
    expect((await api('get', '/orders')).body.data.orders.length).toBeGreaterThan(0);
    expect((await api('get', '/cart')).status).toBe(404);
    expect((await request(app).get('/api/shop/catalog')).status).toBe(404);
    await query('UPDATE shop_merchants SET enabled=1,deleted_at=NULL');
  });

  test('改库存：期间卖出过就不覆盖', async () => {
    await query('UPDATE shop_products SET stock=47 WHERE id=1');
    expect((await api('patch', '/admin/products/1/stock', 2).send({ stock: 60, expected_stock: 50 })).status).toBe(409);
    expect((await api('patch', '/admin/products/1/stock', 2).send({ stock: 60, expected_stock: 47 })).status).toBe(200);
    expect((await query('SELECT stock FROM shop_products WHERE id=1'))[0].stock).toBe(60);
  });

  test('截单已过的不让开放', async () => {
    const res = await api('post', '/admin/special-slots/bulk', 2).send(slotBody({ order_open_at: `${day(-3)}T09:00`, order_close_days: 7 }));
    expect(res.status).toBe(400);
  });

  describe('096：付款期限、取消、退款', () => {
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
    const one = async id => (await query('SELECT * FROM shop_orders WHERE id=?', [id]))[0];
    const stock = async () => (await query('SELECT stock FROM shop_products WHERE id=1'))[0].stock;
    const status = (id, value, extra) => api('patch', `/admin/orders/${id}/status`, 2).send({ status: value, ...extra });
    const upload = id => api('post', `/orders/${id}/proof`).attach('proof', png, { filename: 'a.png', contentType: 'image/png' });
    const events = async type => { await new Promise(resolve => setTimeout(resolve, 50)); return (await query('SELECT user_id,extra FROM notifications WHERE type=? ORDER BY id', [type])).map(row => ({ user: row.user_id, ...row.extra })); };
    let slots, serial = 0;
    const order = async (slotId = slots[0].id) => { await fillCart(); const res = await buy(slotId, `lifecycle-order-key-${++serial}`); expect(res.status).toBe(201); return res.body.data.order; };

    beforeAll(async () => {
      await query('UPDATE shop_slots SET deleted_at=NOW() WHERE deleted_at IS NULL');
      await query('UPDATE shop_products SET stock=100 WHERE id=1');
      await api('post', '/admin/special-slots/bulk', 2).send(slotBody({ delivery_date: day(20), delivery_date_end: day(23) }));
      slots = (await catalog()).slots;
    });

    test('学生：看到期限，改地址，取消后库存退回；传了截图就不能自己取消', async () => {
      const left = await stock();
      const first = await order();
      const hours = (Date.parse(`${first.pay_by.replace(' ', 'T')}Z`) - Date.parse(`${s.campusNow().replace(' ', 'T')}Z`)) / 3600000;
      expect(hours).toBeGreaterThan(23.9); expect(hours).toBeLessThanOrEqual(24);
      const address = { contact_name: 'New', contact: '2', building: 'D6', room: '9' };
      expect((await api('put', `/orders/${first.id}/address`).send(address)).status).toBe(200);
      expect((await api('put', `/orders/${first.id}/address`).send({ ...address, room: '' })).status).toBe(400);
      expect((await api('get', `/orders/${first.id}`)).body.data).toMatchObject({ address_json: address, pay_by: first.pay_by, batch: null, merchant: { slug: 'water-home' } });
      expect((await api('post', `/orders/${first.id}/cancel`, 4)).status).toBe(404);
      expect((await api('post', `/orders/${first.id}/cancel`)).body.data).toMatchObject({ status: 'cancelled', cancelled_by: 'student' });
      expect(await stock()).toBe(left);
      expect((await api('post', `/orders/${first.id}/cancel`)).status).toBe(409);
      expect(await stock()).toBe(left);
      const second = await order();
      expect((await upload(second.id)).status).toBe(200); expect((await upload(second.id)).status).toBe(200);
      expect(await events('shop_order_new')).toEqual([expect.objectContaining({ user: 2, orderId: second.id, count: 1 })]);
      expect((await api('post', `/orders/${second.id}/cancel`)).status).toBe(409);
    });

    test('过期：只取消到期且没传截图的，通知学生，重复跑不重复退库存', async () => {
      const [unpaid, paid, fresh] = [await order(), await order(), await order()];
      await upload(paid.id);
      await query('UPDATE shop_orders SET pay_by=? WHERE id IN (?,?)', [`${day(-1)} 00:00:00`, unpaid.id, paid.id]);
      const left = await stock();
      const { runUnpaidExpiry } = require('../../services/shopNotify');
      await Promise.all([runUnpaidExpiry(), runUnpaidExpiry()]); await runUnpaidExpiry();
      expect(await one(unpaid.id)).toMatchObject({ status: 'cancelled', cancelled_by: 'system', refund_status: null });
      expect((await one(paid.id)).status).toBe('pending_verification'); expect((await one(fresh.id)).status).toBe('pending_verification');
      expect(await stock()).toBe(left + 1);
      expect((await events('shop_order_update')).filter(e => e.event === 'expired')).toEqual([expect.objectContaining({ user: 1, targetId: unpaid.id, targetPath: `/shop/store/water-home/orders/${unpaid.id}` })]);
      // 期限过了再删截图：留时间重传，不会马上被取消
      await api('delete', `/orders/${paid.id}/proof`); await runUnpaidExpiry();
      expect((await one(paid.id)).status).toBe('pending_verification');
    });

    test('商家：取消要写原因，已收款的标待退款，退款后才能删；点错能退回一步', async () => {
      const paid = await order(); await upload(paid.id);
      expect((await status(paid.id, 'confirmed')).status).toBe(200);
      expect((await status(paid.id, 'preparing')).status).toBe(200);
      const back = from => api('post', `/admin/orders/${paid.id}/step-back`, 2).send({ from });
      expect((await back('preparing')).body.data.status).toBe('confirmed');
      expect((await back('preparing')).status).toBe(409); expect((await back('confirmed')).status).toBe(409);
      expect((await status(paid.id, 'cancelled')).status).toBe(400);
      expect((await status(paid.id, 'cancelled', { reason: '缺货', paid: false })).body.data).toMatchObject({ cancelled_by: 'merchant', cancel_reason: '缺货', refund_status: 'due' });
      expect((await api('get', '/admin/orders?view=refund_due', 2)).body.data.orders.map(o => o.id)).toEqual([paid.id]);
      expect((await api('delete', `/admin/orders/${paid.id}`, 2)).status).toBe(409);
      expect((await api('post', `/admin/orders/${paid.id}/refunded`, 1)).status).toBe(403);
      expect((await api('post', `/admin/orders/${paid.id}/refunded`, 2)).body.data.refund_status).toBe('done');
      expect((await api('post', `/admin/orders/${paid.id}/refunded`, 2)).status).toBe(409);
      expect((await api('delete', `/admin/orders/${paid.id}`, 2)).status).toBe(200);
      expect((await events('shop_order_update')).filter(e => e.targetId === paid.id).map(e => e.event)).toEqual(['confirmed', 'cancelled', 'refunded']);
      const fake = await order(); await upload(fake.id);
      expect((await status(fake.id, 'cancelled', { reason: '没收到钱', paid: false })).body.data.refund_status).toBeNull();
      const none = await order();
      expect((await status(none.id, 'cancelled', { reason: '重复' })).body.data.refund_status).toBeNull();
    });

    test('筛选、备货不算没付款的单、单量上限', async () => {
      const mine = (path = '') => api('get', `/admin/orders${path}`, 2).then(res => res.body.data);
      await query("UPDATE shop_orders SET status='completed' WHERE status<>'cancelled'");
      const a = await order(slots[1].id);
      expect((await mine()).prep).toEqual([]);
      await upload(a.id);
      expect((await mine()).prep).toEqual([expect.objectContaining({ quantity: 1 })]);
      expect((await mine(`?date=${slots[1].delivery_date}`)).orders.map(o => o.id)).toEqual([a.id]);
      expect((await mine('?view=to_verify&building=a')).orders.map(o => o.id)).toEqual([a.id]);
      expect((await mine('?building=%25')).orders).toEqual([]);
      expect((await mine('?view=unpaid')).orders).toEqual([]);
      expect((await api('get', '/admin/orders?view=nope', 2)).status).toBe(400);
      const [target] = (await api('get', '/admin/special-slots', 2)).body.data.filter(slot => slot.id === slots[1].id);
      expect(target.past).toBe(false);
      expect((await api('put', `/admin/special-slots/${slots[1].id}`, 2).send(slotBody({ delivery_date: slots[1].delivery_date, capacity: '1' }))).status).toBe(200);
      expect((await catalog()).slots.map(slot => slot.id)).not.toContain(slots[1].id);
      await fillCart(); expect((await buy(slots[1].id, 'over-capacity-key-1')).status).toBe(409);
    });

    test('多日单：付款总额按还没核实的算，截图只提醒商家一次', async () => {
      await query("UPDATE shop_products SET category='water' WHERE id=1"); await fillCart();
      const res = await api('post', '/orders/days').set('Idempotency-Key', 'multi_day-order-key-1').send({ address: { contact_name: 'D', contact: '1', building: 'A', room: '1' }, slot_ids: [slots[0].id, slots[2].id, slots[3].id], expected_total_cents: 1800, payment_method: 'qr' });
      const id = res.body.data.order.id;
      expect((await one(id)).pay_by).not.toBeNull();
      expect((await api('get', `/orders/${id}`)).body.data.batch).toEqual({ count: 3, total_cents: 1800 });
      await api('post', `/orders/${id + 1}/cancel`);
      expect((await api('get', `/orders/${id}`)).body.data.batch).toEqual({ count: 2, total_cents: 1200 });
      await upload(id);
      expect((await events('shop_order_new')).at(-1)).toMatchObject({ orderId: id, count: 2 });
      expect((await api('get', '/my-orders')).body.data.orders[0]).toMatchObject({ has_proof: 1, merchant: { slug: 'water-home', name_zh: '水站' } });
    });

    test('多日单：改收货信息整批一起改，已核实的不动；商家看到整批金额；楼栋不分大小写', async () => {
      await query("UPDATE shop_orders SET status='completed' WHERE status<>'cancelled'"); await fillCart();
      const address = { contact_name: 'D', contact: '1', building: 'd6', room: '1' };
      const first = (await api('post', '/orders/days').set('Idempotency-Key', 'multi_day-order-key-2').send({ address, slot_ids: [slots[0].id, slots[2].id, slots[3].id], expected_total_cents: 1800, payment_method: 'qr' })).body.data.order.id;
      await upload(first);
      expect((await status(first + 2, 'confirmed')).status).toBe(200);
      expect((await api('put', `/orders/${first}/address`).send({ ...address, building: 'D6', room: '2' })).status).toBe(200);
      expect((await Promise.all([0, 1, 2].map(n => one(first + n)))).map(row => row.address_json.room)).toEqual(['2', '2', '1']);
      const { orders, prep } = (await api('get', '/admin/orders', 2)).body.data;
      expect(orders.find(o => o.id === first + 1).paid_batch).toEqual({ count: 3, total_cents: 1800 });
      expect(orders.find(o => o.slot_id === slots[1].id).paid_batch).toBeNull();
      expect(prep.map(line => [line.slot.delivery_date, line.building])).toEqual([slots[0], slots[2], slots[3]].map(item => [item.delivery_date, 'D6']));
    });

    test('下单成功但没收到结果，店铺随后停业：重试和查询都拿回原订单，不会重复扣库存', async () => {
      await fillCart(); const made = (await buy(slots[0].id, 'lost-response-key-1')).body.data.order; const left = await stock();
      await query('UPDATE shop_merchants SET enabled=0');
      const again = await buy(slots[0].id, 'lost-response-key-1');
      expect([again.status, again.body.data?.order.id, again.body.data?.replayed]).toEqual([200, made.id, true]);
      expect((await api('get', '/requests/lost-response-key-1')).body.data).toEqual({ id: made.id });
      expect(await stock()).toBe(left);
      await query('UPDATE shop_merchants SET enabled=1');
    });

    test('特殊符号原样保存；漏填说明是哪一项；停售商品不计入合计', async () => {
      await query('UPDATE shop_products SET price_cents=600 WHERE id=1');
      const link = 'https://pay.example.com/p?shop=1&type=2';
      expect((await api('put', '/admin/settings', 2).send({ payment_methods: [{ id: 'qr', name_zh: 'A&B <b>收款</b>', name_en: 'QR', qr_url: '', payment_url: link }] })).status).toBe(200);
      expect((await api('get', '/admin/settings', 2)).body.data.payment_methods[0]).toMatchObject({ name_zh: 'A&B 收款', payment_url: link });
      const made = await order(slots[0].id);
      expect(made.payment_json.selected_method.payment_url).toBe(link);
      expect((await api('put', `/orders/${made.id}/address`).send({ contact_name: 'Tom & Jo', contact: '1', building: 'A', room: '1' })).body.data.address_json.contact_name).toBe('Tom & Jo');
      expect((await api('put', `/orders/${made.id}/address`).send({ contact_name: 'T', contact: '1', building: 'A', room: ' ' })).body.message).toContain('房间号');
      await fillCart(); expect((await api('get', '/cart')).body.data.total_cents).toBe(600);
      await query('UPDATE shop_products SET sold_out=1 WHERE id=1'); expect((await api('get', '/cart')).body.data.total_cents).toBe(0);
      expect((await api('put', '/cart/1').send({ quantity: 1 })).body.message).toContain('停售');
      await query('UPDATE shop_products SET sold_out=0 WHERE id=1');
      expect((await api('put', '/cart/1').send({ quantity: 99 })).status).toBe(409);
    });

    test('正好 20 张订单时没有下一页；商家删光收款方式后不能再用旧方式下单', async () => {
      const { n } = (await query('SELECT COUNT(*) AS n FROM shop_orders WHERE user_id=1'))[0];
      for (let i = n; i < 20; i++) await order(slots[0].id);
      if (n <= 20) expect((await api('get', '/orders')).body.data).toMatchObject({ has_more: false });
      for (let i = Math.max(n, 20); i < 21; i++) await order(slots[0].id);
      expect((await api('get', '/my-orders')).body.data).toMatchObject({ has_more: true });
      const saved = (await query('SELECT payment_methods FROM shop_settings WHERE id=1'))[0].payment_methods;
      await query("UPDATE shop_settings SET payment_methods='[]'"); await fillCart();
      expect((await buy(slots[0].id, 'method-removed-key-1')).status).toBe(400);
      await query('UPDATE shop_settings SET payment_methods=?', [JSON.stringify(saved)]);
    });

    test('商品停售、恢复、删除；店铺信息', async () => {
      const product = async () => (await catalog()).products.find(p => p.id === 1);
      expect((await api('patch', '/admin/products/1/sold-out', 2).send({ sold_out: true })).status).toBe(200); expect((await product()).sold_out).toBe(1);
      expect((await api('patch', '/admin/products/1/sold-out', 2).send({ sold_out: false })).status).toBe(200); expect((await product()).sold_out).toBe(0);
      expect((await api('delete', '/admin/products/1', 1)).status).toBe(403);
      expect((await api('delete', '/admin/products/1', 2)).status).toBe(200); expect(await product()).toBeUndefined();
      expect((await api('delete', '/admin/products/1', 2)).status).toBe(404);
      await query('UPDATE shop_products SET deleted_at=NULL WHERE id=1');
      const info = { name_zh: '新水站', name_en: 'New Water', contact: 'wx-1', notice_zh: '周日休息', notice_en: '' };
      expect((await api('put', '/admin/store', 2).send(info)).status).toBe(200);
      expect((await api('get', '/admin/store', 2)).body.data).toMatchObject(info);
      expect(await catalog()).toMatchObject({ merchant: { name_zh: '新水站', contact: 'wx-1' }, settings: { delivery_notice_zh: '周日休息', has_payment_methods: true } });
      expect((await api('put', '/admin/store', 2).send({ ...info, name_zh: '' })).status).toBe(400);
    });

    test('管理员：停用后商家仍能处理订单；换店主；恢复误删的店', async () => {
      const open = await order();
      expect((await api('patch', '/admin/stores/1', 2).send({ enabled: false })).status).toBe(403);
      expect((await api('patch', '/admin/stores/1', 3).send({ enabled: false })).status).toBe(200);
      expect((await request(app).get('/api/shop/catalog')).status).toBe(404);
      await fillCart(); expect((await buy(slots[0].id, 'disabled-store-key-1')).status).toBe(409);
      expect((await api('get', '/my-merchants', 2)).body.data).toEqual([expect.objectContaining({ slug: 'water-home', enabled: 0 })]);
      expect((await status(open.id, 'cancelled', { reason: '停业' })).status).toBe(200);
      await api('patch', '/admin/stores/1', 3).send({ enabled: true });
      const owner = username => api('put', '/admin/stores/1/owner', 3).send({ username });
      expect((await owner('user1')).status).toBe(404); expect((await owner('user4')).status).toBe(200);
      expect((await api('get', '/admin/store', 2)).status).toBe(403); expect((await api('get', '/admin/store', 4)).status).toBe(200);
      await owner('user2');
      expect((await api('post', '/admin/stores/1/restore', 3)).status).toBe(404);
      await query('UPDATE shop_merchants SET enabled=0,deleted_at=NOW()');
      expect((await api('get', '/admin/stores', 3)).body.data).toEqual([expect.objectContaining({ id: 1, owners: 'user2', deleted_at: expect.any(String) })]);
      expect((await api('post', '/admin/stores/1/restore', 3)).status).toBe(200);
      expect((await catalog()).merchant.slug).toBe('water-home');
      expect((await api('post', '/merchant-accounts', 2).send({})).status).toBe(404);
    });
  });
});
