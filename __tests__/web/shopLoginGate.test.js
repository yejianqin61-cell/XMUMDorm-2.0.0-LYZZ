// 商城页面必须登录：谁会被送去登录注册页、登录注册后回到哪里。
const { authPath, isShopPath, isTokenExpired, loginReturnTarget } = require('../../frontend/src/utils/loginReturn');

const token = (payload) => `h.${Buffer.from(JSON.stringify(payload)).toString('base64url')}.s`;

describe('商城登录拦截', () => {
  test.each(['/shop', '/shop/my-orders', '/shop/store/campus-market', '/shop/store/campus-market/products/8', '/shop/cart', '/shop/store/a/manage', '/myzone/admin/shop', '/Shop'])('%s 必须登录', (path) => {
    expect(isShopPath(path)).toBe(true);
  });

  test.each(['/', '/eat', '/shopping', '/myzone', '/myzone/admin', '/marketplace', undefined])('%s 不受影响', (path) => {
    expect(isShopPath(path)).toBe(false);
  });

  test('过期的登录凭证要重新登录，读不出过期时间的交给服务端', () => {
    expect(isTokenExpired(token({ exp: 100, username: '学生' }), 100_000)).toBe(true);
    expect(isTokenExpired(token({ exp: 101 }), 100_000)).toBe(false);
    for (const value of [token({}), 'broken', '', null]) expect(isTokenExpired(value)).toBe(false);
  });

  test('在登录、注册、重置密码之间跳转不丢回跳地址', () => {
    const target = '/shop/store/campus-market/products/8?from=group';
    for (const page of ['/login', '/register', '/reset-password']) {
      const url = new URL(authPath(page, target), 'https://local.test');
      expect(url.pathname).toBe(page);
      expect(loginReturnTarget({ search: url.search })).toBe(target);
    }
    expect(authPath('/register', '/')).toBe('/register');
    expect(authPath('/register', 'https://evil.test')).toBe('/register');
  });
});
