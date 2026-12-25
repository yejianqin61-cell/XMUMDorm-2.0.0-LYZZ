import { settleTarget, SNAP_THRESHOLD } from '@/components/ui/SnapHeader';

const H = 200;

it('settles in the direction of the swipe', () => {
  expect(settleTarget(SNAP_THRESHOLD + 1, 0, H)).toBe(H);
  expect(settleTarget(120, H, H)).toBe(0);
  // 惯性从很深的地方滚上来，停在页头中间 → 展开
  expect(settleTarget(120, 900, H)).toBe(0);
});

it('returns to where it was after a light touch', () => {
  expect(settleTarget(SNAP_THRESHOLD, 0, H)).toBe(0);
  expect(settleTarget(H - 5, H, H)).toBe(H);
});

it('leaves the list alone at the top and past the header', () => {
  expect(settleTarget(0, 80, H)).toBeNull();
  expect(settleTarget(H, 0, H)).toBeNull();
  expect(settleTarget(900, 0, H)).toBeNull();
  // 布局高度带小数时不来回修正
  expect(settleTarget(H - 0.6, 0, H)).toBeNull();
  expect(settleTarget(20, 0, 0)).toBeNull();
});
