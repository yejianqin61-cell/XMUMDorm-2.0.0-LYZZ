'use strict';
/**
 * 「收不到验证码」的备用验证：学生用学校邮箱把一次性代码发给我们。
 * 核对通过后直接发一个普通验证码给页面，注册和重置密码的后续流程不变。
 *
 * 复用 `email_verification_codes`：scene 加 `mail_` 前缀，used_at = 收到邮件的时间。
 */
const express = require('express');
const bcrypt = require('bcryptjs');
const { createHash, randomInt, timingSafeEqual } = require('node:crypto');
const { query } = require('../database');
const { CAMPUS_EMAIL_SUFFIX, campusEmail } = require('../utils/campusEmail');
const { readVerificationMail, TOKEN_ALPHABET } = require('../services/mailVerify');

const SCENES = new Set(['register', 'reset_password']);
const DAILY_LIMIT = 10;
const VALID_MINUTES = 30;
const digest = (value) => createHash('sha256').update(String(value)).digest();
const tokenHash = (token) => digest(String(token).trim().toUpperCase()).toString('hex');
const fail = (res, status, code, message) => res.status(status).json({ status: -1, code, message });

/** 收信地址和收信密钥都配好才开放；否则页面不显示入口 */
const verifyAddress = () => (process.env.SCHOOL_MAIL_SECRET ? String(process.env.MAIL_VERIFY_ADDRESS || '').trim() : '');

const newToken = () => `DORM-${Array.from({ length: 8 }, () => TOKEN_ALPHABET[randomInt(TOKEN_ALPHABET.length)]).join('')}`;

const wrap = (handler) => async (req, res) => {
  try {
    await handler(req, res);
  } catch (error) {
    console.error('邮箱发信验证错误:', error);
    res.status(500).json({ status: -1, message: '服务器错误，请稍后重试' });
  }
};

/** 读出并检查 email + scene；不合法时已经回了响应，返回 null */
function readTarget(req, res) {
  const email = campusEmail(req.body?.email);
  const scene = req.body?.scene;
  if (!email.endsWith(CAMPUS_EMAIL_SUFFIX) || email === CAMPUS_EMAIL_SUFFIX) {
    fail(res, 400, 'EMAIL_DOMAIN', '邮箱必须是 @xmu.edu.my 格式');
    return null;
  }
  if (!SCENES.has(scene)) {
    fail(res, 400, 'SCENE', '验证用途不正确');
    return null;
  }
  return { email, scene };
}

function createMailVerifyRouter() {
  const router = express.Router();

  router.get('/', (req, res) => res.json({ status: 0, data: { enabled: Boolean(verifyAddress()) } }));

  router.post('/start', wrap(async (req, res) => {
    const address = verifyAddress();
    if (!address) return fail(res, 503, 'MAIL_VERIFY_OFF', '发信验证暂未开放');
    const target = readTarget(req, res);
    if (!target) return undefined;
    const { email, scene } = target;

    const registered = (await query('SELECT id FROM users WHERE email = ?', [email])).length > 0;
    if (scene === 'register' && registered) return fail(res, 400, 'EMAIL_TAKEN', '该邮箱已注册，请直接登录');
    if (scene === 'reset_password' && !registered) return fail(res, 400, 'EMAIL_UNKNOWN', '该邮箱未注册');

    const [{ cnt }] = await query(
      'SELECT COUNT(*) AS cnt FROM email_verification_codes WHERE email = ? AND scene = ? AND DATE(created_at) = CURDATE()',
      [email, `mail_${scene}`]
    );
    if (Number(cnt) >= DAILY_LIMIT) return fail(res, 429, 'SEND_LIMIT', '今天的次数用完了，请明天再试');

    const token = newToken();
    await query(
      'INSERT INTO email_verification_codes (email, scene, code_hash, expires_at) VALUES (?, ?, ?, DATE_ADD(NOW(), INTERVAL ? MINUTE))',
      [email, `mail_${scene}`, tokenHash(token), VALID_MINUTES]
    );
    return res.json({ status: 0, data: { address, token, email, minutes: VALID_MINUTES } });
  }));

  // 页面每几秒查一次。收到后返回一个新的普通验证码，页面自动填好
  router.post('/status', wrap(async (req, res) => {
    const target = readTarget(req, res);
    if (!target) return undefined;
    const { email, scene } = target;
    const [row] = await query(
      `SELECT used_at, expires_at <= NOW() AS expired FROM email_verification_codes
       WHERE email = ? AND scene = ? AND code_hash = ? ORDER BY id DESC LIMIT 1`,
      [email, `mail_${scene}`, tokenHash(req.body?.token || '')]
    );
    if (!row || Number(row.expired)) return fail(res, 400, 'CODE_EXPIRED', '代码已过期，请重新获取');
    if (!row.used_at) return res.json({ status: 0, data: { verified: false } });

    const code = String(randomInt(100000, 1000000));
    await query(
      'INSERT INTO email_verification_codes (email, scene, code_hash, expires_at) VALUES (?, ?, ?, DATE_ADD(NOW(), INTERVAL 10 MINUTE))',
      [email, scene, await bcrypt.hash(code, 10)]
    );
    return res.json({ status: 0, data: { verified: true, verification_code: code } });
  }));

  return router;
}

/** Cloudflare 收信 Worker 把原始邮件 POST 到这里，和学校通知邮件共用密钥 */
function createMailVerifyInbound({ resolver } = {}) {
  const router = express.Router();
  router.post('/', (req, res, next) => {
    const secret = process.env.SCHOOL_MAIL_SECRET || '';
    if (!secret) return fail(res, 503, 'MAIL_VERIFY_OFF', '收信未配置');
    if (!timingSafeEqual(digest(req.get('x-mail-secret') || ''), digest(secret))) return fail(res, 401, 'SECRET', '密钥不正确');
    return next();
  }, express.raw({ type: 'message/rfc822', limit: '10mb' }), wrap(async (req, res) => {
    if (!Buffer.isBuffer(req.body) || !req.body.length) return fail(res, 400, 'EMPTY', '缺少邮件内容');
    const mail = await readVerificationMail(req.body, { resolver });
    let outcome = mail.reason;
    if (!outcome) {
      const done = await query(
        `UPDATE email_verification_codes SET used_at = NOW()
         WHERE email = ? AND code_hash = ? AND scene IN ('mail_register', 'mail_reset_password') AND used_at IS NULL AND expires_at > NOW()`,
        [mail.email, tokenHash(mail.token)]
      );
      outcome = done.affectedRows ? 'verified' : 'no_match';
    }
    // 不通过也回 200：回错误会让 Worker 给发件人退信。日志不写邮箱。
    console.log('[mail-verify]', outcome);
    return res.json({ status: 0, data: { result: outcome } });
  }));
  return router;
}

module.exports = { createMailVerifyRouter, createMailVerifyInbound };
