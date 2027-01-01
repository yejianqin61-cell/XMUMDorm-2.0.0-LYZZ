'use strict';

const CAMPUS_EMAIL_SUFFIX = '@xmu.edu.my';

/** 只填了学号（没写 @）就补上学校后缀。`shared/utils/campusEmail.js` 有同一条规则。 */
function campusEmail(value) {
  const text = String(value || '').trim().toLowerCase();
  return /^[a-z0-9._-]+$/.test(text) ? `${text}${CAMPUS_EMAIL_SUFFIX}` : text;
}

module.exports = { CAMPUS_EMAIL_SUFFIX, campusEmail };
