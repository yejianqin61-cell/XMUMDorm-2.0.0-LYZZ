'use strict';
const { createHash } = require('node:crypto');
const { simpleParser } = require('mailparser');

/**
 * 学校通知邮件 → 校园快讯草稿（issue 232）。
 * 只生成草稿，发布仍由管理员在网页后台审核；不保存原始邮件。
 */
const MAX_TITLE = 200;
const MAX_CONTENT = 50000;

function senderAllowed(address, domains) {
  const host = String(address || '').toLowerCase().split('@')[1] || '';
  return domains.some(domain => host === domain || host.endsWith(`.${domain}`));
}

const cleanTitle = subject => String(subject || '').replace(/^(\s*(fw|fwd|转发)\s*[:：])+/i, '').trim().slice(0, MAX_TITLE);

/** 去掉学校邮件自带的免责声明和多余空行。 */
const cleanBody = text => String(text || '')
  .replace(/\r\n/g, '\n')
  .replace(/^\s*DISCLAIMER\s*:[\s\S]*$/m, '')
  .replace(/\n{3,}/g, '\n\n')
  .trim()
  .slice(0, MAX_CONTENT);

function createIngest({ news, classify, findAdminId, parse = simpleParser, domains = ['xmu.edu.my'] }) {
  return async function ingest(raw) {
    const mail = await parse(raw);
    if (!senderAllowed(mail.from?.value?.[0]?.address, domains)) return { status: 'skipped', reason: 'sender' };

    const subject = cleanTitle(mail.subject);
    const content = cleanBody(mail.text) || subject;
    if (!content) return { status: 'skipped', reason: 'empty' };

    const actor = await findAdminId();
    if (!actor) throw new Error('No active admin to own school mail drafts');
    const key = `mail:${createHash('sha256').update(mail.messageId || `${subject}\n${content}`).digest('hex')}`;
    const existing = await news.findByRequestKey(actor, key);
    if (existing) return { status: 'duplicate', postId: String(existing) };

    const guess = await classify({ subject, content });
    const post = await news.createDraft(actor, {
      title: subject || content.slice(0, 40),
      content,
      category: guess.category,
      audience: { scope: 'all', collegeIds: [] },
      imageAssetIds: [],
    }, key);
    return { status: 'draft', postId: post.id };
  };
}

module.exports = { createIngest, senderAllowed, cleanTitle, cleanBody };
