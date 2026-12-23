/** issue 160：登录后续做开关类操作，只有确认没做过才补做。 */
import { resumeIfOff } from '@/features/auth/resumeIfOff';

it.each([
  [false, 1],
  [true, 0],
  [undefined, 0],
])('读到 %s → 写 %i 次', async (state, calls) => {
  const write = jest.fn(async () => undefined);
  const refresh = jest.fn();
  await resumeIfOff(async () => state, write, refresh);
  expect(write).toHaveBeenCalledTimes(calls);
  expect(refresh).toHaveBeenCalledTimes(1);
});

it('读取失败不补做，也不抛错', async () => {
  const write = jest.fn();
  await resumeIfOff(async () => { throw new Error('offline'); }, write);
  expect(write).not.toHaveBeenCalled();
});
