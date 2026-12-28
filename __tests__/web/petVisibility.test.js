// 站娘显示开关：默认不显示，只有用户打开过才显示。
const load = (localStorage) => {
  jest.resetModules();
  global.window = { localStorage, addEventListener: jest.fn(), removeEventListener: jest.fn() };
  return require('../../frontend/src/pet/visibility');
};

const storage = (initial = {}) => {
  const data = { ...initial };
  return {
    getItem: (key) => (key in data ? data[key] : null),
    setItem: (key, value) => { data[key] = String(value); },
  };
};

const originalWindow = global.window;
afterEach(() => { global.window = originalWindow; });

describe('站娘显示开关', () => {
  test('没设置过时不显示', () => {
    expect(load(storage()).isPetVisible()).toBe(false);
  });

  test('隐藏过的不显示，主动唤回过的保持显示', () => {
    expect(load(storage({ 'dorm-pet-hidden': 'true' })).isPetVisible()).toBe(false);
    expect(load(storage({ 'dorm-pet-hidden': 'false' })).isPetVisible()).toBe(true);
  });

  test('切换后立即通知页面，刷新后仍记得', () => {
    const saved = storage();
    const pet = load(saved);
    const notify = jest.fn();
    const stop = pet.subscribePetVisible(notify);
    pet.setPetVisible(true);
    expect(notify).toHaveBeenCalledTimes(1);
    expect(load(saved).isPetVisible()).toBe(true);
    stop();
    pet.setPetVisible(false);
    expect(notify).toHaveBeenCalledTimes(1);
  });

  test('浏览器禁用存储时，开关在本页仍有效', () => {
    const blocked = () => { throw new Error('blocked'); };
    const pet = load({ getItem: blocked, setItem: blocked });
    expect(pet.isPetVisible()).toBe(false);
    pet.setPetVisible(true);
    expect(pet.isPetVisible()).toBe(true);
  });
});
