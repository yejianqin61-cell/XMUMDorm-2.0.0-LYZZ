/** 下单、建券用的一次性标识。手机上的旧浏览器（含旧版微信）没有 crypto.randomUUID，直接调用会让按钮没反应。 */
export function newKey() {
  const { crypto } = globalThis;
  if (typeof crypto?.randomUUID === 'function') return crypto.randomUUID();
  const bytes = crypto?.getRandomValues ? crypto.getRandomValues(new Uint8Array(16)) : Array.from({ length: 16 }, () => Math.floor(Math.random() * 256));
  return Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
}
