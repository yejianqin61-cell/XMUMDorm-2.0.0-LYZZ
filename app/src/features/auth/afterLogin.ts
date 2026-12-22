/**
 * 登录后续做原动作（issue 160）。
 *
 * ⛔ 只登记"进某个页面"这类动作：点赞、收藏是开关接口，游客时不知道原状态，
 *    自动补做可能反而取消。登录页关掉（没登录成功）就作废。
 */
let pending: (() => void) | null = null;

export function setAfterLogin(action: () => void): void {
  pending = action;
}

export function takeAfterLogin(): (() => void) | null {
  const action = pending;
  pending = null;
  return action;
}
