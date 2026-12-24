const { randomInt } = require('crypto');

/** DORM ID：随机六位数（所有者 2026-12-24）。随机号不暴露注册人数和先后。 */
function createDormId() {
  return String(randomInt(100000, 1000000));
}

/** 带撞号重试的写入：`insert(dormId)` 撞上唯一索引就换一个号再试 */
async function withDormId(insert) {
  for (let attempt = 1; ; attempt++) {
    const dormId = createDormId();
    try {
      return { dormId, result: await insert(dormId) };
    } catch (error) {
      const collided = error?.code === 'ER_DUP_ENTRY' && String(error.message).includes('dorm_id');
      if (!collided || attempt >= 10) throw error;
    }
  }
}

module.exports = createDormId;
module.exports.withDormId = withDormId;
