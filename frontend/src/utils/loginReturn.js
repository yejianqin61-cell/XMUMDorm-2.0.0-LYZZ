// Keep the target in the URL so reloads and copied login URLs retain it.
// Never accept absolute URLs, authority paths, backslashes or encoded bypasses.
export function safeReturnPath(value) {
  if (typeof value !== 'string' || !value.startsWith('/') || value.startsWith('//')) return null;
  try {
    if ([...value].some(char => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127)) return null;
    if (value.split(/[?#]/, 1)[0].includes('\\')) return null;
    const parsed = new URL(value, 'https://internal.invalid');
    if (parsed.origin !== 'https://internal.invalid') return null;
    // Only the pathname can change navigation authority. Query values may
    // legitimately contain encoded URLs, percent signs, spaces or file paths.
    let decoded = parsed.pathname;
    for (let i = 0; i < 5; i += 1) {
      if (decoded.includes('\\') || [...decoded].some(char => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127)
        || decoded.startsWith('//')) return null;
      const normalized = new URL(decoded, 'https://internal.invalid');
      if (normalized.origin !== 'https://internal.invalid' || normalized.pathname.startsWith('//')
        || /^\/(login|register|reset-password)(\/|$)/i.test(normalized.pathname)) return null;
      const next = decodeURIComponent(decoded);
      if (next === decoded) break;
      decoded = next;
      if (i === 4) return null;
    }
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch { return null; }
}

export function locationPath(location) {
  if (typeof location === 'string') return safeReturnPath(location);
  return location && safeReturnPath(`${location.pathname || '/'}${location.search || ''}${location.hash || ''}`);
}

/** 登录、注册、重置密码三页互相跳转时都带着回跳地址 */
export function authPath(page, location) {
  const target = locationPath(location);
  return target && target !== '/' ? `${page}?${new URLSearchParams({ returnTo: target })}` : page;
}

export function loginPath(location) {
  const target = locationPath(location);
  return target ? `/login?${new URLSearchParams({ returnTo: target })}` : '/login';
}

/** 商城页面（含商家和管理员后台）必须登录，「暂不登录」对它们不生效 */
export function isShopPath(path) {
  return /^\/(shop|myzone\/admin\/shop)(?:[/?#]|$)/i.test(path || '');
}

/** 登录凭证已过期：读不出过期时间的不算过期，交给服务端判断 */
export function isTokenExpired(token, now = Date.now()) {
  try {
    const { exp } = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
    return typeof exp === 'number' && exp * 1000 <= now;
  } catch { return false; }
}

export function loginReturnTarget(location) {
  const params = new URLSearchParams(location.search);
  // An explicitly supplied invalid target must not revive a stale state target.
  return params.has('returnTo') ? safeReturnPath(params.get('returnTo')) || '/'
    : locationPath(location.state?.from) || '/';
}
