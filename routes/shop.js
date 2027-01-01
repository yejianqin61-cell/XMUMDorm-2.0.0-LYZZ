const express = require('express');
const router = express.Router({ mergeParams: true });
const { query } = require('../database');
const auth = require('../middleware/auth');
const path = require('path');
const multer = require('multer');
const sharp = require('sharp');
const proofUpload = multer({storage:multer.memoryStorage(),limits:{fileSize:5*1024*1024,files:1}});
const { checkBan } = require('../middleware/checkSanction');
const { logAudit } = require('../services/auditLog');
const s = require('../services/shop');
const coupons = require('../services/shopCoupons');
const notify = require('../services/shopNotify');
const rateLimit = require('express-rate-limit');
const wrap = fn => async (req, res) => {
  try { await fn(req, res); }
  catch (err) {
    // 迁移 096 还没跑：说清楚原因，不报「商城暂时不可用」
    if (err.code === 'ER_BAD_FIELD_ERROR' && !err.status) { err.status = 503; err.publicCode = 'SHOP_MIGRATION_PENDING'; err.message = '这个功能还没启用，请联系管理员 / This feature is not enabled yet'; }
    const status = err.status || (['ER_LOCK_DEADLOCK', 'ER_LOCK_WAIT_TIMEOUT','ER_DUP_ENTRY'].includes(err.code) ? 409 : 500);
    // 带数据库错误码的也记：漏跑迁移时接口回的是 503，不记就没人发现
    if (status === 500 || (err.code && status !== 409)) console.error('[shop]', req.method, req.baseUrl + req.route?.path, err.code || err.name, err.sqlMessage || '');
    res.status(status).json({ status: -1, ...(err.publicCode ? {code:err.publicCode} : {}), message: status === 500 ? '商城暂时不可用，请重试 / Shop unavailable' : (err.status ? err.message : '订单处理中，请重试 / Please retry') });
  }
};
const ok = (res, data) => res.json({ status: 0, data });
const id = value => s.integer(Number(value), 1);
const slotSelect = 'SELECT *, CAST(delivery_date AS CHAR) AS delivery_date, CAST(cutoff_at AS CHAR) AS cutoff_at FROM shop_slots';

// 店铺关闭后，学生仍能看、付、取消自己已有的订单；停用（没删）的店，商家仍能处理订单
const OWN_ORDER = /^\/(orders\/\d+(\/(proof|cancel|address))?|requests\/[\w-]+)\/?$/;
function storeScope(req) {
  // 下单也放行：重试要能拿回原订单，新单由下单流程自己拦
  if (OWN_ORDER.test(req.path) || /^\/orders(\/days)?\/?$/.test(req.path)) return '';
  return /^\/admin(\/|$)/.test(req.path) ? ' AND deleted_at IS NULL' : ' AND enabled = 1 AND deleted_at IS NULL';
}
router.use(async (req, res, next) => {
  try {
    const slug=req.params.slug || 'water-home';
    const rows=await query(`SELECT * FROM shop_merchants WHERE slug = ?${storeScope(req)}`,[slug]);
    if (!rows[0]) return res.status(404).json({status:-1,message:'商户不存在 / Store not found'});
    req.merchant=rows[0]; next();
  } catch (err) { console.error('[shop] store', err.code || err.name); res.status(500).json({status:-1,message:'商户暂不可用 / Store unavailable'}); }
});
router.get('/catalog', wrap(async (req, res) => {
  const [products, specialSlots, settings] = await Promise.all([
    query('SELECT * FROM shop_products WHERE merchant_id = ? AND deleted_at IS NULL ORDER BY category, id', [req.merchant.id]),
    query(`${slotSelect} WHERE merchant_id = ? AND is_special = 1 AND deleted_at IS NULL AND enabled = 1 AND delivery_date >= ? ORDER BY delivery_date, delivery_start`, [req.merchant.id, s.campusNow().slice(0,10)]),
    query('SELECT * FROM shop_settings WHERE id = ?', [req.merchant.id]),
  ]);
  const counts = await query("SELECT slot_id, COUNT(*) AS n FROM shop_orders WHERE merchant_id = ? AND status <> 'cancelled' GROUP BY slot_id", [req.merchant.id]);
  const used = new Map(counts.map(c => [c.slot_id, c.n]));
  const paymentMethods = s.paymentMethods(settings[0]?.payment_methods);
  const now = s.campusNow();
  const openSlots = specialSlots.map(t => s.describeSlot(t, now)).filter(t => (used.get(t.id) || 0) < t.capacity);
  const availableSlots = openSlots.filter(t => t.order_state === 'open');
  const nextOpenAt = openSlots.filter(t => t.order_state === 'upcoming').map(t => t.order_open_at).sort()[0] || null;
  const setting = settings[0] ? { ...settings[0],
    has_payment_methods: paymentMethods.length > 0,
    payment_methods: availableSlots.length ? paymentMethods : [],
    delivery_zones: [],
  } : null;
  // upcoming_*：已装的 App 靠它显示多日订水，与 slots 同一份数据
  ok(res, { merchant:req.merchant, products, upcoming_slots: availableSlots, upcoming_payment_methods: availableSlots.length ? paymentMethods : [], categories: s.CATEGORIES, coupons_enabled:await coupons.ready(), has_scheduled_slots: specialSlots.length > 0, order_window_open: availableSlots.length > 0, next_open_at: nextOpenAt, slots: availableSlots, settings: setting });
}));
router.use(auth, checkBan);
const quoteLimitResponse = (req,res) => res.status(429).json({status:-1,message:'优惠码试算过于频繁，请稍后重试 / Too many coupon attempts'});
router.post('/checkout-quote',
  rateLimit({windowMs:60000,limit:60,standardHeaders:true,legacyHeaders:false,handler:quoteLimitResponse}),
  rateLimit({windowMs:60000,limit:20,keyGenerator:req=>String(req.user.id),standardHeaders:true,legacyHeaders:false,handler:quoteLimitResponse}),
  wrap(async(req,res)=>ok(res,await s.checkout(req.user.id,req.body,'coupon-quote-readonly',req.merchant.id,{quote:true}))));
// Check the current database role even when an old JWT still says admin.
const currentAdmin = async (req, res, next) => {
  try {
    const rows = await query('SELECT role, status FROM users WHERE id = ?', [req.user.id]);
    const membership=await query('SELECT user_id FROM shop_merchant_members WHERE merchant_id = ? AND user_id = ?', [req.merchant.id,req.user.id]);
    if (!rows[0] || rows[0].status === 'deactivated' || (rows[0].role !== 'admin' && !(rows[0].role === 'merchant' && membership.length))) return res.status(403).json({ status: -1, message: '需要管理员权限 / Admin required' });
    next();
  } catch { res.status(500).json({ status: -1, message: '权限校验失败 / Authorization unavailable' }); }
};
router.use('/admin', currentAdmin);
router.use('/admin', (req, res, next) => {
  const route = req.path;
  if (['PUT', 'PATCH', 'POST', 'DELETE'].includes(req.method)) res.on('finish', () => {
    if (res.statusCode >= 200 && res.statusCode < 300) void logAudit({
      userId: req.user.id, role: req.user.role, action: 'SHOP_ADMIN_WRITE', targetType: 'shop',
      targetId: Number(route.match(/\/(\d+)(?:\/|$)/)?.[1]) || null,
      meta: { method: req.method, route, merchantId:req.merchant.id },
    });
  });
  next();
});
router.get('/admin/settings', wrap(async (req,res)=>{
  const rows=await query('SELECT id,payment_methods FROM shop_settings WHERE id = ?', [req.merchant.id]);
  const methods=s.paymentMethods(rows[0]?.payment_methods);
  ok(res,{id:req.merchant.id,payment_methods:methods,has_payment_methods:methods.length>0});
}));
router.get('/admin/coupons',wrap(async(req,res)=>ok(res,await coupons.list(req.merchant.id,req.query))));
router.post('/admin/coupons',wrap(async(req,res)=>ok(res,await coupons.create(req.merchant.id,req.user.id,req.body,req.get('Idempotency-Key')))));
router.patch('/admin/coupons/:id/status',wrap(async(req,res)=>ok(res,await coupons.setStatus(req.merchant.id,id(req.params.id),req.body.status))));
router.get('/admin/coupons/:id/redemptions',wrap(async(req,res)=>ok(res,await coupons.redemptions(req.merchant.id,id(req.params.id),req.query))));
router.get('/admin/store', wrap(async (req,res)=>{
  const [settings]=await query('SELECT delivery_notice_zh,delivery_notice_en FROM shop_settings WHERE id = ?',[req.merchant.id]);
  const {id:merchantId,slug,name_zh,name_en,contact,enabled}=req.merchant;
  ok(res,{id:merchantId,slug,name_zh,name_en,contact:contact||'',enabled:!!enabled,notice_zh:settings?.delivery_notice_zh||'',notice_en:settings?.delivery_notice_en||''});
}));
router.put('/admin/store', wrap(async (req,res)=>{
  const store=[s.text(req.body.name_zh,120),s.text(req.body.name_en,120),s.optionalText(req.body.contact,200)];
  const notices=[s.optionalText(req.body.notice_zh,500),s.optionalText(req.body.notice_en,500)];
  await s.transaction(async conn=>{
    await conn.execute('UPDATE shop_merchants SET name_zh=?,name_en=?,contact=? WHERE id=?',[...store,req.merchant.id]);
    await conn.execute(`INSERT INTO shop_settings (id,delivery_notice_zh,delivery_notice_en,payment_zh,payment_en) VALUES (?,?,?,'','') ON DUPLICATE KEY UPDATE delivery_notice_zh=VALUES(delivery_notice_zh),delivery_notice_en=VALUES(delivery_notice_en)`,[req.merchant.id,...notices]);
  });
  ok(res,{saved:true});
}));
router.delete('/admin/store', wrap(async (req,res)=>{
  await s.deleteStore(req.merchant.id);
  ok(res,{deleted:true});
}));

const productImageUpload=multer({storage:multer.memoryStorage(),limits:{fileSize:5*1024*1024,files:1}});
router.post('/admin/product-images',(req,res,next)=>productImageUpload.single('image')(req,res,err=>err?res.status(400).json({status:-1,message:'请上传不超过5MB的 JPG、PNG 或 WebP 图片'}):next()),wrap(async(req,res)=>{
 if(!req.file)s.fail('请选择 JPG、PNG 或 WebP 图片');
 ok(res,{url:await require('../services/shopProductImage').saveProductImage(req.file,req.merchant.id)});
}));
router.post('/admin/payment-images', (req,res,next)=>proofUpload.single('image')(req,res,err=>err?res.status(400).json({status:-1,message:'图片不能超过 5MB / Maximum 5 MB'}):next()), wrap(async(req,res)=>{
  if(!req.file) s.fail('请选择收款码图片 / Choose a payment QR image');
  let image;
  try {
    const input=sharp(req.file.buffer,{limitInputPixels:16000000});
    const metadata=await input.metadata();
    if(!['jpeg','png','webp'].includes(metadata.format)&&!(metadata.format==='heif'&&metadata.compression==='av1')) throw Error('format');
    image=await input.rotate().resize({width:2400,height:2400,fit:'inside',withoutEnlargement:true}).png().toBuffer();
  } catch { s.fail('请选择有效 JPG、PNG、WebP 或 AVIF 图片 / Invalid image'); }
  const storage=require('../services/objectStorage');
  const objectKey='shop/payment/'+req.merchant.id+'/'+require('crypto').randomBytes(18).toString('hex')+'.png';
  if(storage.isObjectStorageConfigured()){
    const url=storage.publicUrlForKey(objectKey);
    if(!url||!url.startsWith('https://')) s.fail('收款码存储未配置公开 HTTPS 地址 / Public HTTPS storage URL required',503);
    await storage.uploadBuffer({key:objectKey,body:image,contentType:'image/png'});
    return ok(res,{url});
  }
  if(process.env.NODE_ENV==='production'&&!process.env.SHOP_ASSET_DIR) s.fail('请配置收款码持久化存储 / Persistent payment image storage required',503);
  const assetRoot=process.env.SHOP_ASSET_DIR||path.join(__dirname,'../.local/shop-assets');
  const dir=path.join(assetRoot,'payment',String(req.merchant.id));
  await require('fs').promises.mkdir(dir,{recursive:true});
  const name=require('crypto').randomBytes(18).toString('hex')+'.png';
  await require('fs').promises.writeFile(path.join(dir,name),image,{flag:'wx'});
  ok(res,{url:'/api/shop/assets/payment/'+req.merchant.id+'/'+name});
}));
router.delete('/orders/:id/proof', wrap(async(req,res)=>{
  await s.transaction(async conn=>{
    const [orders]=await conn.execute('SELECT * FROM shop_orders WHERE id=? AND user_id=? AND merchant_id=? FOR UPDATE',[id(req.params.id),req.user.id,req.merchant.id]);
    if(!orders[0]) s.fail('订单不存在 / Order not found',404);
    if(orders[0].status!=='pending_verification') s.fail('已核实订单不可删除凭证 / Verified receipts cannot be deleted',409);
    for (const orderId of await s.pendingTargets(conn,orders[0],req.user.id,req.merchant.id)) {
      await conn.execute('DELETE FROM shop_payment_proofs WHERE order_id=?',[orderId]);
      // 期限已过再删截图：留 30 分钟重新上传，免得马上被自动取消
      if (orders[0].pay_by) await conn.execute('UPDATE shop_orders SET pay_by=GREATEST(pay_by,?) WHERE id=?',[s.payDeadline(s.campusNow()),orderId]);
    }
  });
  void logAudit({userId:req.user.id,role:req.user.role,action:'SHOP_PROOF_DELETE',targetType:'shop_order',targetId:id(req.params.id),meta:{merchantId:req.merchant.id}});
  ok(res,{deleted:true});
}));
router.post('/orders/:id/proof', (req,res,next)=>proofUpload.single('proof')(req,res,err=>err?res.status(400).json({status:-1,message:'仅支持不超过 5MB 的图片 / Images must be 5 MB or smaller'}):next()), wrap(async(req,res)=>{
  let b=req.file?.buffer;
  let type=b?.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))?'image/png':b?.[0]===255&&b?.[1]===216&&b?.[2]===255?'image/jpeg':b?.subarray(0,4).toString()==='RIFF'&&b?.subarray(8,12).toString()==='WEBP'?'image/webp':null;
  if(!type&&req.file?.mimetype==='image/avif'){
    try{
      const metadata=await sharp(b,{limitInputPixels:40000000}).metadata();
      if(metadata.format==='heif'&&metadata.compression==='av1'){
        b=await sharp(b,{limitInputPixels:40000000}).rotate().resize({width:2400,height:2400,fit:'inside',withoutEnlargement:true}).jpeg({quality:88}).toBuffer();
        type='image/jpeg';
      }
    }catch{/* Invalid or unsupported images are rejected below. */}
  }
  if(!type) s.fail('请上传 JPG / PNG / WebP 图片；HEIC 照片请先另存为 JPG / Please upload JPG, PNG, or WebP. Convert HEIC photos to JPG first.');
  const uploaded=await s.transaction(async conn=>{
    const [orders]=await conn.execute('SELECT *,EXISTS(SELECT 1 FROM shop_payment_proofs p WHERE p.order_id=shop_orders.id) AS has_proof FROM shop_orders WHERE id=? AND user_id=? AND merchant_id=? FOR UPDATE',[id(req.params.id),req.user.id,req.merchant.id]);
    if(!orders[0]) s.fail('订单不存在 / Order not found',404);
    if(orders[0].status!=='pending_verification') s.fail('仅待核实订单可更新凭证 / Order already verified',409);
    const targets=await s.pendingTargets(conn,orders[0],req.user.id,req.merchant.id);
    for (const orderId of targets) {
      await conn.execute('INSERT INTO shop_payment_proofs (order_id,content_type,image) VALUES (?,?,?) ON DUPLICATE KEY UPDATE content_type=VALUES(content_type),image=VALUES(image)',[orderId,type,b]);
    }
    return Number(orders[0].has_proof)?0:targets.length; // 换截图不重复提醒商家
  });
  if(uploaded)void notify.receiptUploaded(req.merchant,id(req.params.id),uploaded);
  ok(res,{saved:true});
}));
router.get('/orders/:id/proof', wrap(async(req,res)=>{
  const rows=await query('SELECT p.content_type,p.image,o.user_id FROM shop_payment_proofs p JOIN shop_orders o ON o.id=p.order_id WHERE o.id=? AND o.merchant_id=?',[id(req.params.id),req.merchant.id]);
  if(!rows[0]) s.fail('暂无付款截图 / No receipt',404);
  if(rows[0].user_id!==req.user.id){
    const users=await query('SELECT role,status FROM users WHERE id=?',[req.user.id]);
    const members=await query('SELECT user_id FROM shop_merchant_members WHERE merchant_id=? AND user_id=?',[req.merchant.id,req.user.id]);
    if(users[0]?.status==='deactivated'||!(users[0]?.role==='admin'||(users[0]?.role==='merchant'&&members.length))) s.fail('无权查看 / Forbidden',403);
  }
  res.set({'Content-Type':rows[0].content_type,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}).send(rows[0].image);
}));
router.get('/address', wrap(async (req, res) => {
  const rows = await query('SELECT contact_name, contact, building, room FROM shop_addresses WHERE user_id = ?', [req.user.id]);
  ok(res, rows[0] || null);
}));
router.get('/requests/:key', wrap(async (req, res) => {
  if (!/^[\w-]{16,80}$/.test(req.params.key)) s.fail('下单标识无效 / Invalid request key');
  const rows = await query('SELECT id FROM shop_orders WHERE merchant_id = ? AND user_id = ? AND idempotency_key = ?', [req.merchant.id, req.user.id, req.params.key]);
  ok(res, rows[0] || null);
}));
router.get('/cart', wrap(async (req, res) => {
  const items = await query(`SELECT p.*, c.quantity FROM shop_cart_items c JOIN shop_products p ON p.id = c.product_id
    WHERE p.merchant_id = ? AND c.user_id = ? AND c.deleted_at IS NULL AND c.quantity > 0 ORDER BY p.id`, [req.merchant.id, req.user.id]);
  // 售罄、下架的不算进合计，与 App 一致
  ok(res, { items, total_cents: items.reduce((sum, p) => sum + (p.deleted_at || p.sold_out || p.stock <= 0 ? 0 : p.price_cents * p.quantity), 0) });
}));
router.put('/cart/:id', wrap(async (req, res) => {
  const productId = id(req.params.id);
  const quantity = s.integer(req.body.quantity, 0, 99);
  await s.transaction(async conn => {
    await s.lockUser(conn, req.user.id);
    const [rows] = await conn.execute('SELECT * FROM shop_products WHERE id = ? FOR UPDATE', [productId]);
    if (!rows[0] || rows[0].merchant_id !== req.merchant.id) s.fail('商品不存在 / Product not found', 404);
    if (quantity && (rows[0].deleted_at || rows[0].sold_out || rows[0].price_cents <= 0)) s.fail('商品已停售 / This item is no longer for sale', 409);
    if (rows[0].stock < quantity && quantity) s.fail(rows[0].stock ? `库存只剩 ${rows[0].stock} 件 / Only ${rows[0].stock} left` : '已售罄 / Sold out', 409);
    await conn.execute(`INSERT INTO shop_cart_items (user_id, product_id, quantity, deleted_at) VALUES (?, ?, ?, ?)
      ON DUPLICATE KEY UPDATE quantity = VALUES(quantity), deleted_at = VALUES(deleted_at)`, [req.user.id, productId, quantity, quantity ? null : new Date()]);
  });
  ok(res, { saved: true });
}));
router.post('/orders/days', wrap(async (req, res) => {
  const result = await s.checkoutDays(req.user.id, req.body, req.get('Idempotency-Key'), req.merchant.id);
  res.status(result.replayed ? 200 : 201).json({ status: 0, data: result });
}));
router.post('/orders', wrap(async (req, res) => {
  const result = await s.checkout(req.user.id, req.body, req.get('Idempotency-Key'), req.merchant.id);
  res.status(result.replayed ? 200 : 201).json({ status: 0, data: result });
}));
router.get('/orders', wrap(async (req, res) => {
  const page = req.query.page === undefined ? 1 : id(req.query.page);
  const orders = await query('SELECT *, EXISTS(SELECT 1 FROM shop_payment_proofs p WHERE p.order_id=shop_orders.id) AS has_proof FROM shop_orders WHERE merchant_id = ? AND user_id = ? ORDER BY id DESC LIMIT 21 OFFSET ' + ((page - 1) * 20), [req.merchant.id, req.user.id]);
  ok(res, { orders: orders.slice(0, 20).map(s.decode), page, has_more: orders.length > 20 });
}));
router.get('/orders/:id', wrap(async (req, res) => {
  const rows = await query('SELECT *, EXISTS(SELECT 1 FROM shop_payment_proofs p WHERE p.order_id=shop_orders.id) AS has_proof FROM shop_orders WHERE id = ? AND user_id = ? AND merchant_id = ?', [id(req.params.id), req.user.id, req.merchant.id]);
  if (!rows[0]) s.fail('订单不存在 / Order not found', 404);
  const order = s.decode(rows[0]);
  const { slug, name_zh, name_en, contact } = req.merchant;
  ok(res, { ...order, batch: await s.pendingBatch(query, order), merchant: { slug, name_zh, name_en, contact: contact || '' } });
}));
router.post('/orders/:id/cancel', wrap(async (req, res) => ok(res, await s.cancelOwnOrder(req.user.id, id(req.params.id), req.merchant.id))));
router.put('/orders/:id/address', wrap(async (req, res) => ok(res, await s.changeAddress(req.user.id, id(req.params.id), req.merchant.id, req.body))));
router.post('/orders/:id/reorder', wrap(async (req, res) => {
  const result = await s.transaction(async conn => {
    await s.lockUser(conn, req.user.id);
    const [orders] = await conn.execute('SELECT * FROM shop_orders WHERE id = ? AND user_id = ? AND merchant_id = ?', [id(req.params.id), req.user.id, req.merchant.id]);
    if (!orders[0]) s.fail('订单不存在 / Order not found', 404);
    const changes = [];
    for (const item of [...s.decode(orders[0]).items_json].sort((a,b) => a.product_id - b.product_id)) {
      const [rows] = await conn.execute('SELECT * FROM shop_products WHERE id = ? FOR UPDATE', [item.product_id]);
      const p = rows[0];
      const [cart] = await conn.execute('SELECT quantity FROM shop_cart_items WHERE user_id = ? AND product_id = ? AND deleted_at IS NULL', [req.user.id, item.product_id]);
      const before = cart[0]?.quantity || 0;
      const quantity = !p || p.deleted_at || p.sold_out || p.price_cents <= 0 ? 0 : Math.min(99, p.stock, before + item.quantity);
      const added = Math.max(0, quantity - before);
      if (added) await conn.execute(`INSERT INTO shop_cart_items (user_id, product_id, quantity) VALUES (?, ?, ?)
        ON DUPLICATE KEY UPDATE quantity = VALUES(quantity), deleted_at = NULL`, [req.user.id, item.product_id, quantity]);
      changes.push({ product_id: item.product_id, requested: item.quantity, added });
    }
    return changes;
  });
  ok(res, result);
}));

router.get('/admin/products', wrap(async (req, res) => ok(res, await query('SELECT * FROM shop_products WHERE merchant_id = ? AND deleted_at IS NULL ORDER BY id',[req.merchant.id]))));
router.put('/admin/products/:id', wrap(async (req, res) => {
  const productId = req.params.id === 'new' ? null : id(req.params.id);
  // 编辑商品资料时不带库存：打开表单期间卖掉的数量不会被旧库存盖回去
  const keepStock = productId !== null && req.body.stock === undefined;
  const data = s.product(keepStock ? { ...req.body, stock: 0 } : req.body);
  if (keepStock) delete data.stock;
  ok(res, { id: await save('shop_products', data, productId, req.merchant.id) });
}));
// 改库存：expected_stock 是商家填写时看到的数。期间有人下单就不覆盖，让商家按新数重填。
router.patch('/admin/products/:id/stock', wrap(async (req, res) => {
  const productId = id(req.params.id);
  const stock = s.integer(req.body.stock, 0, 1000000);
  const expected = s.integer(req.body.expected_stock, 0, 1000000);
  const result = await query('UPDATE shop_products SET stock = ? WHERE id = ? AND merchant_id = ? AND deleted_at IS NULL AND stock = ?', [stock, productId, req.merchant.id, expected]);
  if (!result.affectedRows) {
    const rows = await query('SELECT stock FROM shop_products WHERE id = ? AND merchant_id = ? AND deleted_at IS NULL', [productId, req.merchant.id]);
    if (!rows[0]) s.fail('商品不存在 / Product not found', 404);
    s.fail(`库存刚变为 ${rows[0].stock}，请按新的数量重新填写 / Stock is now ${rows[0].stock}. Enter it again`, 409);
  }
  ok(res, { stock });
}));
// 停售 / 恢复。改商品资料时也带着这个标记，不会被悄悄改回去
router.patch('/admin/products/:id/sold-out', wrap(async (req, res) => {
  if (typeof req.body.sold_out !== 'boolean') s.fail('开关值无效 / Invalid flag');
  await save('shop_products', { sold_out: req.body.sold_out ? 1 : 0 }, id(req.params.id), req.merchant.id);
  ok(res, { sold_out: req.body.sold_out });
}));
// 标记删除：订单里存的是下单时的商品快照，不受影响
router.delete('/admin/products/:id', wrap(async (req, res) => {
  const result = await query('UPDATE shop_products SET deleted_at=NOW() WHERE id=? AND merchant_id=? AND deleted_at IS NULL', [id(req.params.id), req.merchant.id]);
  if (!result.affectedRows) s.fail('商品不存在 / Product not found', 404);
  ok(res, { deleted: true });
}));
// Explicit columns and placeholders; never accept arbitrary SQL keys from the browser.
async function save(table, data, rowId, merchantId) {
  const keys = Object.keys(data);
  if (rowId) {
    const result = await query(`UPDATE ${table} SET ${keys.map(k => `${k} = ?`).join(', ')} WHERE id = ? AND merchant_id = ? AND deleted_at IS NULL`, [...Object.values(data), rowId, merchantId]);
    if (!result.affectedRows) s.fail('记录不存在 / Record not found', 404);
    return rowId;
  }
  const result = await query(`INSERT INTO ${table} (merchant_id, ${keys.join(', ')}) VALUES (?, ${keys.map(() => '?').join(', ')})`, [merchantId, ...Object.values(data)]);
  return result.insertId;
}
router.get('/admin/special-slots', wrap(async (req,res)=>{
  const rows=await query(`${slotSelect} WHERE merchant_id=? AND is_special=1 AND deleted_at IS NULL ORDER BY delivery_date DESC,id DESC`,[req.merchant.id]);
  const counts=await query(`SELECT slot_id, SUM(status <> 'cancelled') AS orders, SUM(${s.ACTIVE_SQL}) AS active FROM shop_orders WHERE merchant_id=? GROUP BY slot_id`,[req.merchant.id]);
  const bySlot=new Map(counts.map(count=>[count.slot_id,count]));
  const today=s.campusNow().slice(0,10);
  ok(res,rows.map(row=>({...s.describeSlot(row),past:row.delivery_date<today,order_count:Number(bySlot.get(row.id)?.orders)||0,active_orders:Number(bySlot.get(row.id)?.active)||0})));
}));
const SLOT_COLUMNS = ['delivery_date', 'delivery_start', 'delivery_end', 'label_zh', 'label_en', 'order_open_at', 'cutoff_at', 'capacity'];
const slotValues = slot => SLOT_COLUMNS.map(column => slot[column]);
const INSERT_SLOT = `INSERT INTO shop_slots (merchant_id,${SLOT_COLUMNS.join(',')},is_special,enabled,is_demo) VALUES (?,${SLOT_COLUMNS.map(() => '?').join(',')},1,1,0)`;
const UPDATE_SLOT = `UPDATE shop_slots SET ${SLOT_COLUMNS.map(column => `${column}=?`).join(',')}`;
// 迁移 095 没跑时说清楚原因，不报「商城暂时不可用」
const saveSlots = async work => {
  try { return await work(); }
  catch (err) {
    if (err.code === 'ER_BAD_FIELD_ERROR') throw Object.assign(new Error('接单时间功能还没启用，请联系管理员 / Order times are not enabled yet'), { status: 503, publicCode: 'ORDER_WINDOW_UNAVAILABLE', code: err.code });
    throw err;
  }
};
const notPast = slots => { if (slots.some(slot => slot.delivery_date < s.campusNow().slice(0, 10))) s.fail('不能设置过去的配送日期 / Delivery date must be today or later'); };
router.post('/admin/special-slots/bulk', wrap(async (req, res) => {
  const slots = s.specialSlotRange(req.body);
  notPast(slots);
  const now = s.campusNow();
  const late = slots.find(slot => slot.cutoff_at <= now);
  if (late) s.fail(`${late.delivery_date} 的截单时间（${late.cutoff_at.slice(0, 16)}）已经过了 / The order cutoff has already passed`);
  const result = await saveSlots(() => s.transaction(async conn => {
    const created = [];
    const updated = [];
    for (const slot of slots) {
      const [existing] = await conn.execute(
        'SELECT id FROM shop_slots WHERE merchant_id=? AND delivery_date=? AND delivery_start=? AND delivery_end=? AND is_special=1 AND deleted_at IS NULL LIMIT 1 FOR UPDATE',
        [req.merchant.id, slot.delivery_date, slot.delivery_start, slot.delivery_end]
      );
      // 同一天同一时段已经有了：换成这次填的接单时间，并恢复接单
      if (existing.length) {
        await conn.execute(`${UPDATE_SLOT},enabled=1 WHERE id=? AND merchant_id=?`, [...slotValues(slot), existing[0].id, req.merchant.id]);
        updated.push(slot.delivery_date);
        continue;
      }
      const [insert] = await conn.execute(INSERT_SLOT, [req.merchant.id, ...slotValues(slot)]);
      created.push({ id: insert.insertId, delivery_date: slot.delivery_date });
    }
    return { created, updated };
  }));
  // skipped 留给还没刷新的旧网页
  ok(res, { created: result.created.length, updated: result.updated.length, skipped: [], slots: result.created });
}));
// 删除配送时段（可一次多个）。只是不再接新单：已有订单照常配送、照常显示。
router.post('/admin/special-slots/delete', wrap(async (req, res) => {
  if (!Array.isArray(req.body.ids) || !req.body.ids.length || req.body.ids.length > 500) s.fail('请选择要删除的配送时段 / Choose delivery periods to delete');
  const ids = [...new Set(req.body.ids.map(value => s.integer(value, 1)))].sort((a, b) => a - b);
  const marks = ids.map(() => '?').join(',');
  const result = await s.transaction(async conn => {
    const [rows] = await conn.execute(`SELECT id FROM shop_slots WHERE merchant_id=? AND id IN (${marks}) AND is_special=1 AND deleted_at IS NULL ORDER BY id FOR UPDATE`, [req.merchant.id, ...ids]);
    if (!rows.length) s.fail('配送时段不存在或已删除 / Delivery period not found or already deleted', 404);
    const active = await s.activeOrders(conn, 'slot_id', rows.map(row => row.id));
    await conn.execute(`UPDATE shop_slots SET deleted_at=NOW() WHERE merchant_id=? AND id IN (${marks}) AND is_special=1 AND deleted_at IS NULL`, [req.merchant.id, ...ids]);
    return { deleted: rows.length, active_orders: active };
  });
  ok(res, result);
}));
// 暂停 / 恢复接单。id 用 all 时作用于今天起的全部时段；已下的订单不受影响。
router.patch('/admin/special-slots/:id/accepting', wrap(async (req, res) => {
  if (typeof req.body.accepting !== 'boolean') s.fail('开关值无效 / Invalid flag');
  const all = req.params.id === 'all';
  const scope = all ? ['delivery_date>=?', s.campusNow().slice(0, 10)] : ['id=?', id(req.params.id)];
  const found = await query(`SELECT id FROM shop_slots WHERE merchant_id=? AND ${scope[0]} AND is_special=1 AND deleted_at IS NULL`, [req.merchant.id, scope[1]]);
  if (!found.length && !all) s.fail('配送时段不存在 / Delivery period not found', 404);
  await query(`UPDATE shop_slots SET enabled=? WHERE merchant_id=? AND ${scope[0]} AND is_special=1 AND deleted_at IS NULL`, [req.body.accepting ? 1 : 0, req.merchant.id, scope[1]]);
  ok(res, { accepting: req.body.accepting, count: found.length });
}));
router.put('/admin/special-slots/:id', wrap(async (req, res) => {
  const slot = s.specialSlot(req.body);
  notPast([slot]);
  const rowId = req.params.id === 'new' ? null : id(req.params.id);
  const savedId = await saveSlots(() => s.transaction(async conn => {
    if (rowId) {
      const [rows] = await conn.execute(`${slotSelect} WHERE id=? AND merchant_id=? AND is_special=1 AND deleted_at IS NULL FOR UPDATE`, [rowId, req.merchant.id]);
      if (!rows[0]) s.fail('配送时段不存在 / Delivery period not found', 404);
      // 订单上印的是下单时的配送时间，有未完成订单就不能再改
      const moved = ['delivery_date', 'delivery_start', 'delivery_end'].some(key => rows[0][key] !== slot[key]);
      const active = moved ? await s.activeOrders(conn, 'slot_id', [rowId]) : 0;
      if (active) s.fail(`这个时段还有 ${active} 张未完成的订单，不能改配送时间；接单时间可以改 / ${active} active orders use this delivery time, so only order times can change`, 409);
    }
    const [same] = await conn.execute('SELECT id FROM shop_slots WHERE merchant_id=? AND delivery_date=? AND delivery_start=? AND delivery_end=? AND is_special=1 AND deleted_at IS NULL AND id<>? LIMIT 1', [req.merchant.id, slot.delivery_date, slot.delivery_start, slot.delivery_end, rowId || 0]);
    if (same.length) s.fail('这一天已经有相同的配送时段 / This delivery period already exists', 409);
    if (!rowId) return (await conn.execute(INSERT_SLOT, [req.merchant.id, ...slotValues(slot)]))[0].insertId;
    // 不动 enabled：编辑暂停中的时段不会悄悄恢复接单
    await conn.execute(`${UPDATE_SLOT} WHERE id=? AND merchant_id=?`, [...slotValues(slot), rowId, req.merchant.id]);
    return rowId;
  }));
  ok(res, { id: savedId });
}));
router.put('/admin/settings', wrap(async (req, res) => {
  const methods = req.body.payment_methods || [];
  // Legacy field retained in storage, but new orders accept all student-entered addresses.
  const safeZones = [];
  if(!Array.isArray(methods)||methods.length>8) s.fail('配置无效 / Invalid settings');
  const safeMethods=methods.map(m=>({id:m.id?s.text(m.id,40):require('crypto').randomUUID(),name_zh:s.text(m.name_zh,120),name_en:s.text(m.name_en,120),qr_url:m.qr_url?s.text(m.qr_url,500):'',...(m.payment_url?{payment_url:s.text(m.payment_url,1000)}:{})}));
  for(const m of safeMethods) if(!m.name_zh||!m.name_en||(!m.qr_url&&!m.payment_url)) s.fail('请填写中英文名称，并提供二维码或支付链接 / Enter both names and provide a QR image or payment link');
  for(const m of safeMethods) if(m.qr_url&&!/^\/(?!\/)[\w/.-]+$/.test(m.qr_url)&&!/^https:\/\//.test(m.qr_url)) s.fail('二维码地址无效 / Invalid QR URL');
  for(const m of safeMethods) if(m.payment_url){let url;try{url=new URL(m.payment_url);}catch{}if(!url||url.protocol!=='https:'||url.username||url.password)s.fail('支付链接必须是有效的 HTTPS 地址 / Payment link must be a valid HTTPS URL');}
  if(new Set(safeMethods.map(m=>m.id)).size!==safeMethods.length) s.fail('标识不能重复 / Duplicate IDs');
  await s.transaction(async conn=>{
    await conn.execute(`INSERT INTO shop_settings (id,delivery_notice_zh,delivery_notice_en,payment_zh,payment_en,payment_methods,delivery_zones) VALUES (?, '', '', '', '', ?, ?) ON DUPLICATE KEY UPDATE payment_methods=VALUES(payment_methods),delivery_zones=VALUES(delivery_zones)`,[req.merchant.id,JSON.stringify(safeMethods),JSON.stringify(safeZones)]);
  });
  ok(res, { saved: true });
}));
router.get('/admin/orders', wrap(async (req, res) => {
  let where = 'WHERE o.merchant_id = ? AND o.deleted_at IS NULL'; const params = [req.merchant.id];
  if (req.query.date) { if (!/^\d{4}-\d{2}-\d{2}$/.test(req.query.date)) s.fail('日期无效 / Invalid date'); where += " AND JSON_UNQUOTE(JSON_EXTRACT(o.slot_json, '$.delivery_date')) = ?"; params.push(req.query.date); }
  if (req.query.slot_id) { where += ' AND o.slot_id = ?'; params.push(id(req.query.slot_id)); }
  if (req.query.room) { where += " AND JSON_UNQUOTE(JSON_EXTRACT(o.address_json, '$.room')) = ?"; params.push(s.text(req.query.room, 30)); }
  // 楼栋是学生手填的，写法不一：不分大小写，包含就算
  if (req.query.building) { where += " AND LOWER(JSON_UNQUOTE(JSON_EXTRACT(o.address_json, '$.building'))) LIKE ?"; params.push(`%${s.text(req.query.building, 40).toLowerCase().replace(/[\\%_]/g, '\\$&')}%`); }
  const PROOF = 'EXISTS(SELECT 1 FROM shop_payment_proofs p WHERE p.order_id=o.id)';
  // 两个不是订单状态的筛选：还没付款、待退款
  if (req.query.view === 'unpaid') where += ` AND o.status = 'pending_verification' AND NOT ${PROOF}`;
  else if (req.query.view === 'to_verify') where += ` AND o.status = 'pending_verification' AND ${PROOF}`;
  else if (req.query.view === 'refund_due') where += " AND o.refund_status = 'due'";
  else if (req.query.view) s.fail('筛选无效 / Invalid filter');
  if (req.query.status) { if (!Object.hasOwn(s.TRANSITIONS, req.query.status)) s.fail('状态无效 / Invalid status'); where += ' AND o.status = ?'; params.push(req.query.status); }
  // Bounded result with explicit truncation; prep list only includes returned non-cancelled orders.
  const rows = await query(`SELECT o.*, ${PROOF} AS has_proof FROM shop_orders o JOIN shop_slots t ON t.id = o.slot_id ${where} ORDER BY o.id DESC LIMIT 1001`, params);
  const batches = await s.paidBatches(query, rows.slice(0,1000), req.merchant.id);
  const orders = rows.slice(0,1000).map(row => ({ ...s.decode(row), paid_batch: batches.get(row.id) || null }));
  const prep = new Map();
  // 还没付款的单不备货：超时会自动取消
  const unpaid = o => o.status === 'pending_verification' && !o.has_proof && o.payment_json?.selected_method;
  for (const order of orders.filter(o => !['cancelled', 'completed'].includes(o.status) && !unpaid(o))) {
    // 楼栋是学生手填的：D6 和 d6 是同一栋
    const building = order.address_json.building.trim().toUpperCase();
    for (const item of order.items_json) {
      // 带上下单时的配送时间：以前改过时间的时段，新旧两种单分开备货
      const key = `${order.slot_id}/${order.slot_json.delivery_date}/${order.slot_json.label_zh}/${building}/${item.product_id}/${item.spec_zh}/${item.spec_en}`;
      const line = prep.get(key) || { ...item, quantity: 0, building, slot: order.slot_json, slot_id: order.slot_id };
      line.quantity += item.quantity; prep.set(key, line);
    }
  }
  // 先送的排前面，同一时段按楼栋排
  const sortKey = line => `${line.slot.delivery_date} ${line.slot.label_zh} ${line.building} ${line.name_zh}`;
  ok(res, { orders, prep: [...prep.values()].sort((a, b) => sortKey(a).localeCompare(sortKey(b))), truncated: rows.length > 1000 });
}));
router.delete('/admin/orders/:id', wrap(async (req, res) => {
  const orderId = id(req.params.id);
  await s.transaction(async conn => {
    const [orders] = await conn.execute('SELECT * FROM shop_orders WHERE id=? AND merchant_id=? AND deleted_at IS NULL FOR UPDATE', [orderId, req.merchant.id]);
    if (!orders[0]) s.fail('订单不存在 / Order not found', 404);
    if (orders[0].status !== 'cancelled') s.fail('请先取消订单；仅已取消订单可以删除 / Cancel the order first; only cancelled orders can be deleted', 409);
    if (orders[0].refund_status === 'due') s.fail('这张订单还没退款，请先退款 / Refund this order before deleting it', 409);
    await conn.execute('UPDATE shop_orders SET deleted_at=NOW() WHERE id=? AND merchant_id=? AND deleted_at IS NULL', [orderId, req.merchant.id]);
  });
  void logAudit({ userId: req.user.id, role: req.user.role, action: 'SHOP_ORDER_ARCHIVE', targetType: 'shop_order', targetId: orderId, meta: { merchantId: req.merchant.id } });
  ok(res, { deleted: true });
}));
router.patch('/admin/orders/:id/status', wrap(async (req, res) => {
  const order = await s.changeStatus(id(req.params.id), req.body.status, req.merchant.id, { reason: req.body.reason, paid: req.body.paid });
  if (!order.replayed && notify.STATUS_EVENTS.includes(order.status)) void notify.orderChanged(order, order.status, req.merchant);
  ok(res, order);
}));
router.post('/admin/orders/:id/step-back', wrap(async (req, res) => ok(res, await s.stepBack(id(req.params.id), s.text(req.body.from, 30), req.merchant.id))));
router.post('/admin/orders/:id/refunded', wrap(async (req, res) => {
  const order = await s.markRefunded(id(req.params.id), req.merchant.id);
  void notify.orderChanged(order, 'refunded', req.merchant);
  ok(res, order);
}));
const entry=express.Router();
const requireShopAdmin=async(req,res,next)=>{
 try{
  const users=await query('SELECT role,status FROM users WHERE id=?',[req.user.id]);
  if(users[0]?.role!=='admin'||users[0]?.status==='deactivated')return res.status(403).json({status:-1,message:'需要管理员权限 / Admin required'});
  next();
 }catch{return res.status(500).json({status:-1,message:'权限校验失败 / Authorization unavailable'});}
};
entry.get('/admin/stores',auth,checkBan,requireShopAdmin,wrap(async(req,res)=>ok(res,await query(`SELECT m.id,m.slug,m.name_zh,m.name_en,m.enabled,m.created_at,m.deleted_at,GROUP_CONCAT(u.username ORDER BY u.id SEPARATOR ', ') AS owners
 FROM shop_merchants m LEFT JOIN shop_merchant_members mm ON mm.merchant_id=m.id LEFT JOIN users u ON u.id=mm.user_id
 GROUP BY m.id ORDER BY m.deleted_at IS NOT NULL,m.id`))));
const auditStore=(req,action,merchantId,meta={})=>logAudit({userId:req.user.id,role:'admin',action,targetType:'shop',targetId:merchantId,meta:{scope:'admin',...meta}});
// 停用：顾客看不到、不能下单；商家仍能处理已有订单
entry.patch('/admin/stores/:id',auth,checkBan,requireShopAdmin,wrap(async(req,res)=>{
 const merchantId=id(req.params.id);
 if(typeof req.body.enabled!=='boolean')s.fail('开关值无效 / Invalid flag');
 const rows=await query('SELECT id FROM shop_merchants WHERE id=? AND deleted_at IS NULL',[merchantId]);
 if(!rows[0])s.fail('店铺不存在或已删除 / Store not found or deleted',404);
 await query('UPDATE shop_merchants SET enabled=? WHERE id=? AND deleted_at IS NULL',[req.body.enabled?1:0,merchantId]);
 void auditStore(req,req.body.enabled?'SHOP_STORE_ENABLE':'SHOP_STORE_DISABLE',merchantId);
 ok(res,{enabled:req.body.enabled});
}));
entry.post('/admin/stores/:id/restore',auth,checkBan,requireShopAdmin,wrap(async(req,res)=>{
 const merchantId=id(req.params.id);
 const result=await query('UPDATE shop_merchants SET enabled=1,deleted_at=NULL WHERE id=? AND deleted_at IS NOT NULL',[merchantId]);
 if(!result.affectedRows)s.fail('没有这家已删除的店铺 / Deleted store not found',404);
 void auditStore(req,'SHOP_STORE_RESTORE',merchantId);
 ok(res,{restored:true});
}));
// 换店主：原来的店主全部移除
entry.put('/admin/stores/:id/owner',auth,checkBan,requireShopAdmin,wrap(async(req,res)=>{
 const merchantId=id(req.params.id),username=s.text(req.body.username,100);
 const owner=await s.transaction(async conn=>{
  const [stores]=await conn.execute('SELECT id FROM shop_merchants WHERE id=? AND deleted_at IS NULL FOR UPDATE',[merchantId]);
  if(!stores[0])s.fail('店铺不存在或已删除 / Store not found or deleted',404);
  const [users]=await conn.execute('SELECT id,role,status FROM users WHERE username=? FOR UPDATE',[username]);
  if(users[0]?.status!=='active'||!['merchant','admin'].includes(users[0]?.role))s.fail('没有这个商家账号，或账号已停用 / Active merchant account not found',404);
  await conn.execute('DELETE FROM shop_merchant_members WHERE merchant_id=? AND user_id<>?',[merchantId,users[0].id]);
  await conn.execute('INSERT IGNORE INTO shop_merchant_members (merchant_id,user_id) VALUES (?,?)',[merchantId,users[0].id]);
  return users[0].id;
 });
 void auditStore(req,'SHOP_STORE_OWNER',merchantId,{owner});
 ok(res,{saved:true});
}));
entry.delete('/admin/stores/:id',auth,checkBan,requireShopAdmin,wrap(async(req,res)=>{
 const merchantId=id(req.params.id);
 await s.deleteStore(merchantId);
 void logAudit({userId:req.user.id,role:'admin',action:'SHOP_STORE_DELETE',targetType:'shop',targetId:merchantId,meta:{scope:'admin'}});
 ok(res,{deleted:true});
}));
entry.get('/merchants', wrap(async (req,res)=>ok(res,await query('SELECT id,slug,name_zh,name_en FROM shop_merchants WHERE enabled=1 AND deleted_at IS NULL ORDER BY id'))));
entry.get('/my-merchants',auth,checkBan,wrap(async(req,res)=>{
 const users=await query('SELECT role,status FROM users WHERE id=?',[req.user.id]);
 if(users[0]?.status==='deactivated') s.fail('账号停用 / Inactive',403);
 const rows=users[0]?.role==='admin'?await query('SELECT * FROM shop_merchants WHERE deleted_at IS NULL ORDER BY id'):users[0]?.role==='merchant'?await query('SELECT m.* FROM shop_merchants m JOIN shop_merchant_members u ON u.merchant_id=m.id WHERE u.user_id=? AND m.deleted_at IS NULL ORDER BY m.id',[req.user.id]):[];
 ok(res,rows);
}));
// 我在所有店的订单，已关闭的店也算
entry.get('/my-orders',auth,checkBan,wrap(async(req,res)=>{
 const page=req.query.page===undefined?1:id(req.query.page);
 const rows=await query('SELECT o.*, EXISTS(SELECT 1 FROM shop_payment_proofs p WHERE p.order_id=o.id) AS has_proof, m.slug AS store_slug, m.name_zh AS store_name_zh, m.name_en AS store_name_en FROM shop_orders o JOIN shop_merchants m ON m.id=o.merchant_id WHERE o.user_id = ? ORDER BY o.id DESC LIMIT 21 OFFSET '+((page-1)*20),[req.user.id]);
 ok(res,{orders:rows.slice(0,20).map(({store_slug,store_name_zh,store_name_en,...row})=>({...s.decode(row),merchant:{slug:store_slug,name_zh:store_name_zh,name_en:store_name_en}})),page,has_more:rows.length>20});
}));
entry.post('/merchants',auth,checkBan,wrap(async(req,res)=>{
 const users=await query('SELECT role,status FROM users WHERE id=?',[req.user.id]);
 if(users[0]?.role!=='admin'||users[0]?.status==='deactivated') s.fail('需要管理员权限 / Admin required',403);
 const slug=s.text(req.body.slug,60);if(!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug))s.fail('入口仅支持小写字母、数字及短横线');
 const nameZh=s.text(req.body.name_zh,120),nameEn=s.text(req.body.name_en,120),username=s.text(req.body.username,100);
 const merchantId=await s.transaction(async conn=>{
  const [owners]=await conn.execute("SELECT id,role,status FROM users WHERE username=? FOR UPDATE",[username]);
  if(!owners[0]||!['merchant','admin'].includes(owners[0].role)||owners[0].status==='deactivated')s.fail('请选择已有有效商家或管理员账号 / Existing merchant account required');
  const [taken]=await conn.execute('SELECT id FROM shop_merchants WHERE slug=?',[slug]);
  if(taken.length)s.fail('店铺网址名称已被使用，请更换 / Store URL name already taken',409);
  const [r]=await conn.execute('INSERT INTO shop_merchants (slug,name_zh,name_en) VALUES (?,?,?)',[slug,nameZh,nameEn]);
  await conn.execute('INSERT INTO shop_merchant_members (merchant_id,user_id) VALUES (?,?)',[r.insertId,owners[0].id]);
  await conn.execute('INSERT INTO shop_settings (id,delivery_notice_zh,delivery_notice_en,payment_zh,payment_en) VALUES (?,?,?,?,?)',[r.insertId,'','','','']);
  return r.insertId;
 });
 await logAudit({userId:req.user.id,role:'admin',action:'SHOP_MERCHANT_CREATE',targetType:'shop',targetId:merchantId,meta:{slug}});
 ok(res,{id:merchantId,slug});
}));
entry.post('/my-stores',auth,checkBan,wrap(async(req,res)=>{
 const result=await require('../services/shopOwnStore')(req.user.id,req.body);
 await logAudit({userId:req.user.id,role:req.user.role,action:'SHOP_OWN_STORE_CREATE',targetType:'shop',targetId:result.id,meta:{slug:result.slug}});
 ok(res,result);
}));
entry.use('/assets', express.static((process.env.SHOP_ASSET_DIR||path.join(__dirname,'../.local/shop-assets')),{dotfiles:'deny',index:false,
 setHeaders:res=>res.setHeader('Cross-Origin-Resource-Policy','cross-origin'),
}));
entry.use('/stores/:slug',router);
entry.use('/',router);
module.exports = entry;
