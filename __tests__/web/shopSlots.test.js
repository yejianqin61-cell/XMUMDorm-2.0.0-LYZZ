let slotToDraft, slotDraftError, emptySlotDraft;
beforeAll(async () => {
  ({ slotToDraft, slotDraftError, emptySlotDraft } = await import('../../frontend/src/pages/Shop/shopSlots.js'));
});
const slot = { id: 7, delivery_date: '2027-01-01', delivery_start: '18:00:00', delivery_end: '20:00:00', order_open_at: '2026-12-28 09:00:00', order_close_at: '2026-12-31 22:00:00', label_zh: '晚间 18:00-20:00', label_en: 'Evening 18:00-20:00' };

test('编辑时把接单窗口还原成表单值，跨年的提前天数也对', () => {
  expect(slotToDraft(slot)).toEqual({ id: 7, active_orders: 0, delivery_date: '2027-01-01', delivery_date_end: '2027-01-01', delivery_start: '18:00', delivery_end: '20:00',
    order_open_at: '2026-12-28T09:00', order_close_days: 1, order_close_time: '22:00', capacity: '', label_zh: '晚间', label_en: 'Evening' });
  expect(slotToDraft({ ...slot, capacity: 30 }).capacity).toBe(30);
  expect(slotToDraft({ ...slot, capacity: 100000 }).capacity).toBe('');
});
test('旧时段没有开始接单时间：留空，截单落在配送结束', () => {
  expect(slotToDraft({ ...slot, order_open_at: null, order_close_at: '2027-01-01 20:00:00' })).toMatchObject({ order_open_at: '', order_close_days: 0, order_close_time: '20:00' });
});
test('提交前拦住填反的时间', () => {
  const draft = { ...emptySlotDraft, delivery_date: '2027-01-02', delivery_date_end: '2027-01-03', delivery_start: '18:00', delivery_end: '20:00', order_close_time: '17:00' };
  expect(slotDraftError(draft)).toBeNull();
  expect(slotDraftError({ ...draft, order_close_days: 1, order_close_time: '23:00' })).toBeNull();
  for (const bad of [{ delivery_date_end: '2027-01-01' }, { delivery_end: '18:00' }, { order_close_time: '20:30' }, { delivery_date: '' }, { delivery_start: '' }, { delivery_end: '' }, { order_close_time: '' }]) expect(slotDraftError({ ...draft, ...bad })).not.toBeNull();
});
test('有未完成订单的数量带进编辑表单，用来锁住配送时间', () => {
  expect(slotToDraft({ ...slot, active_orders: 3 }).active_orders).toBe(3);
});
