const sanitize = require('sanitize-html');

const ENTITIES = { '&lt;': '<', '&gt;': '>', '&quot;': '"', '&amp;': '&' };

/**
 * 去掉 HTML 标签，留下纯文字。sanitize-html 会把 & 转成 &amp;，而网页和 App 都按纯文字显示，
 * 不还原的话店名「M&M」会显示成「M&amp;M」，带 & 的付款链接会打不开。
 * ⛔ 结果不能当 HTML 直接插进页面。
 */
module.exports = value => sanitize(value, { allowedTags: [], allowedAttributes: {} })
  .replace(/&(?:lt|gt|quot|amp);/g, entity => ENTITIES[entity]).trim();
