/**
 * 登录后续做原动作（issue 160）。
 *
 * ⛔ 点赞、收藏是开关接口：续做必须先按本人身份查一次状态、没做过才补做，
 *    否则可能反而取消。登录页关掉（没登录成功）就作废。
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
