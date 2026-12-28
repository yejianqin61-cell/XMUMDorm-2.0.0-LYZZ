const createDormId = require('../../utils/dormId');
const { withDormId } = require('../../utils/dormId');

test('六位数字；撞号换一个重试，别的错误原样抛出', async () => {
  for (let i = 0; i < 50; i++) expect(createDormId()).toMatch(/^[1-9]\d{5}$/);
  const insert = jest.fn()
    .mockRejectedValueOnce(Object.assign(new Error("Duplicate entry for key 'users.uq_users_dorm_id'"), { code: 'ER_DUP_ENTRY' }))
    .mockResolvedValueOnce('ok');
  await expect(withDormId(insert)).resolves.toMatchObject({ result: 'ok' });
  expect(insert).toHaveBeenCalledTimes(2);
  const other = Object.assign(new Error("Duplicate entry for key 'users.email'"), { code: 'ER_DUP_ENTRY' });
  await expect(withDormId(jest.fn().mockRejectedValue(other))).rejects.toBe(other);
});
