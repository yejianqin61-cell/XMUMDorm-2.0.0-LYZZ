'use strict';
/**
 * 验证码发信的防刷（2027-01-01 被脚本用编造的邮箱刷了四千多次，当天发信额度耗光）。
 * 每个邮箱的次数限制挡不住「每次换一个新邮箱」，所以另外限格式、限 IP、限全站每小时总量。
 */
const { rateLimit } = require('express-rate-limit');
const { query } = require('../database');
const { verifyAddress } = require('./mailVerify');
const { checkCaptcha } = require('./captcha');
const { record } = require('./attackAlert');

// Resend 每天只有 100 封；真实高峰约每小时 30 封
const HOURLY_TOTAL = 40;
const DAILY_TOTAL = 85; // 留 15 封给攻击告警（见 attackAlert.js）；升级套餐后要调大
const PER_IP = 20;
const STUDENT_EMAIL = /^[a-z]{3}\d{7}@xmu\.edu\.my$/;

// 正常同学很少触发的结果，短时间很多次就是有人在刷
const SUSPICIOUS = new Set(['format', 'captcha', 'ip_limit', 'hourly_limit', 'daily_limit']);

const isStudentEmail = (email) => STUDENT_EMAIL.test(email);

/** 留下来源，方便查是谁在刷；不写完整邮箱。转发头可以伪造，只作线索 */
function logSend(req, result, email) {
  if (SUSPICIOUS.has(result)) record('code', req.ip);
  console.warn('[send-code]', JSON.stringify({
    result,
    email: `${String(email || '').slice(0, 3)}***`,
    ip: req.ip,
    forwarded: String(req.get('x-vercel-forwarded-for') || req.get('x-forwarded-for') || '').slice(0, 120),
    ua: String(req.get('user-agent') || '').slice(0, 160),
  }));
}

/** 有备用验证时指过去，没有就请稍后再试 */
const hint = () => (verifyAddress() ? '请点「收不到验证码？」，用学校邮箱发信验证' : '请稍后再试');

function rejectFormat(req, res, email) {
  logSend(req, 'format', email);
  return res.status(400).json({
    status: -1,
    code: 'EMAIL_FORMAT',
    message: verifyAddress() ? `请核对学号（3 个字母加 7 位数字）。不是学号邮箱的，${hint()}` : '请核对学号（3 个字母加 7 位数字）',
  });
}

function rejectBusy(req, res, email, result) {
  logSend(req, result, email);
  return res.status(503).json({ status: -1, code: 'SEND_BUSY', message: `验证码暂时发不出去，${hint()}` });
}

/** 人机验证没过时已经回了响应，返回 false */
async function passCaptcha(req, res, email) {
  const result = await checkCaptcha(req.body?.captcha_token);
  if (result === 'ok') return true;
  if (result === 'unavailable') {
    rejectBusy(req, res, email, 'captcha_unavailable');
    return false;
  }
  logSend(req, 'captcha', email);
  res.status(400).json({ status: -1, code: 'CAPTCHA', message: '请先完成人机验证，看不到就刷新页面' });
  return false;
}

/**
 * 全站发码到上限时返回原因，没到返回 null。
 * Resend 按 UTC 日期算额度（马来西亚早上 8 点恢复），超了也照样收下再标失败，所以要自己数。
 */
async function sendLimit() {
  const [row] = await query(
    `SELECT SUM(created_at > NOW() - INTERVAL 1 HOUR) AS hour_total,
            SUM(created_at >= NOW() - INTERVAL TIME_TO_SEC(UTC_TIME()) SECOND) AS day_total
     FROM email_verification_codes
     WHERE scene IN ('register', 'reset_password') AND created_at > NOW() - INTERVAL 25 HOUR`
  );
  if (Number(row?.day_total || 0) >= DAILY_TOTAL) return 'daily_limit';
  if (Number(row?.hour_total || 0) >= HOURLY_TOTAL) return 'hourly_limit';
  return null;
}

/**
 * 每个 IP 15 分钟最多成功发 20 次。失败的不算：网页请求经 Vercel 转发，IP 是多人共用的，
 * 不能让脚本的无效请求占掉同学的次数。
 */
const createSendLimiter = () => rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: PER_IP,
  standardHeaders: true,
  legacyHeaders: false,
  skipFailedRequests: true,
  handler: (req, res) => {
    logSend(req, 'ip_limit', req.body?.email);
    res.status(429).json({ status: -1, code: 'SEND_TOO_OFTEN', message: `发送太频繁，${hint()}` });
  },
});

module.exports = { HOURLY_TOTAL, DAILY_TOTAL, PER_IP, isStudentEmail, logSend, rejectFormat, rejectBusy, passCaptcha, sendLimit, createSendLimiter };
