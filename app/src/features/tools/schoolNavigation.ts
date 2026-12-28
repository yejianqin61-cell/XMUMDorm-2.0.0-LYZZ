/**
 * 校方页面要求开新窗口时去哪（issue 183）。
 * 学校域名下的页面留在当前 WebView —— 跳系统浏览器会丢掉登录会话。
 */
export function newWindowAction(url: string): 'same' | 'external' | 'ignore' {
  let target: URL;
  try { target = new URL(url); } catch { return 'ignore'; }
  if (target.protocol !== 'https:' && target.protocol !== 'http:') return 'ignore';
  const host = target.hostname.toLowerCase();
  return host === 'xmu.edu.my' || host.endsWith('.xmu.edu.my') ? 'same' : 'external';
}
