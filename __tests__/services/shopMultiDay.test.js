/** 送水多日订购（issue 239）：每天一张单、只限水、库存按天扣、付款截图覆盖同一批。 */
jest.mock('../../database', () => ({ query: jest.fn(), pool: { getConnection: jest.fn() } }));
const { pool } = require('../../database');
const shop = require('../../services/shop');

const address = { contact_name: 'a', contact: '1', building: 'D6', room: '101' };
const slot = (id, date) => ({ id, merchant_id: 1, is_special: 1, enabled: 1, capacity: 10, delivery_date: date, delivery_start: '10:00:00', delivery_end: '12:00:00', cutoff_at: `${date} 10:00:00`, label_zh: 'x', label_en: 'x', is_demo: 0 });
const water = { id: 5, merchant_id: 1, category: 'water', price_cents: 600, stock: 10, sold_out: 0, deleted_at: null, name_zh: '水', name_en: 'Water', spec_zh: '', spec_en: '', is_demo: 0 };

let writes;
function connection(overrides = {}) {
  const slots = overrides.slots ?? { 1: slot(1, '2099-01-01'), 2: slot(2, '2099-01-02'), 3: slot(3, '2099-01-03') };
  const product = overrides.product ?? water;
  writes = [];
  let nextId = 100;
  return {
    beginTransaction: jest.fn(), commit: jest.fn(), rollback: jest.fn(), release: jest.fn(),
    execute: jest.fn(async (sql, params) => {
      if (/^(INSERT|UPDATE)/.test(sql)) { writes.push([sql, params]); return [{ insertId: nextId++ }]; }
      if (sql.startsWith('SELECT id, status FROM users')) return [[{ id: 1, status: 'active' }]];
      if (sql.includes('FROM shop_merchants')) return [[{ id: 1 }]];
      if (sql.includes('idempotency_key = ?')) return [overrides.existing ?? []];
      if (sql.includes('FROM shop_slots')) return [[slots[params[0]]].filter(Boolean)];
      if (sql.includes('FROM shop_orders WHERE slot_id')) return [[]];
      if (sql.includes('FROM shop_cart_items')) return [[{ product_id: 5, quantity: 2 }]];
      if (sql.includes('FROM shop_products')) return [[product]];
      if (sql.includes('FROM shop_settings')) return [[{ payment_zh: '', payment_en: '', payment_methods: '[]' }]];
      if (sql.includes('FROM shop_orders WHERE id = ?')) return [[{ id: 100 }]];
      return [[]];
    }),
  };
}
const inserts = () => writes.filter(([sql]) => sql.startsWith('INSERT INTO shop_orders'));
const order = (extra = {}) => ({ address, slot_ids: [2, 1, 3], expected_total_cents: 3600, ...extra });
const key = 'abcdefghijklmnop';

beforeEach(() => pool.getConnection.mockReset());

it('三天三张单，按日期排序，每张只记当天金额，库存扣三天的量', async () => {
  pool.getConnection.mockResolvedValue(connection());
  const result = await shop.checkoutDays(1, order(), key);
  expect(result.replayed).toBe(false);
  expect(inserts().map(([, params]) => [params[1], params[2], params[8]])).toEqual([[1, `${key}-d1`, 1200], [2, `${key}-d2`, 1200], [3, `${key}-d3`, 1200]]);
  expect(writes.find(([sql]) => sql.startsWith('UPDATE shop_products'))[1]).toEqual([6, 5]);
});

it.each([
  ['一天都没选', order({ slot_ids: [] }), {}, /1 到 14 天/],
  ['过期的日子', order(), { slots: { 1: slot(1, '2000-01-01'), 2: slot(2, '2099-01-02'), 3: slot(3, '2099-01-03') } }, /不能预订/],
  ['同一天两个时段', order(), { slots: { 1: slot(1, '2099-01-01'), 2: slot(2, '2099-01-01'), 3: slot(3, '2099-01-03') } }, /同一天/],
  ['购物车里有别的', order(), { product: { ...water, category: 'snacks' } }, /只限饮用水/],
  ['库存不够三天', order(), { product: { ...water, stock: 5 } }, /库存不足/],
  ['金额对不上', order({ expected_total_cents: 1200 }), {}, /价格已变更/],
])('%s 整单拒绝，不写任何订单', async (_name, body, overrides, message) => {
  pool.getConnection.mockResolvedValue(connection(overrides));
  await expect(shop.checkoutDays(1, body, key)).rejects.toThrow(message);
  expect(inserts()).toHaveLength(0);
});

it('付款截图：单日单只写自己，多日单写同一批', async () => {
  const conn = { execute: jest.fn(async () => [[{ id: 7 }, { id: 8 }]]) };
  expect(await shop.pendingTargets(conn, { id: 3, idempotency_key: 'plain_key_000000' }, 1, 1)).toEqual([3]);
  expect(await shop.pendingTargets(conn, { id: 7, idempotency_key: 'abc_def-d2' }, 1, 1)).toEqual([7, 8]);
  expect(conn.execute.mock.calls[0][1]).toEqual([1, 1, 'abc\\_def-d%']);
});
