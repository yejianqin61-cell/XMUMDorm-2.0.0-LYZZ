/** #169：发布侧最低门槛。 */
const express = require('express');
const supertest = require('supertest');

jest.mock('../../database', () => ({ query: jest.fn().mockResolvedValue({ insertId: 7 }) }));
jest.mock('../../middleware/auth', () => (req, res, next) => { req.user = { id: 1, role: 'student' }; next(); });
jest.mock('../../middleware/checkSanction', () => ({ checkSanction: (req, res, next) => next() }));
jest.mock('../../services/termsAcceptance', () => ({ requireCurrentTerms: (req, res, next) => next() }));
jest.mock('../../middleware/sensitiveWordFilter', () => (req, res, next) => next());

const { publishLimitError } = require('../../utils/publishLimits');

it('门槛规则', () => {
  expect(publishLimitError({ title: '书', amount: 5 })).toMatch('2');
  expect(publishLimitError({ title: '台灯', amount: 99999999 })).toMatch('100000');
  expect(publishLimitError({ title: '台灯', amount: 100000 })).toBeNull();
  expect(publishLimitError({ title: null, amount: null })).toBeNull();
});

it.each([
  [{ title: '书', contactInfo: 'x', reward: 1 }, 400],
  [{ title: '取快递', contactInfo: 'x', reward: 99999999 }, 400],
  [{ title: '取快递', contactInfo: 'x', reward: 3 }, 201],
])('发跑腿 %j → %i', async (body, status) => {
  const app = express();
  app.use(express.json());
  app.use('/api/errands', require('../../routes/errands'));
  const res = await supertest(app).post('/api/errands').send(body);
  expect(res.status).toBe(status);
});
