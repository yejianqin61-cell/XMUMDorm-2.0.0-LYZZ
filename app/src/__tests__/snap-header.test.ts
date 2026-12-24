import { nextSnap, SNAP_THRESHOLD } from '@/components/ui/SnapHeader';

it('collapses only when scrolling down past the threshold', () => {
  expect(nextSnap(false, SNAP_THRESHOLD, 0)).toBe(false);
  expect(nextSnap(false, SNAP_THRESHOLD + 1, 0)).toBe(true);
});

it('stays collapsed on a small scroll back and expands at the top', () => {
  expect(nextSnap(true, 80, 120)).toBe(true);
  expect(nextSnap(true, 0, 40)).toBe(false);
  expect(nextSnap(true, -20, 0)).toBe(false);
});
