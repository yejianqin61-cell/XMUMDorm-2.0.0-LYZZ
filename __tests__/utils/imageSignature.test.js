/** 上传文件头校验（#265） */
const express = require('express');
const multer = require('multer');
const supertest = require('supertest');
const { detectImageType, withImageSignatureCheck } = require('../../utils/imageSignature');

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0]);
const GIF = Buffer.from('GIF89a000000', 'latin1');
const WEBP = Buffer.from('RIFF0000WEBP', 'latin1');
const SVG = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>');

describe('detectImageType', () => {
  it.each([['png', PNG], ['jpeg', JPEG], ['gif', GIF], ['webp', WEBP]])('识别 %s', (type, buf) => {
    expect(detectImageType(buf)).toBe(type);
  });

  it.each([['svg', SVG], ['文本', Buffer.from('hello world!!')], ['空', Buffer.alloc(0)], ['非 Buffer', 'x']])(
    '拒绝 %s',
    (_name, buf) => {
      expect(detectImageType(buf)).toBeNull();
    }
  );
});

describe('withImageSignatureCheck', () => {
  function app() {
    const a = express();
    const upload = withImageSignatureCheck(multer({ storage: multer.memoryStorage() }).array('images', 3));
    a.post('/u', upload, (req, res) => res.json({ n: (req.files || []).length }));
    a.use((err, _req, res, _next) => res.status(err.status || 500).json({ message: err.message }));
    return a;
  }

  it('真图片放行', async () => {
    const res = await supertest(app()).post('/u').attach('images', PNG, 'a.png');
    expect(res.status).toBe(200);
    expect(res.body.n).toBe(1);
  });

  it('改了扩展名和 MIME 的非图片 → 400（只要有一张不对就整批拒绝）', async () => {
    const res = await supertest(app())
      .post('/u')
      .attach('images', PNG, 'a.png')
      .attach('images', SVG, { filename: 'b.png', contentType: 'image/png' });
    expect(res.status).toBe(400);
    expect(res.body.message).toContain('有效的图片');
  });

  it('没有文件时照常放行', async () => {
    const res = await supertest(app()).post('/u').field('x', '1');
    expect(res.status).toBe(200);
  });
});
