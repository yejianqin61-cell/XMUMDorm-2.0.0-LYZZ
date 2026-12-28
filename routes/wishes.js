/**
 * 许愿池（所有者 2026-12-25）：反馈问题 / 提建议，文字必填、截图可选。
 * 提交后进管理员后台（routes/admin.js 的 /wishes），⛔ 不发站内通知。
 */
const express = require('express');
const rateLimit = require('express-rate-limit');
const authenticateToken = require('../middleware/auth');
const { query } = require('../database');
const { commentImagesUpload, saveWishImages } = require('../middleware/upload');

const router = express.Router();
const KINDS = ['bug', 'idea'];
const MAX_CONTENT = 2000;

const limit = rateLimit({
  windowMs: 10 * 60 * 1000, limit: 10, keyGenerator: (req) => String(req.user.id),
  standardHeaders: true, legacyHeaders: false,
  message: { status: -1, message: '提交太频繁，请稍后再试' },
});

router.post('/', authenticateToken, limit, (req, res, next) => {
  commentImagesUpload(req, res, (err) => (err
    ? res.status(400).json({ status: -1, message: '截图仅支持 jpg / png / webp，单张 8MB 以内，最多 3 张' })
    : next()));
}, async (req, res) => {
  const { kind, content, client } = req.body || {};
  const text = typeof content === 'string' ? content.trim() : '';
  if (!KINDS.includes(kind)) return res.status(400).json({ status: -1, message: '请选择反馈问题或提建议' });
  if (!text) return res.status(400).json({ status: -1, message: '内容不能为空' });
  if (text.length > MAX_CONTENT) return res.status(400).json({ status: -1, message: `内容最多 ${MAX_CONTENT} 字` });
  try {
    // 先存图再落库：图没存上就整条失败，用户可以重试，不会留下缺图的记录
    const images = await saveWishImages(req.files);
    const result = await query(
      'INSERT INTO wishes (user_id, kind, content, images, client) VALUES (?, ?, ?, ?, ?)',
      [req.user.id, kind, text, images.length ? JSON.stringify(images) : null,
        typeof client === 'string' && client.trim() ? client.trim().slice(0, 80) : null]
    );
    return res.status(201).json({ status: 0, data: { id: result.insertId } });
  } catch (error) {
    if (error?.code === 'ER_NO_SUCH_TABLE') {
      return res.status(503).json({ status: -1, message: '许愿池还没开放，请稍后再试' });
    }
    console.error('[wishes]', error?.code || error?.message);
    return res.status(500).json({ status: -1, message: '提交失败，请稍后再试' });
  }
});

module.exports = router;
