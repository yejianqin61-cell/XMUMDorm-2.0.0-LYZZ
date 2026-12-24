const { assetUrl } = require('./assets');

/** 有缩略图的两类图片：帖子与二手。其他返回 null。缩略图可能不存在（老图），客户端要回退原图 */
function thumbKeyFor(key) {
  const match = /^(posts|marketplace)\/(?!thumbs\/)(?:items\/)?([^/]+)\.[^./]+$/.exec(String(key || '').replace(/^\/+/, ''));
  return match ? `${match[1]}/thumbs/${match[2]}.webp` : null;
}

const thumbUrl = (key) => {
  const thumbKey = thumbKeyFor(key);
  return thumbKey ? assetUrl(thumbKey) : null;
};

module.exports = { thumbKeyFor, thumbUrl };
