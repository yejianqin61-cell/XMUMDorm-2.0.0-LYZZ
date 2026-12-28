/** issue 219：失败分类只有一处，网络 / 登录 / 权限 / 服务故障分开。 */
import { onlineManager } from '@tanstack/react-query';

import { toAppError } from '@/i18n/toAppError';

describe('toAppError', () => {
  afterEach(() => onlineManager.setOnline(true));

  it.each([
    [400, 'validation'], [401, 'signin'], [403, 'permission'], [404, 'content'],
    [408, 'timeout'], [409, 'conflict'], [500, 'server'], [503, 'server'], [504, 'timeout'], [418, 'unknown'],
  ])('HTTP %i → %s', (status, kind) => {
    expect(toAppError({ status }).kind).toBe(kind);
  });

  it('没有状态码时按网络原因分', () => {
    expect(toAppError(new TypeError('Network request failed')).kind).toBe('unreachable');
    expect(toAppError(Object.assign(new Error('x'), { name: 'AbortError' })).kind).toBe('timeout');
    onlineManager.setOnline(false);
    expect(toAppError(new TypeError('Network request failed')).kind).toBe('offline');
  });

  it('已经分类过的原样返回；条款未接受单独处理；其它兜底', () => {
    const typed = { kind: 'timeout' as const, target: 't' };
    expect(toAppError(typed)).toBe(typed);
    expect(toAppError({ status: 403, body: { code: 'TERMS_NOT_ACCEPTED' } }).kind).toBe('terms');
    expect(toAppError('boom').kind).toBe('unknown');
  });
});
