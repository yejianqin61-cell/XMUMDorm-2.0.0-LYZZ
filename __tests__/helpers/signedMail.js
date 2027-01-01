/** 造带真实 DKIM 签名的邮件；公钥经 `resolver` 提供，不查外网。 */
const { generateKeyPairSync } = require('node:crypto');
const { dkimSign } = require('mailauth/lib/dkim/sign');

const makeKey = () => {
  const pair = generateKeyPairSync('rsa', { modulusLength: 2048 });
  return {
    privateKey: pair.privateKey.export({ type: 'pkcs8', format: 'pem' }),
    record: `v=DKIM1; k=rsa; p=${pair.publicKey.export({ type: 'spki', format: 'der' }).toString('base64')}`,
  };
};
const school = makeKey();
const attacker = makeKey();

const resolver = async (name) => {
  if (['selector1._domainkey.xmu.edu.my', 'selector1._domainkey.xmueducn.onmicrosoft.com'].includes(name)) return [[school.record]];
  if (name === 'selector1._domainkey.evil.com') return [[attacker.record]];
  throw Object.assign(new Error('not found'), { code: 'ENOTFOUND' });
};

async function signedMail({
  from = 'Student <CST2509054@xmu.edu.my>', subject, body = '', domain = 'xmu.edu.my', key = school,
  headers = ['From', 'Date', 'Subject', 'Message-ID'], maxBodyLength,
}) {
  const raw = [`From: ${from}`, 'To: verify@example.com', `Subject: ${subject}`, `Date: ${new Date().toUTCString()}`, 'Message-ID: <1@outlook.com>', '', body, ''].join('\r\n');
  const signed = await dkimSign(raw, { headerList: headers, signatureData: [{ signingDomain: domain, selector: 'selector1', privateKey: key.privateKey, ...(maxBodyLength === undefined ? {} : { maxBodyLength }) }] });
  if (signed.errors.length) throw signed.errors[0].err;
  return signed.signatures + raw;
}

module.exports = { signedMail, resolver, attacker };
