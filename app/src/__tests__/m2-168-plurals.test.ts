import { translate } from '@/i18n';

describe('issue 168 · 英文复数', () => {
  it('1 用单数，其余用复数；一条里两个数各算各的', () => {
    expect(translate('en', 'clubs.followers', { n: 1 })).toBe('1 follower');
    expect(translate('en', 'clubs.followers', { n: 0 })).toBe('0 followers');
    expect(translate('en', 'me.posts.meta', { likes: 1, comments: 3 })).toBe('1 like · 3 comments');
  });

  it('中文不受影响；缺参数保留原样便于排查', () => {
    expect(translate('zh', 'clubs.followers', { n: 1 })).toBe('1 人关注');
    expect(translate('en', 'clubs.followers')).toContain('{n}');
  });
});
