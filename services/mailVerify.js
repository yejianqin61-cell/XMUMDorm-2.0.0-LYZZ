'use strict';
const { dkimVerify } = require('mailauth/lib/dkim/verify');
const { CAMPUS_EMAIL_SUFFIX } = require('../utils/campusEmail');

/** 学校自己的域名，以及学校微软租户的默认签名域名 */
const SIGNING_DOMAINS = new Set(['xmu.edu.my', 'xmueducn.onmicrosoft.com']);

/** 去掉了易混的 0、O、1、I、L */
const TOKEN_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const TOKEN_PATTERN = /^DORM-[A-HJKMNP-Z2-9]{8}$/;

/**
 * 核对一封原始邮件，返回 `{ email, token }` 或 `{ reason }`。发件人可以随便伪造，所以只认学校的 DKIM 签名：
 * - 只有一个发件人，且 From、Subject 都在签名范围内，取的也是被签名的那一行；
 * - 正文没有用 `l=` 只签一部分；
 * - 主题必须正好是代码。回复、转发、自动回复都会带前缀，因此骗学生「回一封信」拿不到有效证明。
 */
async function readVerificationMail(raw, { resolver } = {}) {
  const result = await dkimVerify(raw, resolver ? { resolver } : {});
  const email = String(result.headerFrom?.[0] || '').toLowerCase();
  if (result.fromFields !== 1 || result.headerFrom.length !== 1 || !email.endsWith(CAMPUS_EMAIL_SUFFIX)) return { reason: 'sender' };

  const signature = (result.results || []).find((item) => item.status?.result === 'pass'
    && SIGNING_DOMAINS.has(String(item.signingDomain).toLowerCase())
    && !item.canonBodyLengthLimited
    && item.signatureTimeValid !== false
    && signedHeader(item, 'from').length === 1
    && signedHeader(item, 'subject').length === 1);
  if (!signature) return { reason: 'signature' };

  const token = signedHeader(signature, 'subject')[0].trim().toUpperCase();
  return TOKEN_PATTERN.test(token) ? { email, token } : { reason: 'subject' };
}

/** 被签名的某个头的值（折行已合并） */
function signedHeader(signature, name) {
  return (signature.signingHeaders?.headers || [])
    .map((line) => /^([^:]+):([\s\S]*)$/.exec(String(line)))
    .filter((match) => match && match[1].trim().toLowerCase() === name)
    .map((match) => match[2].replace(/\r?\n[ \t]+/g, ' '));
}

/** 收信地址和收信密钥都配好才开放；否则页面不显示入口 */
const verifyAddress = () => (process.env.SCHOOL_MAIL_SECRET ? String(process.env.MAIL_VERIFY_ADDRESS || '').trim() : '');

module.exports = { readVerificationMail, TOKEN_ALPHABET, verifyAddress };
