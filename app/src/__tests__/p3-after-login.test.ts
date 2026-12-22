/** issue 160：登录后续做只取一次。 */
import { setAfterLogin, takeAfterLogin } from '@/features/auth/afterLogin';

it('待续动作只能取走一次，后登记的覆盖先登记的', () => {
  expect(takeAfterLogin()).toBeNull();
  const first = jest.fn();
  const second = jest.fn();
  setAfterLogin(first);
  setAfterLogin(second);
  expect(takeAfterLogin()).toBe(second);
  expect(takeAfterLogin()).toBeNull();
});
