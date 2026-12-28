'use strict';
const express = require('express');
const { timingSafeEqual, createHash } = require('node:crypto');
const { query } = require('../database');
const { createIngest } = require('../services/schoolMail/ingest');
const { createClassifier } = require('../services/schoolMail/classify');

const digest = value => createHash('sha256').update(String(value)).digest();

async function defaultAdminId() {
  const configured = Number(process.env.SCHOOL_MAIL_ADMIN_ID);
  if (configured) return configured;
  const rows = await query("SELECT id FROM users WHERE role='admin' AND status='active' ORDER BY id LIMIT 1");
  return rows[0]?.id || null;
}

/** Cloudflare 收信 Worker 把原始邮件 POST 到这里；用共享密钥认证。 */
function createSchoolMailRouter({
  secret = process.env.SCHOOL_MAIL_SECRET || '',
  ingest,
  news,
} = {}) {
  const router = express.Router();
  const domains = (process.env.SCHOOL_MAIL_SENDER_DOMAINS || 'xmu.edu.my')
    .split(',').map(item => item.trim().toLowerCase()).filter(Boolean);
  const run = ingest || createIngest({ news, classify: createClassifier(), findAdminId: defaultAdminId, domains });

  router.post('/', (req, res, next) => {
    if (!secret) return res.status(503).json({ status: -1, message: '学校邮件接收未配置' });
    if (!timingSafeEqual(digest(req.get('x-mail-secret') || ''), digest(secret))) {
      return res.status(401).json({ status: -1, message: '密钥不正确' });
    }
    return next();
  }, express.raw({ type: 'message/rfc822', limit: '10mb' }), async (req, res) => {
    if (!Buffer.isBuffer(req.body) || !req.body.length) return res.status(400).json({ status: -1, message: '缺少邮件内容' });
    try {
      const result = await run(req.body);
      return res.json({ status: 0, data: result });
    } catch (error) {
      console.error('school mail ingest failed:', error.message);
      return res.status(500).json({ status: -1, message: '邮件处理失败' });
    }
  });
  return router;
}

module.exports = { createSchoolMailRouter };
