export const CAMPUS_EMAIL_SUFFIX = '@xmu.edu.my';

/** 只填了学号（没写 @）就补上学校后缀；其余只去空格、转小写。后端 `routes/auth.js` 有同一条规则。 */
export function completeCampusEmail(value) {
  const text = String(value ?? '').trim().toLowerCase();
  return /^[a-z0-9._-]+$/.test(text) ? text + CAMPUS_EMAIL_SUFFIX : text;
}
