/** #233：开发贡献榜 */
const express = require('express');
const request = require('supertest');
const { createContributorService } = require('../../services/githubContributors');
const { createContributeRouter } = require('../../routes/contribute');

const account = (login, type = 'User') => ({ login, type, avatar_url: `https://a/${login}`, html_url: `https://g/${login}` });
const ok = (body) => ({ ok: true, json: async () => body });

it('总榜去掉机器人和 AI 协作账号，不带邮箱', async () => {
  const fetchImpl = jest.fn(async () => ok([
    { ...account('ann'), contributions: 5, email: 'a@x.y' }, { ...account('claude'), contributions: 9 }, { ...account('bot', 'Bot'), contributions: 7 },
  ]));
  const data = await createContributorService({ fetchImpl })('all');
  expect(data.list).toEqual([{ rank: 1, login: 'ann', avatar: 'https://a/ann', url: 'https://g/ann', commits: 5 }]);
});

it('近 30 天按人累加，跳过合并提交；GitHub 失败时给上一次结果', async () => {
  let now = 1_000_000_000_000;
  const fetchImpl = jest.fn(async () => ok([
    { author: account('ann'), parents: [1] }, { author: account('bo'), parents: [1] }, { author: account('ann'), parents: [1] },
    { author: account('bo'), parents: [1, 2] }, { author: null, parents: [1] },
  ]));
  const board = createContributorService({ fetchImpl, clock: () => now });
  const first = await board('30d');
  expect(first.list.map((row) => [row.login, row.commits])).toEqual([['ann', 2], ['bo', 1]]);
  now += 2 * 60 * 60 * 1000;
  fetchImpl.mockResolvedValueOnce({ ok: false, status: 403 });
  await expect(board('30d')).resolves.toEqual(first);
});

it('接口：range 校验与 GitHub 不可用', async () => {
  const app = express();
  app.use('/api/contribute', createContributeRouter({ query: jest.fn(), cache: {}, auth: (_q, _s, next) => next(), assetUrl: (x) => x, developers: jest.fn().mockRejectedValue(new Error('x')) }));
  await request(app).get('/api/contribute/developers?range=week').expect(400);
  await request(app).get('/api/contribute/developers').expect(502);
});
