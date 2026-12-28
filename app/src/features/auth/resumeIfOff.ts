/**
 * 登录后续做开关类操作（issue 160）：按本人身份先查一次，**确认没做过**才补做，
 * 否则开关接口会把已有的点赞、关注取消掉。查询或补做失败都不打扰，用户可再点。
 */
export async function resumeIfOff(
  read: () => Promise<unknown>,
  write: () => Promise<unknown>,
  refresh: () => unknown = () => undefined
): Promise<void> {
  try {
    if ((await read()) === false) await write();
  } catch {
    // 页面按服务端状态显示
  }
  await refresh();
}
