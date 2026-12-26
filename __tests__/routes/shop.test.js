const express = require('express');
const request = require('supertest');
const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const sharp = require('sharp');
process.env.JWT_SECRET = crypto.randomBytes(32).toString('hex');
jest.mock('../../database', () => {
  const shopQuery = jest.fn();
  const accountQuery = jest.fn();
  return {
    query: (sql, ...args) => sql === 'SELECT status, deletion_scheduled_at FROM users WHERE id = ? LIMIT 1'
      ? accountQuery(sql, ...args) : shopQuery(sql, ...args),
    shopQuery, accountQuery, pool: { getConnection: jest.fn() },
  };
});
const { shopQuery: query, accountQuery, pool } = require('../../database');
const service = require('../../services/shop');
const app = express();app.use(express.json());app.use('/api/shop',require('../../routes/shop'));
const token = (role='student') => jwt.sign({id:1,role},process.env.JWT_SECRET);
const authed = (method,path,role='student') => request(app)[method]('/api/shop'+path).set('Authorization',`Bearer ${token(role)}`);
const product={category:'water',name_zh:'演示',name_en:'Demo',spec_zh:'1瓶',spec_en:'1 bottle',description_zh:'演示商品',description_en:'Demo only',image_url:'/shop-demo/water.svg',price_cents:100,stock:3,sold_out:false,is_demo:true};
test('payment method normalization preserves legacy shape and carries redirect URLs',()=>{
  expect(service.paymentMethods([{id:'qr',name_zh:'微信支付',name_en:'WeChat Pay',qr_url:'/qr.png'}])).toEqual([{id:'qr',name_zh:'微信支付',name_en:'WeChat Pay',qr_url:'/qr.png'}]);
  expect(service.paymentMethods([{id:'link',name_zh:'微信支付',name_en:'WeChat Pay',qr_url:'',payment_url:'https://pay.example.test/checkout'}])).toEqual([{id:'link',name_zh:'微信支付',name_en:'WeChat Pay',qr_url:'',payment_url:'https://pay.example.test/checkout'}]);
});
beforeEach(()=>{jest.clearAllMocks();accountQuery.mockReset().mockResolvedValue([{status:'active'}]);query.mockImplementation(async sql => {
  if(sql.includes('FROM shop_merchants'))return [{id:1,slug:'water-home',enabled:1}];
  if(sql.includes('user_sanctions'))return [];
  if(sql.includes('SELECT role'))return [{role:'student',status:'active'}];
  return [];
});});
describe('shop public and authorization contracts',()=>{
  test('deactivated account is rejected before shop access',async()=>{
    accountQuery.mockResolvedValueOnce([{status:'deactivated'}]);
    const res=await authed('get','/address');
    expect(res.status).toBe(403);expect(res.body.accountDeactivated).toBe(true);
    expect(query.mock.calls.some(([sql])=>sql.includes('shop_addresses'))).toBe(false);
  });
  test('public catalog returns products, settings and available slots',async()=>{
    // 钉在中午：时段结束时间只比到分钟，真实时钟走到 23:59 时全天时段也算已关闭。
    jest.useFakeTimers({doNotFake:['hrtime','nextTick','performance','queueMicrotask','requestAnimationFrame','cancelAnimationFrame','requestIdleCallback','cancelIdleCallback','setImmediate','clearImmediate','setInterval','clearInterval','setTimeout','clearTimeout'],now:new Date('2026-06-15T12:00:00+08:00')});
    const today=service.campusNow().slice(0,10);
    const method={id:'qr',name_zh:'电子钱包',name_en:'E-wallet',qr_url:'/qr.png',note_zh:'旧备注'};
    query.mockResolvedValueOnce([{id:1,slug:'water-home',enabled:1}]).mockResolvedValueOnce([product]).mockResolvedValueOnce([{id:2,delivery_date:today,delivery_start:'00:00:00',delivery_end:'23:59:59',capacity:2,is_special:1,enabled:1}]).mockResolvedValueOnce([{payment_zh:'演示',payment_methods:[method]}]).mockResolvedValueOnce([{slot_id:2,n:1}]);
    const res=await request(app).get('/api/shop/catalog');expect(res.status).toBe(200);expect(res.body.data.slots).toHaveLength(1);expect(res.body.data.slots[0].is_special).toBe(1);expect(res.body.data.order_window_open).toBe(true);expect(res.body.data.settings.payment_methods).toEqual([{id:'qr',name_zh:'电子钱包',name_en:'E-wallet',qr_url:'/qr.png'}]);expect(query.mock.calls.some(([sql])=>sql.includes('shop_daily_schedules'))).toBe(false);
    jest.useRealTimers();
  });
  test('还没开始接单：不给时段和收款方式，但说明几点开始',async()=>{
    query.mockResolvedValueOnce([{id:1,slug:'water-home',enabled:1}]).mockResolvedValueOnce([product]).mockResolvedValueOnce([{id:2,delivery_date:'2099-01-01',delivery_start:'10:00:00',delivery_end:'12:00:00',order_open_at:'2098-12-30 09:00:00',cutoff_at:'2098-12-31 20:00:00',capacity:2,is_special:1,enabled:1}]).mockResolvedValueOnce([{payment_zh:'',payment_methods:[{id:'qr',name_zh:'电子钱包',name_en:'E-wallet',qr_url:'/qr.png'}]}]).mockResolvedValueOnce([]);
    const res=await request(app).get('/api/shop/catalog');expect(res.status).toBe(200);expect(res.body.data.has_scheduled_slots).toBe(true);expect(res.body.data.order_window_open).toBe(false);expect(res.body.data.slots).toEqual([]);expect(res.body.data.settings.payment_methods).toEqual([]);expect(res.body.data.settings.has_payment_methods).toBe(true);expect(res.body.data.next_open_at).toBe('2098-12-30 09:00:00');
  });
  test.each([
    ['新时段：接单中',{order_open_at:'2020-01-01 09:00:00',cutoff_at:'2098-12-31 20:00:00'},'2098-12-31 20:00:00'],
    ['095 之前的时段',{cutoff_at:'2099-01-01 10:00:00'},'2099-01-01 12:00:00'],
  ])('配送在以后也能现在下单（2026-12-26 商家反馈）：%s',async(_name,extra,close)=>{
    query.mockResolvedValueOnce([{id:1,slug:'water-home',enabled:1}]).mockResolvedValueOnce([product]).mockResolvedValueOnce([{id:2,delivery_date:'2099-01-01',delivery_start:'10:00:00',delivery_end:'12:00:00',capacity:2,is_special:1,enabled:1,...extra}]).mockResolvedValueOnce([{payment_zh:'',payment_methods:[{id:'qr',name_zh:'电子钱包',name_en:'E-wallet',qr_url:'/qr.png'}]}]).mockResolvedValueOnce([]);
    const {data}=(await request(app).get('/api/shop/catalog')).body;
    expect(data.order_window_open).toBe(true);expect(data.slots).toEqual([expect.objectContaining({id:2,order_state:'open',order_close_at:close})]);
    expect(data.upcoming_slots).toEqual(data.slots);expect(data.settings.payment_methods).toHaveLength(1);
  });
  test('database failure returns generic error',async()=>{query.mockRejectedValueOnce(new Error('private data'));const spy=jest.spyOn(console,'error').mockImplementation(()=>{});const res=await request(app).get('/api/shop/catalog');expect(res.status).toBe(500);expect(JSON.stringify(res.body)).not.toContain('private data');spy.mockRestore();});
  test.each([['get','/cart'],['get','/address'],['get','/orders'],['get','/orders/1'],['get','/requests/abcdefghijklmnop'],['put','/cart/1'],['post','/orders'],['post','/orders/1/reorder'],['get','/admin/products'],['get','/admin/slots'],['get','/admin/special-slots'],['get','/admin/orders'],['put','/admin/products/new'],['put','/admin/slots/new'],['put','/admin/special-slots/new'],['put','/admin/settings'],['patch','/admin/orders/1/status']])('%s %s requires login',async(method,path)=>{expect((await request(app)[method]('/api/shop'+path)).status).toBe(401);});
  test.each([['get','/admin/products'],['get','/admin/slots'],['get','/admin/special-slots'],['get','/admin/orders'],['put','/admin/products/new'],['put','/admin/slots/new'],['put','/admin/special-slots/new'],['put','/admin/settings'],['patch','/admin/orders/1/status']])('student cannot %s %s',async(method,path)=>{expect((await authed(method,path)).status).toBe(403);});
  test('revoked admin JWT does not grant access',async()=>{expect((await authed('get','/admin/orders','admin')).status).toBe(403);});
  test('address defaults to null',async()=>{expect((await authed('get','/address')).body.data).toBeNull();});
  test('cart amount is calculated from stored prices',async()=>{query.mockImplementation(async sql=>sql.includes('FROM shop_merchants')?[{id:1,slug:'water-home',enabled:1}]:sql.includes('JOIN shop_products')?[{price_cents:123,quantity:2}]:[]);expect((await authed('get','/cart')).body.data.total_cents).toBe(246);});
  test('non-owned order is hidden',async()=>{expect((await authed('get','/orders/1')).status).toBe(404);});
  test('missing checkout fields are rejected',async()=>{expect((await authed('post','/orders').send({})).status).toBe(400);});
  test('invalid cart quantity is rejected before a transaction',async()=>{expect((await authed('put','/cart/1').send({quantity:-1})).status).toBe(400);expect(pool.getConnection).not.toHaveBeenCalled();});
  test('invalid history page is rejected',async()=>{expect((await authed('get','/orders?page=-2')).status).toBe(400);});
  test('request recovery is scoped to user',async()=>{const res=await authed('get','/requests/abcdefghijklmnop');expect(res.status).toBe(200);expect(query).toHaveBeenLastCalledWith(expect.stringContaining('user_id = ?'),[1,1,'abcdefghijklmnop']);});
  test('invalid recovery key rejected',async()=>{expect((await authed('get','/requests/no')).status).toBe(400);});
  test('receipt upload rejects unsupported HEIC with conversion guidance',async()=>{
    const res=await authed('post','/orders/1/proof').attach('proof',Buffer.from('not-an-image'),{filename:'phone-photo.heic',contentType:'image/heic'});
    expect(res.status).toBe(400);expect(res.body.message).toMatch(/HEIC.*JPG/i);expect(pool.getConnection).not.toHaveBeenCalled();
  });
  test('receipt upload normalizes mobile AVIF photos to JPEG before storage',async()=>{
    const image=await sharp({create:{width:2,height:2,channels:3,background:'#e0b000'}}).avif().toBuffer();
    const execute=jest.fn().mockResolvedValueOnce([[{id:1,status:'pending_verification'}]]).mockResolvedValueOnce([{}]);
    const conn={beginTransaction:jest.fn(),commit:jest.fn(),rollback:jest.fn(),release:jest.fn(),execute};pool.getConnection.mockResolvedValue(conn);
    const res=await authed('post','/orders/1/proof').attach('proof',image,{filename:'phone-photo.avif',contentType:'image/avif'});
    expect(res.status).toBe(200);expect(execute.mock.calls[1][1][1]).toBe('image/jpeg');expect(execute.mock.calls[1][1][2].subarray(0,3)).toEqual(Buffer.from([0xff,0xd8,0xff]));
  });
});
describe('shop validation and atomic service',()=>{
  test.each([NaN,1.5,-1,'1',Infinity])('reject invalid integer %s',v=>{expect(()=>service.integer(v)).toThrow();});
  test('sanitizes text',()=>expect(service.text('<b>Demo</b>',20)).toBe('Demo'));
  test('normalizes legacy payment methods and removes notes or invalid entries',()=>{
    expect(service.paymentMethods(JSON.stringify([{id:'qr',name_zh:'电子钱包',name_en:'E-wallet',qr_url:'/qr.png',note_zh:'legacy'}, {id:'invalid',name_zh:'缺二维码',name_en:'Missing QR'}])))
      .toEqual([{id:'qr',name_zh:'电子钱包',name_en:'E-wallet',qr_url:'/qr.png'}]);
  });
  test('valid product',()=>expect(service.product(product).price_cents).toBe(100));
  test.each([{category:'invalid'},{image_url:'javascript:alert(1)'},{price_cents:0},{stock:-1},{sold_out:1}])('invalid product %s',changes=>expect(()=>service.product({...product,...changes})).toThrow());
  test('valid slot',()=>expect(service.slot({delivery_date:'2099-01-01',cutoff_at:'2099-01-01T16:00:00',label_zh:'演示',label_en:'Demo',capacity:2,enabled:true,is_demo:true}).cutoff_at).toBe('2099-01-01 16:00:00'));
  test('specific-date slot is open without merchant capacity or status settings',()=>expect(service.specialSlot({delivery_date:'2099-01-01',delivery_start:'10:30',delivery_end:'12:00',label_zh:'指定日期配送',label_en:'Special delivery'})).toMatchObject({delivery_date:'2099-01-01',delivery_start:'10:30:00',delivery_end:'12:00:00',cutoff_at:'2099-01-01 12:00:00',capacity:100000}));
  describe('接单时间与配送时间分开',()=>{
    const slot={enabled:1,delivery_date:'2026-10-12',delivery_start:'18:00:00',delivery_end:'20:00:00',order_open_at:'2026-10-10 09:00:00',cutoff_at:'2026-10-12 12:00:00'};
    test.each([
      ['2026-10-10 08:59:59','upcoming'],['2026-10-10 09:00:00','open'],['2026-10-12 11:59:59','open'],['2026-10-12 12:00:00','closed'],['2026-10-12 18:30:00','closed'],
    ])('%s 是 %s',(now,state)=>expect(service.slotState(slot,now)).toBe(state));
    test('商家暂停后不能下单',()=>expect(service.slotState({...slot,enabled:0},'2026-10-11 10:00:00')).toBe('paused'));
    test('095 之前的时段：配送开始前就能下单，直到配送结束',()=>{
      const legacy={...slot,order_open_at:null,cutoff_at:'2026-10-12 18:00:00'};
      expect(service.slotState(legacy,'2026-10-11 10:00:00')).toBe('open');
      expect(service.slotState(legacy,'2026-10-12 19:59:59')).toBe('open');
      expect(service.slotState(legacy,'2026-10-12 20:00:00')).toBe('closed');
      expect(service.slotState({...legacy,order_open_at:undefined},'2026-10-11 10:00:00')).toBe('open');
    });
    test('驱动把 DATETIME 读成 Date 时按墙上时间还原',()=>expect(service.describeSlot({...slot,order_open_at:new Date(2026,9,10,9,0,0)},'2026-10-11 00:00:00')).toMatchObject({order_open_at:'2026-10-10 09:00:00',order_close_at:'2026-10-12 12:00:00',order_state:'open'}));
    const draft={delivery_date:'2099-01-05',delivery_start:'18:00',delivery_end:'20:00',label_zh:'晚间',label_en:'Evening'};
    test('日期范围里每天的截单按各自配送日往前推',()=>{
      const days=service.specialSlotRange({...draft,delivery_date_end:'2099-01-07',order_open_at:'2099-01-01T09:00',order_close_days:1,order_close_time:'22:00'});
      expect(days.map(d=>[d.delivery_date,d.order_open_at,d.cutoff_at])).toEqual([['2099-01-05','2099-01-01 09:00:00','2099-01-04 22:00:00'],['2099-01-06','2099-01-01 09:00:00','2099-01-05 22:00:00'],['2099-01-07','2099-01-01 09:00:00','2099-01-06 22:00:00']]);
    });
    test.each([
      ['截单早于开始接单',{order_open_at:'2099-01-05T19:00',order_close_time:'18:00'}],
      ['截单晚于配送结束',{order_close_time:'20:01'}],
      ['开始接单格式不对',{order_open_at:'tomorrow'}],
      ['截单时间格式不对',{order_close_time:'25:00'}],
      ['提前天数为负',{order_close_days:-1}],
    ])('%s 被拒绝',(_name,extra)=>expect(()=>service.specialSlot({...draft,...extra})).toThrow());
  });
  test.each(['2099-02-30','2099-99-99','tomorrow'])('invalid date %s',date=>expect(()=>service.slot({delivery_date:date,cutoff_at:'2099-01-01 16:00:00',label_zh:'演示',label_en:'Demo',capacity:1,enabled:true,is_demo:true})).toThrow());
  test('JSON snapshots decoded',()=>expect(service.decode({items_json:'[1]'}).items_json).toEqual([1]));
  test('transaction commits and releases',async()=>{const conn={beginTransaction:jest.fn(),commit:jest.fn(),rollback:jest.fn(),release:jest.fn()};pool.getConnection.mockResolvedValue(conn);expect(await service.transaction(async()=>5)).toBe(5);expect(conn.commit).toHaveBeenCalled();expect(conn.release).toHaveBeenCalled();});
  test('transaction failure rolls back and releases',async()=>{const conn={beginTransaction:jest.fn(),commit:jest.fn(),rollback:jest.fn(),release:jest.fn()};pool.getConnection.mockResolvedValue(conn);await expect(service.transaction(async()=>{throw Error('test');})).rejects.toThrow('test');expect(conn.rollback).toHaveBeenCalled();expect(conn.commit).not.toHaveBeenCalled();expect(conn.release).toHaveBeenCalled();});
  test('deactivated user cannot write',async()=>{const conn={execute:jest.fn().mockResolvedValue([[{id:1,status:'deactivated'}]])};await expect(service.lockUser(conn,1)).rejects.toThrow();});
  test('checkout rejects legacy and recurring dates that were not explicitly opened',async()=>{
    const execute=jest.fn().mockResolvedValueOnce([[{id:1,status:'active'}]]).mockResolvedValueOnce([[{id:1}]]).mockResolvedValueOnce([[]]).mockResolvedValueOnce([[{id:4,merchant_id:1,is_special:0,enabled:1,delivery_date:'2099-01-01',cutoff_at:'2099-01-01 10:00:00'}]]);
    const conn={beginTransaction:jest.fn(),commit:jest.fn(),rollback:jest.fn(),release:jest.fn(),execute};pool.getConnection.mockResolvedValue(conn);
    await expect(service.checkout(1,{address:{contact_name:'Demo',contact:'demo@example.test',building:'A',room:'1'},slot_id:4,expected_total_cents:100},'explicit-date-key-1234',1)).rejects.toMatchObject({status:409});
    expect(execute).toHaveBeenCalledTimes(4);expect(conn.rollback).toHaveBeenCalled();
  });
  test('checkout rejects a slot before orders open, even though it exists',async()=>{
    const execute=jest.fn().mockResolvedValueOnce([[{id:1,status:'active'}]]).mockResolvedValueOnce([[{id:1}]]).mockResolvedValueOnce([[]]).mockResolvedValueOnce([[{id:4,merchant_id:1,is_special:1,enabled:1,delivery_date:'2099-01-01',delivery_start:'10:00:00',delivery_end:'12:00:00',order_open_at:'2098-12-31 09:00:00',cutoff_at:'2099-01-01 10:00:00'}]]);
    const conn={beginTransaction:jest.fn(),commit:jest.fn(),rollback:jest.fn(),release:jest.fn(),execute};pool.getConnection.mockResolvedValue(conn);
    await expect(service.checkout(1,{address:{contact_name:'Demo',contact:'demo@example.test',building:'A',room:'1'},slot_id:4,expected_total_cents:100},'explicit-date-key-1234',1)).rejects.toMatchObject({status:409,message:expect.stringContaining('下单时段')});
    expect(execute).toHaveBeenCalledTimes(4);expect(conn.rollback).toHaveBeenCalled();
  });
  test('invalid state never opens transaction',async()=>{await expect(service.changeStatus(1,'paid')).rejects.toThrow();expect(pool.getConnection).not.toHaveBeenCalled();});
});

describe('receipt deletion and merchant payment image permissions',()=>{
  const mockTx=rows=>{
    const execute=jest.fn().mockResolvedValueOnce([rows]).mockResolvedValue([{}]);
    const conn={beginTransaction:jest.fn(),commit:jest.fn(),rollback:jest.fn(),release:jest.fn(),execute};
    pool.getConnection.mockResolvedValue(conn);return conn;
  };
  const allowMerchant=()=>query.mockImplementation(async sql=>{
    if(sql.includes('FROM shop_merchants'))return [{id:1,slug:'water-home',enabled:1}];
    if(sql.includes('SELECT role'))return [{role:'merchant',status:'active'}];
    if(sql.includes('shop_merchant_members'))return [{user_id:1}];
    return [];
  });
  test('merchant settings save ignores obsolete delivery areas and delivery-rule text',async()=>{
    allowMerchant();const conn=mockTx([]);
    const res=await authed('put','/admin/settings','merchant').send({payment_zh:'',payment_en:'',payment_methods:[],delivery_zones:[{id:'old',name_zh:'LY1',name_en:'LY1',fee_cents:250}]});
    expect(res.status).toBe(200);expect(conn.execute).toHaveBeenCalledTimes(1);
    const [sql,params]=conn.execute.mock.calls[0];expect(sql).toContain("delivery_notice_zh,delivery_notice_en");expect(sql).not.toContain("delivery_notice_zh = VALUES");expect(params).toHaveLength(3);expect(JSON.parse(params[2])).toEqual([]);
  });
  test.each([['get','/admin/daily-schedule'],['put','/admin/daily-schedule'],['get','/admin/slots'],['put','/admin/slots/new']])('old recurring or generic schedule API is unavailable: %s %s',async(method,path)=>{
    allowMerchant();expect((await authed(method,path,'merchant').send({})).status).toBe(404);
  });
  test('receipt deletion requires login',async()=>expect((await request(app).delete('/api/shop/orders/1/proof')).status).toBe(401));
  test('owner can delete pending receipt atomically and repeatedly',async()=>{
    const conn=mockTx([{id:1,status:'pending_verification'}]);
    expect((await authed('delete','/orders/1/proof')).status).toBe(200);
    expect(conn.execute.mock.calls[0][1]).toEqual([1,1,1]);
    expect(conn.execute.mock.calls[1]).toEqual(['DELETE FROM shop_payment_proofs WHERE order_id=?',[1]]);
    expect(conn.commit).toHaveBeenCalled();
  });
  test('other users or stores cannot delete a receipt',async()=>{const conn=mockTx([]);expect((await authed('delete','/orders/1/proof')).status).toBe(404);expect(conn.execute).toHaveBeenCalledTimes(1);expect(conn.rollback).toHaveBeenCalled();});
  test.each(['confirmed','preparing','delivering','completed','cancelled'])('receipt deletion rejects %s orders',async status=>{const conn=mockTx([{id:1,status}]);expect((await authed('delete','/orders/1/proof')).status).toBe(409);expect(conn.execute).toHaveBeenCalledTimes(1);});
  test('student cannot upload merchant payment codes',async()=>{expect((await authed('post','/admin/payment-images').attach('image',Buffer.from('x'),'qr.png')).status).toBe(403);});
  test('merchant cannot upload into another store',async()=>{query.mockImplementation(async sql=>sql.includes('FROM shop_merchants')?[{id:1}]:sql.includes('SELECT role')?[{role:'merchant',status:'active'}]:[]);expect((await authed('post','/admin/payment-images').attach('image',Buffer.from('x'),'qr.png')).status).toBe(403);});
  test('payment QR rejects forged image bytes',async()=>{allowMerchant();expect((await authed('post','/admin/payment-images','merchant').attach('image',Buffer.from('invalid'),{filename:'qr.png',contentType:'image/png'})).status).toBe(400);});
  test('payment QR rejects files larger than five megabytes',async()=>{allowMerchant();expect((await authed('post','/admin/payment-images','merchant').attach('image',Buffer.alloc(5*1024*1024+1),{filename:'qr.png',contentType:'image/png'})).status).toBe(400);});
  test('merchant QR is decoded and stored under its own store',async()=>{
    allowMerchant();const fs=require('fs');const mkdir=jest.spyOn(fs.promises,'mkdir').mockResolvedValue();const write=jest.spyOn(fs.promises,'writeFile').mockResolvedValue();
    try{const png=await sharp({create:{width:3,height:3,channels:3,background:'#ffffff'}}).png().toBuffer();const r=await authed('post','/admin/payment-images','merchant').attach('image',png,{filename:'qr.png',contentType:'image/png'});expect(r.status).toBe(200);expect(r.body.data.url).toMatch(/^\/api\/shop\/assets\/payment\/1\/[a-f0-9]+\.png$/);expect((await sharp(write.mock.calls[0][1]).metadata()).format).toBe('png');}finally{mkdir.mockRestore();write.mockRestore();}
  });
  test('store member can create a specific-date delivery window',async()=>{
    allowMerchant();query.mockImplementation(async sql=>{
      if(sql.includes('FROM shop_merchants'))return [{id:1,slug:'water-home',enabled:1}];
      if(sql.includes('SELECT role'))return [{role:'merchant',status:'active'}];
      if(sql.includes('shop_merchant_members'))return [{user_id:1}];
      return [];
    });
    const conn=mockTx([]);conn.execute.mockReset().mockImplementation(async sql=>sql.startsWith('INSERT')?[{insertId:42}]:[[]]);
    const res=await authed('put','/admin/special-slots/new','merchant').send({delivery_date:'2099-01-01',delivery_start:'10:30',delivery_end:'12:00',label_zh:'指定日期配送',label_en:'Special delivery'});
    expect(res.status).toBe(200);expect(res.body.data.id).toBe(42);
    expect(conn.execute.mock.calls.find(([sql])=>sql.includes('INSERT INTO shop_slots'))[1]).toEqual([1,'2099-01-01','10:30:00','12:00:00','指定日期配送 10:30-12:00','Special delivery 10:30-12:00',expect.stringMatching(/^\d{4}-\d{2}-\d{2} /),'2099-01-01 12:00:00',100000]);
  });
});

describe('商家接单开关与商品保存',()=>{
  let writes;
  const merchant=(slots=[{id:7}],{active=0,same=[]}={})=>{writes=[];query.mockImplementation(async(sql,params)=>{
    if(sql.includes('FROM shop_merchants'))return [{id:1,slug:'water-home',enabled:1}];
    if(sql.includes('SELECT role'))return [{role:'merchant',status:'active'}];
    if(sql.includes('shop_merchant_members'))return [{user_id:1}];
    if(/^(UPDATE|INSERT INTO) shop_/.test(sql)){writes.push([sql,params]);return {affectedRows:1,insertId:9};}
    if(sql.includes('FROM shop_slots'))return slots;
    return [];
  });
    // 事务里的语句走同一套假数据；COUNT 用 active
    const execute=jest.fn(async(sql,params)=>[sql.includes('COUNT(*)')?[{n:active}]:sql.includes('id<>?')?same:await query(sql,params)]);
    pool.getConnection.mockResolvedValue({beginTransaction:jest.fn(),commit:jest.fn(),rollback:jest.fn(),release:jest.fn(),execute});
  };
  const path='/admin/special-slots';
  test('需要登录和商家身份',async()=>{
    expect((await request(app).patch('/api/shop'+path+'/7/accepting')).status).toBe(401);
    expect((await authed('patch',path+'/7/accepting').send({accepting:false})).status).toBe(403);
  });
  test('暂停单个时段，只动自己店的',async()=>{
    merchant();const res=await authed('patch',path+'/7/accepting','merchant').send({accepting:false});
    expect(res.body.data).toEqual({accepting:false,count:1});expect(writes).toHaveLength(1);expect(writes[0][0]).toContain('merchant_id=?');expect(writes[0][1]).toEqual([0,1,7]);
  });
  test('全部恢复只作用于今天起的时段',async()=>{
    merchant([{id:7},{id:8}]);const res=await authed('patch',path+'/all/accepting','merchant').send({accepting:true});
    expect(res.body.data.count).toBe(2);expect(writes[0][0]).toContain('delivery_date>=?');expect(writes[0][1]).toEqual([1,1,service.campusNow().slice(0,10)]);
  });
  test('参数不对 400，别家时段 404',async()=>{
    merchant([]);
    expect((await authed('patch',path+'/7/accepting','merchant').send({accepting:'no'})).status).toBe(400);
    expect((await authed('patch',path+'/7/accepting','merchant').send({accepting:true})).status).toBe(404);expect(writes).toHaveLength(0);
  });
  const slot={delivery_date:'2099-01-01',delivery_start:'10:30',delivery_end:'12:00',label_zh:'晚间',label_en:'Evening'};
  test('编辑暂停中的时段不会恢复接单',async()=>{
    merchant();expect((await authed('put',path+'/7','merchant').send(slot)).status).toBe(200);expect(writes[0][0]).not.toContain('enabled');
  });
  const saved={id:7,delivery_date:'2099-01-01',delivery_start:'10:30:00',delivery_end:'12:00:00'};
  test('有未完成订单：不能改配送时间，仍可改接单时间',async()=>{
    merchant([saved],{active:2});
    const moved=await authed('put',path+'/7','merchant').send({...slot,delivery_end:'13:00'});
    expect(moved.status).toBe(409);expect(moved.body.message).toContain('2 张未完成');expect(writes).toHaveLength(0);
    expect((await authed('put',path+'/7','merchant').send({...slot,order_close_time:'11:00'})).status).toBe(200);expect(writes).toHaveLength(1);
  });
  test('不能改成或新建已有的同一时段',async()=>{
    merchant([saved],{same:[{id:8}]});
    expect((await authed('put',path+'/7','merchant').send(slot)).status).toBe(409);
    expect((await authed('put',path+'/new','merchant').send(slot)).status).toBe(409);expect(writes).toHaveLength(0);
  });
  test('列表带订单数',async()=>{
    merchant([saved]);const base=query.getMockImplementation();
    query.mockImplementation(async(sql,params)=>sql.includes('GROUP BY slot_id')?[{slot_id:7,orders:'5',active:'2'}]:base(sql,params));
    expect((await authed('get',path,'merchant')).body.data[0]).toMatchObject({id:7,order_count:5,active_orders:2});
  });
  test('删除时段：只标记删除自己店的，并说明还有几张单要送',async()=>{
    merchant([{id:7},{id:8}],{active:3});
    const res=await authed('post',path+'/delete','merchant').send({ids:[8,7,7]});
    expect(res.body.data).toEqual({deleted:2,active_orders:3});
    expect(writes).toHaveLength(1);expect(writes[0][0]).toMatch(/^UPDATE shop_slots SET deleted_at=NOW\(\) WHERE merchant_id=\?/);expect(writes[0][1]).toEqual([1,7,8]);
  });
  test('删除时段：未登录 401，学生 403，参数不对 400，找不到 404，数据库出错 500',async()=>{
    expect((await request(app).post('/api/shop'+path+'/delete').send({ids:[7]})).status).toBe(401);
    expect((await authed('post',path+'/delete').send({ids:[7]})).status).toBe(403);
    merchant([]);
    for(const ids of [undefined,[],['7'],[0]])expect((await authed('post',path+'/delete','merchant').send({ids})).status).toBe(400);
    expect((await authed('post',path+'/delete','merchant').send({ids:[7]})).status).toBe(404);expect(writes).toHaveLength(0);
    const spy=jest.spyOn(console,'error').mockImplementation(()=>{});pool.getConnection.mockRejectedValueOnce(new Error('down'));
    expect((await authed('post',path+'/delete','merchant').send({ids:[7]})).status).toBe(500);spy.mockRestore();
  });
  test('改库存：期间卖出过就不覆盖',async()=>{
    const stockPath='/admin/products/5/stock';
    expect((await authed('patch',stockPath).send({stock:60,expected_stock:50})).status).toBe(403);
    merchant();
    expect((await authed('patch',stockPath,'merchant').send({stock:60,expected_stock:50})).status).toBe(200);expect(writes[0][1]).toEqual([60,5,1,50]);
    const base=query.getMockImplementation();let left=[{stock:47}];
    query.mockImplementation(async(sql,params)=>sql.startsWith('UPDATE shop_products')?{affectedRows:0}:sql.startsWith('SELECT stock')?left:base(sql,params));
    const res=await authed('patch',stockPath,'merchant').send({stock:60,expected_stock:50});expect(res.status).toBe(409);expect(res.body.message).toContain('47');
    left=[];expect((await authed('patch',stockPath,'merchant').send({stock:60,expected_stock:50})).status).toBe(404);
    expect((await authed('patch',stockPath,'merchant').send({stock:60})).status).toBe(400);
    expect((await request(app).patch('/api/shop'+stockPath)).status).toBe(401);
  });
  test('迁移 095 没跑时给出明确原因',async()=>{
    merchant();const base=query.getMockImplementation();
    query.mockImplementation(async(sql,params)=>{if(sql.includes('order_open_at'))throw Object.assign(new Error('Unknown column'),{code:'ER_BAD_FIELD_ERROR'});return base(sql,params);});
    const res=await authed('put',path+'/new','merchant').send(slot);expect(res.status).toBe(503);expect(res.body.code).toBe('ORDER_WINDOW_UNAVAILABLE');
  });
  test('编辑商品资料不带库存时不改库存；带库存时照常更新',async()=>{
    merchant();const {stock,...info}=product;
    expect((await authed('put','/admin/products/5','merchant').send(info)).status).toBe(200);expect(writes[0][0]).not.toContain('stock =');
    expect((await authed('put','/admin/products/5','merchant').send({...info,stock:3})).status).toBe(200);expect(writes[1][0]).toContain('stock =');
    expect((await authed('put','/admin/products/new','merchant').send(info)).status).toBe(400);
  });
});

describe('simplified product fields',()=>{
  test('product introduction and legacy specifications may be omitted or empty',()=>{
    const value=service.product({...product,spec_zh:undefined,spec_en:'',description_zh:'',description_en:undefined});
    expect(value).toMatchObject({spec_zh:'',spec_en:'',description_zh:'',description_en:'',price_cents:100});
  });
  test('optional introduction is sanitized',()=>{
    expect(service.product({...product,description_zh:'<b>说明</b>',description_en:'   '}).description_zh).toBe('说明');
    expect(service.product({...product,description_en:'   '}).description_en).toBe('');
  });
  test.each([42,{},'x'.repeat(2001)])('invalid optional introduction is rejected: %s',description_zh=>{
    expect(()=>service.product({...product,description_zh})).toThrow();
  });
});

describe('store deletion permissions and simplified payment methods',()=>{
  const memberAccess=(role='merchant')=>query.mockImplementation(async sql=>{
    if(sql.includes('FROM shop_merchants'))return [{id:1,slug:'water-home',enabled:1}];
    if(sql.includes('SELECT role'))return [{role,status:'active'}];
    if(sql.includes('shop_merchant_members'))return role==='merchant'?[{user_id:1}]:[];
    return [];
  });
  const deletionConnection=(active=0,refunds=0)=>{
    const execute=jest.fn().mockResolvedValueOnce([[{id:1,slug:'water-home'}]]).mockResolvedValueOnce([[{n:active}]]).mockResolvedValueOnce([[{n:refunds}]]).mockResolvedValueOnce([{}]);
    const conn={beginTransaction:jest.fn(),commit:jest.fn(),rollback:jest.fn(),release:jest.fn(),execute};
    pool.getConnection.mockResolvedValue(conn);return conn;
  };
  test('merchant can soft-delete only the store they manage',async()=>{
    memberAccess('merchant');const conn=deletionConnection();
    const res=await authed('delete','/admin/store','merchant');
    expect(res.status).toBe(200);expect(res.body.data.deleted).toBe(true);
    expect(conn.execute.mock.calls.at(-1)[0]).toContain('SET enabled=0,deleted_at=NOW()');
    expect(conn.commit).toHaveBeenCalled();
  });
  test('还有未完成订单时不能删店，商家和管理员都一样',async()=>{
    for(const [role,path] of [['merchant','/admin/store'],['admin','/admin/stores/1']]){
      memberAccess(role);const conn=deletionConnection(2);
      const res=await authed('delete',path,role);
      expect(res.status).toBe(409);expect(res.body.message).toContain('2 张未完成');
      expect(conn.execute).toHaveBeenCalledTimes(2);expect(conn.rollback).toHaveBeenCalled();
    }
  });
  test('还有待退款的订单时不能删店',async()=>{
    memberAccess('merchant');const conn=deletionConnection(0,1);
    const res=await authed('delete','/admin/store','merchant');
    expect(res.status).toBe(409);expect(res.body.message).toContain('待退款');expect(conn.rollback).toHaveBeenCalled();
  });
  test('ordinary student cannot delete a store',async()=>{
    memberAccess('student');
    expect((await authed('delete','/admin/store')).status).toBe(403);
    expect(pool.getConnection).not.toHaveBeenCalled();
  });
  test('admin can list and soft-delete any active store',async()=>{
    query.mockImplementation(async sql=>{
      if(sql.includes('SELECT role'))return [{role:'admin',status:'active'}];
      if(sql.includes('GROUP_CONCAT(u.username'))return [{id:1,slug:'water-home',name_zh:'水屋',name_en:'Water Home',enabled:1}];
      return [];
    });
    expect((await authed('get','/admin/stores','admin')).body.data).toHaveLength(1);
    const conn=deletionConnection();
    const res=await authed('delete','/admin/stores/1','admin');
    expect(res.status).toBe(200);expect(conn.execute.mock.calls.at(-1)[0]).toContain('deleted_at=NOW()');
  });
  test('payment methods require bilingual names and QR, with server-generated internal IDs',async()=>{
    memberAccess('merchant');const execute=jest.fn().mockResolvedValue([{}]);
    pool.getConnection.mockResolvedValue({beginTransaction:jest.fn(),commit:jest.fn(),rollback:jest.fn(),release:jest.fn(),execute});
    const res=await authed('put','/admin/settings','merchant').send({payment_methods:[{name_zh:'电子钱包',name_en:'E-wallet',qr_url:'/api/shop/assets/payment/1/code.png',note_zh:'旧字段'}]});
    expect(res.status).toBe(200);
    const [sql,params]=execute.mock.calls[0];expect(sql).toContain('payment_methods');
    const methods=JSON.parse(params[1]);expect(methods[0]).toMatchObject({name_zh:'电子钱包',name_en:'E-wallet',qr_url:'/api/shop/assets/payment/1/code.png'});expect(methods[0].id).toBeTruthy();expect(methods[0]).not.toHaveProperty('note_zh');expect(Object.keys(methods[0]).sort()).toEqual(['id','name_en','name_zh','qr_url']);
  });
  test('payment methods may use an HTTPS redirect instead of a QR image',async()=>{
    memberAccess('merchant');const execute=jest.fn().mockResolvedValue([{}]);
    pool.getConnection.mockResolvedValue({beginTransaction:jest.fn(),commit:jest.fn(),rollback:jest.fn(),release:jest.fn(),execute});
    const res=await authed('put','/admin/settings','merchant').send({payment_methods:[{name_zh:'微信支付',name_en:'WeChat Pay',payment_url:'https://pay.example.test/checkout'}]});
    expect(res.status).toBe(200);
    const methods=JSON.parse(execute.mock.calls[0][1][1]);
    expect(methods[0]).toMatchObject({name_zh:'微信支付',name_en:'WeChat Pay',qr_url:'',payment_url:'https://pay.example.test/checkout'});
    expect(methods[0].id).toBeTruthy();
  });
  test('payment methods reject missing bilingual names or QR before writing',async()=>{
    memberAccess('merchant');
    const res=await authed('put','/admin/settings','merchant').send({payment_methods:[{name_zh:'电子钱包',qr_url:'/qr.png'}]});
    expect(res.status).toBe(400);expect(pool.getConnection).not.toHaveBeenCalled();
  });
});

describe('merchant payment settings independent from student catalog',()=>{
 const methods=[{id:'qr',name_zh:'演示收款',name_en:'Demo payment',qr_url:'/demo.png'}];
 function access(role='merchant',member=true,stored=JSON.stringify(methods)){
   query.mockImplementation(async(sql,params)=>{
     if(sql.includes('FROM shop_merchants'))return [{id:1,slug:'water-home',enabled:1}];
     if(sql.includes('SELECT role'))return [{role,status:'active'}];
     if(sql.includes('shop_merchant_members'))return member?[{user_id:1}]:[];
     if(sql.includes('FROM shop_settings')){expect(params).toEqual([1]);return stored===null?[]:[{id:1,payment_methods:stored}];}
     return [];
   });
 }
 test('requires authentication',async()=>{expect((await request(app).get('/api/shop/admin/settings')).status).toBe(401);});
 test.each([['student',true],['merchant',false]])('%s cannot read another store settings',async(role,member)=>{access(role,member);expect((await authed('get','/admin/settings',role)).status).toBe(403);expect(query.mock.calls.some(([sql])=>sql.includes('FROM shop_settings'))).toBe(false);});
 test.each(['merchant','admin'])('%s reads stored methods even without any open ordering slots',async role=>{access(role);const r=await authed('get','/admin/settings',role);expect(r.status).toBe(200);expect(r.body.data).toEqual({id:1,payment_methods:methods,has_payment_methods:true});expect(query.mock.calls.some(([sql])=>sql.includes('shop_slots'))).toBe(false);});
 test('missing configuration is a valid empty result',async()=>{access('merchant',true,null);const r=await authed('get','/admin/settings','merchant');expect(r.status).toBe(200);expect(r.body.data.payment_methods).toEqual([]);expect(r.body.data.has_payment_methods).toBe(false);});
 test('JSON-driver decoded array is supported',async()=>{access('merchant',true,methods);expect((await authed('get','/admin/settings','merchant')).body.data.payment_methods).toEqual(methods);});
});

test('payment settings database failure returns sanitized error without an empty success',async()=>{
 query.mockImplementation(async sql=>{if(sql.includes('FROM shop_merchants'))return [{id:1}];if(sql.includes('SELECT role'))return [{role:'merchant',status:'active'}];if(sql.includes('shop_merchant_members'))return [{user_id:1}];if(sql.includes('FROM shop_settings'))throw Error('private-database-detail');return [];});
 const log=jest.spyOn(console,'error').mockImplementation(()=>{});try{const r=await authed('get','/admin/settings','merchant');expect(r.status).toBe(500);expect(JSON.stringify(r.body)).not.toContain('private-database-detail');expect(r.body.data).toBeUndefined();}finally{log.mockRestore();}
});
