const path = require('path');
const sharp = require('sharp');

const MAX_WIDTH = 2048;
const WEBP_QUALITY = 82;

/**
 * Normalize a newly uploaded raster image before persistence.
 * Existing objects are intentionally untouched; callers must use the returned key.
 */
async function prepareImageUpload({ key, body, mimetype }) {
  if (!body || !Buffer.isBuffer(body)) throw new Error('Invalid image body');
  const inputType = String(mimetype || '').toLowerCase();
  const output = await sharp(body, {
    failOn: 'none',
    animated: inputType === 'image/gif',
    // 防解压炸弹：默认上限约 2.68 亿像素，收紧到 1 亿（覆盖手机 5000 万像素直出）
    limitInputPixels: 100000000,
  })
    .rotate()
    .resize({ width: MAX_WIDTH, withoutEnlargement: true })
    .webp({ quality: WEBP_QUALITY })
    .toBuffer();

  const normalizedKey = String(key || '').replace(/\.[^.\/]+$/, '.webp');
  return { key: normalizedKey || `${path.basename(String(key || 'image'))}.webp`, body: output, contentType: 'image/webp' };
}

module.exports = { prepareImageUpload, MAX_WIDTH, WEBP_QUALITY };
