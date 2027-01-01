/** 人机验证：没配置就放行；配了以后没有 token、核对不过、连不上 Cloudflare 都不发码。 */
const { captchaSiteKey, checkCaptcha } = require('../../services/captcha');

const reply = (body) => { global.fetch = jest.fn().mockResolvedValue({ json: async () => body }); };
const realFetch = global.fetch;
beforeEach(() => {
  process.env.TURNSTILE_SITE_KEY = 'site';
  process.env.TURNSTILE_SECRET_KEY = 'secret';
  reply({ success: true });
  jest.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  jest.restoreAllMocks();
  global.fetch = realFetch;
  delete process.env.TURNSTILE_SITE_KEY;
  delete process.env.TURNSTILE_SECRET_KEY;
});

it('通过：把 token 和密钥发给 Cloudflare 核对', async () => {
  expect(captchaSiteKey()).toBe('site');
  expect(await checkCaptcha('tok')).toBe('ok');
  expect(JSON.parse(fetch.mock.calls[0][1].body)).toEqual({ secret: 'secret', response: 'tok' });
});

it('没有 token 或格式不对：不问 Cloudflare，直接不过', async () => {
  for (const token of [undefined, '', 123, {}, 'x'.repeat(2049)]) expect(await checkCaptcha(token)).toBe('failed');
  expect(fetch).not.toHaveBeenCalled();
});

it('token 无效或用过：不过', async () => {
  reply({ success: false, 'error-codes': ['timeout-or-duplicate'] });
  expect(await checkCaptcha('tok')).toBe('failed');
});

it('连不上或密钥填错：不放行', async () => {
  reply({ success: false, 'error-codes': ['invalid-input-secret'] });
  expect(await checkCaptcha('tok')).toBe('unavailable');
  global.fetch = jest.fn().mockRejectedValue(new Error('down'));
  expect(await checkCaptcha('tok')).toBe('unavailable');
});

it('少配一个就不启用', async () => {
  delete process.env.TURNSTILE_SITE_KEY;
  expect([captchaSiteKey(), await checkCaptcha()]).toEqual(['', 'ok']);
  process.env.TURNSTILE_SITE_KEY = 'site';
  delete process.env.TURNSTILE_SECRET_KEY;
  expect([captchaSiteKey(), await checkCaptcha()]).toEqual(['', 'ok']);
});
