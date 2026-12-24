const { thumbKeyFor } = require('../../utils/thumbs');

test('缩略图键：帖子与二手有，其他与缩略图自身没有', () => {
  expect(thumbKeyFor('posts/post_7_1.webp')).toBe('posts/thumbs/post_7_1.webp');
  expect(thumbKeyFor('marketplace/items/item_3_1.webp')).toBe('marketplace/thumbs/item_3_1.webp');
  expect(thumbKeyFor('posts/thumbs/post_7_1.webp')).toBeNull();
  expect(thumbKeyFor('avatars/a.png')).toBeNull();
  expect(thumbKeyFor(null)).toBeNull();
});
