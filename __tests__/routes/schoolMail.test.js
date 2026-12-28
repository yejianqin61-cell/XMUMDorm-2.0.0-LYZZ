const express = require('express');
const request = require('supertest');

jest.mock('../../database', () => ({ query: jest.fn(), pool: {} }));

const { createSchoolMailRouter } = require('../../routes/schoolMail');
const { createIngest } = require('../../services/schoolMail/ingest');
const { createClassifier } = require('../../services/schoolMail/classify');

const eml = ({ from = 'office@xmu.edu.my', subject = 'Fwd: Public lecture', body = 'Join us on Friday.\n\nDISCLAIMER: confidential' } = {}) =>
  Buffer.from(`From: Office <${from}>\r\nTo: news@xmumdorm.com\r\nSubject: ${subject}\r\nMessage-ID: <m1@xmu.edu.my>\r\nContent-Type: text/plain; charset=utf-8\r\n\r\n${body}\r\n`);

const fakeNews = () => ({
  findByRequestKey: jest.fn().mockResolvedValue(null),
  createDraft: jest.fn().mockResolvedValue({ id: '7' }),
});

const appWith = options => {
  const app = express();
  app.use('/in', createSchoolMailRouter(options));
  return app;
};

const post = (app, raw, secret = 's3cret') => request(app)
  .post('/in').set('Content-Type', 'message/rfc822').set('X-Mail-Secret', secret).send(raw);

const setup = (news = fakeNews(), category = 'lecture') => {
  const classify = jest.fn().mockResolvedValue({ category });
  const ingest = createIngest({ news, classify, findAdminId: async () => 1 });
  return { news, classify, app: appWith({ secret: 's3cret', ingest }) };
};

describe('POST school mail', () => {
  it('turns a school notice into a draft, without prefix or disclaimer', async () => {
    const { app, news } = setup();
    const res = await post(app, eml());
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ status: 'draft', postId: '7' });
    expect(news.createDraft).toHaveBeenCalledWith(1, {
      title: 'Public lecture', content: 'Join us on Friday.', category: 'lecture',
      audience: { scope: 'all', collegeIds: [] }, imageAssetIds: [],
    }, expect.stringMatching(/^mail:[0-9a-f]{64}$/));
  });

  it('ignores senders outside the school domain', async () => {
    const { app, news } = setup();
    for (const from of ['someone@gmail.com', 'a@evilxmu.edu.my']) {
      const res = await post(app, eml({ from }));
      expect(res.body.data).toEqual({ status: 'skipped', reason: 'sender' });
    }
    expect(news.createDraft).not.toHaveBeenCalled();
  });

  it('does not create or classify the same message twice', async () => {
    const news = fakeNews();
    news.findByRequestKey.mockResolvedValue(9);
    const { app, classify } = setup(news);
    const res = await post(app, eml());
    expect(res.body.data).toEqual({ status: 'duplicate', postId: '9' });
    expect(classify).not.toHaveBeenCalled();
  });

  it('rejects a wrong secret and stays off without one', async () => {
    const { app, news } = setup();
    expect((await post(app, eml(), 'wrong')).status).toBe(401);
    expect((await post(appWith({ secret: '', ingest: jest.fn() }), eml())).status).toBe(503);
    expect(news.createDraft).not.toHaveBeenCalled();
  });

  it('returns 400 without a message and 500 when saving fails', async () => {
    const news = fakeNews();
    news.createDraft.mockRejectedValue(new Error('db down'));
    const { app } = setup(news);
    expect((await request(app).post('/in').set('X-Mail-Secret', 's3cret')).status).toBe(400);
    jest.spyOn(console, 'error').mockImplementation(() => {});
    expect((await post(app, eml())).status).toBe(500);
    console.error.mockRestore();
  });
});

describe('school mail classifier', () => {
  const config = { baseUrl: 'https://ai.example/v1', apiKey: 'k', model: 'm' };
  const answer = content => jest.fn().mockResolvedValue({ ok: true, json: async () => ({ choices: [{ message: { content } }] }) });

  it('keeps only known categories', async () => {
    const mail = { subject: 's', content: 'c' };
    expect(await createClassifier({ ...config, fetchImpl: answer('Competition.') })(mail)).toEqual({ category: 'competition' });
    expect(await createClassifier({ ...config, fetchImpl: answer('none') })(mail)).toEqual({ category: null });
  });

  it('leaves the category to the admin when the service fails or is not set up', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    const down = jest.fn().mockRejectedValue(new Error('timeout'));
    expect(await createClassifier({ ...config, fetchImpl: down })({ subject: 's', content: 'c' })).toEqual({ category: null });
    expect(await createClassifier({ baseUrl: '', apiKey: '', model: '' })({ subject: 's', content: 'c' })).toEqual({ category: null });
    console.error.mockRestore();
  });
});
