/** 发布侧最低门槛（#169）：拦住线上出现过的「RM 99999999」「单字标题」这类内容。 */
const MIN_TITLE_LENGTH = 2;
const MAX_AMOUNT = 100000;

/** 返回可直接给用户看的原因；通过返回 null。传 undefined / null 表示这一项没改。 */
function publishLimitError({ title, amount }) {
  if (title != null && [...String(title)].length < MIN_TITLE_LENGTH) return `标题至少 ${MIN_TITLE_LENGTH} 个字`;
  if (amount != null && amount > MAX_AMOUNT) return `金额不能超过 RM ${MAX_AMOUNT}`;
  return null;
}

module.exports = { publishLimitError, MIN_TITLE_LENGTH, MAX_AMOUNT };
