/**
 * 上传内容的文件头校验。
 *
 * multer 的 fileFilter 只能看到客户端自报的 MIME 与扩展名；这里在文件读进内存后
 * 看真实的文件头，非 jpg/png/webp/gif 直接 400，不让它走到解码与建库记录那一步。
 */
function detectImageType(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) return null;
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'jpeg';
  if (buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  const head = buffer.toString('latin1', 0, 12);
  if (head.startsWith('GIF87a') || head.startsWith('GIF89a')) return 'gif';
  if (head.startsWith('RIFF') && head.slice(8, 12) === 'WEBP') return 'webp';
  return null;
}

/** 包住一个 multer 中间件：解析完后逐个校验文件头 */
function withImageSignatureCheck(multerMiddleware) {
  return (req, res, next) => {
    multerMiddleware(req, res, (err) => {
      if (err) return next(err);
      const list = Array.isArray(req.files) ? req.files : Object.values(req.files || {}).flat();
      const files = [req.file, ...list].filter(Boolean);
      if (files.some((file) => !detectImageType(file.buffer))) {
        const error = new Error('文件内容不是有效的图片（仅支持 jpg / png / webp / gif）');
        error.status = 400;
        return next(error);
      }
      return next();
    });
  };
}

module.exports = { detectImageType, withImageSignatureCheck };
