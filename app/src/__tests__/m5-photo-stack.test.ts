/** 叠卡翻图的判定（线框 2026-12-25）。斜向容差由两个原生阈值的比值决定。 */
import { STACK_ACTIVE_X, STACK_FAIL_Y, stackPeek, stackTarget } from '@/features/campus/PhotoStack';

it('拨得够远或够快才换页，首尾不循环', () => {
  expect(stackTarget(0, 3, -80, 0)).toBe(1);
  expect(stackTarget(1, 3, 20, 900)).toBe(0);
  expect(stackTarget(1, 3, -30, -200)).toBe(1);
  expect(stackTarget(0, 3, 200, 0)).toBe(0);
  expect(stackTarget(2, 3, -200, 0)).toBe(2);
});

it('至少 50° 以内的斜拨算翻图，且在页面滚动阈值（8dp）之前激活', () => {
  const degrees = (Math.atan(STACK_FAIL_Y / STACK_ACTIVE_X) * 180) / Math.PI;
  expect(degrees).toBeGreaterThanOrEqual(50);
  expect(STACK_ACTIVE_X).toBeLessThan(8);
});

it('单张不留白', () => {
  expect(stackPeek(1)).toBe(0);
  expect(stackPeek(2)).toBeLessThan(stackPeek(3));
  expect(stackPeek(9)).toBe(stackPeek(3));
});
