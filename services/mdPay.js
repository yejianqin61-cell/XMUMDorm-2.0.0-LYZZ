/**
 * ============================================
 * md-pay 模块业务层（MelayuDuolingo 支付 / 权益）
 * ============================================
 *
 * 协议对齐 melayu-duolingo 仓库的 docs/PAYMENT.md：
 *   - 权益签名 sig = HMAC-SHA256(plan|scope|expiresAt|cid) 的小写 hex；
 *   - 权益档位 plan：none / single / monthly / semester / annual / lifetime / trial；
 *   - scope：single 档位是**逗号分隔的句子 id 列表**，其余是 '*'；
 *   - 兑换码格式 MEL-(ONCE|MON|SEM|YEAR|LIFE)-XXXX-XXXX-XXXX；
 *   - 码支付签名：参数名升序拼接（去掉 sign / sign_type / 空值）+ 商户密钥 → MD5 小写。
 *
 * 安全底线（照抄参考实现）：
 *   - 前端传回来的 plan / expiresAt / scope **一律不可信**；
 *     后端只认自己存储里的权益，自己重算签名再比对；
 *   - 带错签名 → 直接判定未解锁，**不回落**免费额度；
 *   - 免费额度（同 cid 同句只免费一次）记在服务端。
 */

const crypto = require('crypto');
const http = require('http');
const https = require('https');

/** 各档位：价格（MYR）与权益时长（天）。与 PAYMENT.md 的价格表一致。 */
const PLANS = Object.freeze({
  single: { plan: 'single', price: 2.9, grantDays: 0 },
  monthly: { plan: 'monthly', price: 19.9, grantDays: 30 },
  semester: { plan: 'semester', price: 39.9, grantDays: 180 },
  annual: { plan: 'annual', price: 69.9, grantDays: 365 },
  lifetime: { plan: 'lifetime', price: 169, grantDays: 0 },
});

/** 档位强弱排序（用于「不降级」判断）。 */
const PLAN_RANK = Object.freeze({ none: 0, single: 0, trial: 0, monthly: 1, semester: 2, annual: 3, lifetime: 4 });

/** 兑换码格式：MEL-(ONCE|MON|SEM|YEAR|LIFE)-XXXX-XXXX-XXXX。 */
const CODE_RE = /^MEL-(ONCE|MON|SEM|YEAR|LIFE)-[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/;

/** 兑换码里的档位缩写 → 权益档位。 */
const CODE_PLAN = Object.freeze({
  ONCE: 'single',
  MON: 'monthly',
  SEM: 'semester',
  YEAR: 'annual',
  LIFE: 'lifetime',
});

/**
 * 解析兑换码记录的档位。
 * 库里存的是码里的缩写（ONCE / MON / SEM / YEAR / LIFE），
 * 兼容直接写权益档位名（single / monthly …）。
 */
function resolveCodePlan(value) {
  const key = String(value || '').trim().toUpperCase();
  if (CODE_PLAN[key]) return CODE_PLAN[key];
  const lower = key.toLowerCase();
  if (PLANS[lower]) return lower;
  return null;
}

/** 试用天数（PAYMENT.md §2.12：7 天全站试用）。 */
const TRIAL_DAYS = 7;

/** 免费评语窗口：首次评分后 10 分钟内允许再取一次评语。 */
const FREE_FEEDBACK_WINDOW = 10 * 60 * 1000;

/** cid 必须是 64 位十六进制（与参考实现一致）。 */
const CID_RE = /^[0-9a-f]{64}$/;

/**
 * 默认上游：MelayuDuolingo 已上线的 Apps Script 后端（协议与本模块一致）。
 *
 * 【为什么默认是代理模式】
 *   本地模式需要 LICENSE_SECRET / CODEPAY_* / PUBLIC_BASE_URL / AZURE_* 一堆环境变量，
 *   而这些变量只有仓库维护者能在部署平台配置 —— 于是「合并即可用」变成「等维护者配置」，
 *   站点这边的付费功能就被卡在别人身上。
 *   代理模式把这个依赖彻底去掉：合并即用，**不需要维护者配任何变量**，
 *   而且权益只有一份（在上游的存储里），站点在两个后端之间切换也不会把已购权益弄丢。
 *   需要自己持有数据时，把 MD_PAY_MODE 设成 local 走本地实现即可。
 */
const DEFAULT_UPSTREAM_URL = 'https://script.google.com/macros/s/AKfycbxwLQ5xEnFszUSuXwfhRARi0wEQw8-dAApqSM8mUktEaf9z4fUmX7JKiPc96eBK89WsLw/exec';

/**
 * 读取模块配置（**每次请求现读**，模块加载时不碰环境变量）。
 * @param {object} env
 */
function readConfig(env = process.env) {
  const str = (v) => String(v === undefined || v === null ? '' : v).trim();
  const tail = Number.parseInt(str(env.CODEPAY_AMOUNT_TAIL), 10);
  const mode = (str(env.MD_PAY_MODE) || 'proxy').toLowerCase();
  return {
    // 运行模式：proxy（默认，转发到上游，零配置）/ local（本地实现）/ off（整体关闭）。
    mode: ['proxy', 'local', 'off'].includes(mode) ? mode : 'proxy',
    upstreamUrl: str(env.MD_PAY_UPSTREAM) || DEFAULT_UPSTREAM_URL,
    licenseSecret: str(env.LICENSE_SECRET),
    codepayPid: str(env.CODEPAY_PID),
    codepayKey: str(env.CODEPAY_KEY),
    codepayGateway: str(env.CODEPAY_GATEWAY).replace(/\/+$/, ''),
    codepayType: str(env.CODEPAY_TYPE) || 'wxpay',
    codepayAmountTail: Number.isFinite(tail) ? Math.max(0, Math.min(99, tail)) : 0,
    azureKey: str(env.AZURE_KEY),
    azureEndpoint: str(env.AZURE_ENDPOINT).replace(/\/+$/, ''),
    azureRegion: str(env.AZURE_REGION),
    publicBaseUrl: str(env.PUBLIC_BASE_URL).replace(/\/+$/, ''),
  };
}

/**
 * 模块总开关：LICENSE_SECRET 必须配置且 ≥32 位，否则整体禁用。
 * 缺配置时所有端点返回 payment_not_configured，绝不影响本仓库其它功能。
 * （代理模式不走这里：它不需要 LICENSE_SECRET。）
 */
function isConfigured(cfg) {
  return !!(cfg && cfg.licenseSecret && cfg.licenseSecret.length >= 32);
}

/** 是否代理模式（默认）。 */
function isProxyMode(cfg) {
  return !!cfg && cfg.mode === 'proxy';
}

/** 是否被整体关闭。 */
function isOffMode(cfg) {
  return !!cfg && cfg.mode === 'off';
}

/** 码支付通道是否配齐。 */
function isCodepayReady(cfg) {
  return !!(cfg.codepayPid && cfg.codepayKey && cfg.codepayGateway);
}

/** 定长安全比较，避免签名被逐字节试探。 */
function safeEqual(a, b) {
  const ba = Buffer.from(String(a || ''), 'utf8');
  const bb = Buffer.from(String(b || ''), 'utf8');
  if (ba.length !== bb.length) return false;
  return crypto.timingSafeEqual(ba, bb);
}

/** 权益签名：HMAC-SHA256(plan|scope|expiresAt|cid) 的小写 hex。 */
function signPayload(secret, plan, scope, expiresAt, cid) {
  const payload = `${plan}|${scope}|${expiresAt}|${cid}`;
  return crypto.createHmac('sha256', String(secret)).update(payload, 'utf8').digest('hex');
}

/** cid 合法性。 */
function isValidCid(value) {
  return CID_RE.test(String(value || '').trim().toLowerCase());
}

/** 取某个 cid 的权益记录（没有就是 null）。 */
function getEntitlementRow(row) {
  if (!row || typeof row !== 'object') return null;
  return row;
}

/**
 * 权益快照（对外字段名与 PAYMENT.md 一致）。
 * 没有权益时返回 plan:'none'（**不是 404**）。
 */
function entitlementView(cfg, row, cid) {
  const ent = getEntitlementRow(row);
  if (!ent || !ent.plan || ent.plan === 'none') {
    return { plan: 'none', scope: '*', expiresAt: 0, sig: '', code: '', source: '' };
  }
  const scope = ent.scope || '*';
  const expiresAt = Number(ent.expires_at !== undefined ? ent.expires_at : ent.expiresAt) || 0;
  return {
    plan: ent.plan,
    scope,
    expiresAt,
    sig: signPayload(cfg.licenseSecret, ent.plan, scope, expiresAt, cid),
    code: ent.code || '',
    source: ent.source || '',
  };
}

/** 某句 sid 是否在权益范围内（后端自己算，前端改了也没用）。 */
function isEntitled(row, sid, now) {
  const ent = getEntitlementRow(row);
  if (!ent || !ent.plan || ent.plan === 'none') return false;
  const expiresAt = Number(ent.expires_at !== undefined ? ent.expires_at : ent.expiresAt) || 0;
  if (expiresAt && now >= expiresAt) return false;
  if (ent.plan === 'lifetime' || ent.plan === 'monthly' || ent.plan === 'semester'
    || ent.plan === 'annual' || ent.plan === 'trial') return true;
  if (ent.plan === 'single') {
    // scope 是逗号分隔的句子 id 列表（买过单次解锁的句子都在里面）。
    if (!sid) return false;
    return String(ent.scope || '').split(',').map((s) => s.trim()).includes(String(sid));
  }
  return false;
}

/**
 * 写权益时「不降级」：已有的终身 / 更高级订阅权益不被更弱的码覆盖。
 * @returns {boolean} true = 确实写了
 */
function shouldOverwrite(oldRow, next) {
  const old = getEntitlementRow(oldRow);
  if (!old || !old.plan || old.plan === 'none') return true;
  const oldRank = PLAN_RANK[old.plan] === undefined ? 0 : PLAN_RANK[old.plan];
  const newRank = PLAN_RANK[next.plan] === undefined ? 0 : PLAN_RANK[next.plan];
  const oldExp = Number(old.expires_at !== undefined ? old.expires_at : old.expiresAt) || 0;
  const newExp = Number(next.expiresAt) || 0;
  if (oldRank > newRank) return false;
  if (oldRank === newRank && old.plan !== 'single' && oldExp && newExp && oldExp >= newExp) return false;
  return true;
}

/** single 档位的 scope 是句子 id 列表：买第二次不会作废第一次。 */
function appendScope(oldRow, sid) {
  const list = [];
  const old = getEntitlementRow(oldRow);
  if (old && old.plan === 'single' && old.scope) {
    for (const item of String(old.scope).split(',')) {
      const s = item.trim();
      if (s && !list.includes(s)) list.push(s);
    }
  }
  const target = String(sid || '').trim();
  if (target && !list.includes(target)) list.push(target);
  return list.join(',') || '*';
}

/** 码支付签名：参数按 key 升序拼接 + 商户密钥，MD5 小写。 */
function signCodepay(params, key) {
  const keys = Object.keys(params)
    .filter((k) => k !== 'sign' && k !== 'sign_type' && params[k] !== '' && params[k] !== null && params[k] !== undefined)
    .sort();
  const parts = keys.map((k) => `${k}=${params[k]}`);
  return crypto.createHash('md5').update(parts.join('&') + key, 'utf8').digest('hex').toLowerCase();
}

/** 校验码支付回调签名（常数时间比较）。 */
function verifyCodepaySignature(params, key) {
  const given = String((params && params.sign) || '').toLowerCase();
  if (!given || !key) return false;
  return safeEqual(given, signCodepay(params, key));
}

/** 生成订单号：MD + 时间戳 + 随机 hex（大写，避开易混字符的麻烦不大，平台不挑）。 */
function newOrderId() {
  return 'MD' + Date.now().toString(36).toUpperCase() + crypto.randomBytes(4).toString('hex').toUpperCase();
}

/**
 * 默认 HTTP 请求器（只用 Node 内置模块，不引新依赖）。
 *
 * 【重定向】会跟随 3xx，最多 maxRedirects 跳，语义与浏览器 fetch 一致：
 *   - 301 / 302 / 303：按浏览器行为改成 GET 并丢掉请求体；
 *   - 307 / 308：保留方法和请求体。
 * 这一条对上游后端是必需的：Apps Script 的 exec 地址收到 POST 后会 302 到
 * script.googleusercontent.com/macros/echo?…，浏览器（和 fetch）会把这个 302
 * 当成 GET 再请求一次才拿到真正的 JSON；不跟重定向就只能拿到一个空响应。
 *
 * @returns {Promise<{ status:number, text:string, headers?:object, error?:string }>}
 */
function defaultHttpRequest({ url, method = 'GET', headers = {}, body = null, maxRedirects = 5 }) {
  return new Promise((resolve) => {
    const send = (currentUrl, currentMethod, currentBody, redirectsLeft) => {
      let target;
      try {
        target = new URL(currentUrl);
      } catch (err) {
        return resolve({ status: 0, text: '', error: 'bad_url' });
      }
      const lib = target.protocol === 'http:' ? http : https;
      const payload = currentBody === null || currentBody === undefined
        ? null
        : (Buffer.isBuffer(currentBody) ? currentBody : Buffer.from(String(currentBody), 'utf8'));
      const req = lib.request(
        {
          protocol: target.protocol,
          hostname: target.hostname,
          port: target.port || (target.protocol === 'http:' ? 80 : 443),
          path: `${target.pathname}${target.search}`,
          method: currentMethod,
          headers: {
            ...headers,
            ...(payload ? { 'Content-Length': payload.length } : {}),
          },
        },
        (res) => {
          const chunks = [];
          res.on('data', (c) => chunks.push(c));
          res.on('end', () => {
            const status = res.statusCode || 0;
            const text = Buffer.concat(chunks).toString('utf8');
            const location = res.headers && res.headers.location;
            if (location && status >= 300 && status < 400 && redirectsLeft > 0) {
              let nextUrl = location;
              try { nextUrl = new URL(location, currentUrl).toString(); } catch (e) { /* 用原值 */ }
              /* 301/302/303 改成 GET（浏览器语义）；307/308 保留方法与请求体。 */
              const keepBody = status === 307 || status === 308;
              return send(nextUrl, keepBody ? currentMethod : 'GET', keepBody ? currentBody : null, redirectsLeft - 1);
            }
            resolve({ status, text, headers: res.headers || {} });
          });
        }
      );
      req.on('error', (err) => resolve({ status: 0, text: '', error: err.message || 'request_failed' }));
      if (payload) req.write(payload);
      req.end();
    };
    send(url, String(method).toUpperCase(), body, maxRedirects);
  });
}

/**
 * 码支付建单：POST {gateway}/submit.php（表单编码）。
 * 返回 { payUrl } 或 { error, detail }。
 */
async function createCodepayOrder(cfg, httpRequest, params) {
  const body = {};
  for (const key of Object.keys(params)) body[key] = String(params[key]);
  body.sign_type = 'MD5';
  body.sign = signCodepay(body, cfg.codepayKey);

  const payload = Object.keys(body)
    .map((k) => `${encodeURIComponent(k)}=${encodeURIComponent(body[k])}`)
    .join('&');

  const res = await httpRequest({
    url: `${cfg.codepayGateway}/submit.php`,
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: payload,
  });
  if (!res || res.error || !res.status || res.status < 200 || res.status >= 300) {
    return { error: 'codepay_error', detail: (res && (res.error || String(res.status))) || 'no_response' };
  }

  // 码支付的 submit.php 一般返回一段自动跳转的 HTML，从里面抽出收银台地址。
  const text = String(res.text || '');
  let payUrl = '';
  const script = text.match(/<script[^>]*>([\s\S]*?)<\/script>/i);
  if (script) {
    const m = script[1].match(/['"](https?:\/\/[^'"]+)['"]/);
    if (m) payUrl = m[1];
  }
  if (!payUrl) {
    const m2 = text.match(/action=['"](https?:\/\/[^'"]+)['"]/i);
    if (m2) payUrl = m2[1];
  }
  if (!payUrl) payUrl = `${cfg.codepayGateway}/submit.php?orderid=${encodeURIComponent(params.out_trade_no)}`;
  return { payUrl };
}

/**
 * 发音转写代理：调用 Azure 语音服务，返回逐词置信度。
 * @returns {Promise<{ ok:true, text, confidence, words } | { error, status? }>}
 */
async function azurePronounce(cfg, httpRequest, { audioBase64, lang }) {
  if (!cfg.azureKey || (!cfg.azureEndpoint && !cfg.azureRegion)) {
    return { error: 'no_cloud_key' };
  }
  const bytes = Buffer.from(String(audioBase64 || ''), 'base64');
  const language = lang || 'ms-MY';
  const sttPath = `/speech/recognition/conversation/cognitiveservices/v1?language=${encodeURIComponent(language)}&format=detailed`;
  const base = cfg.azureEndpoint || `https://${cfg.azureRegion}.stt.speech.microsoft.com`;
  const url = `${base}${sttPath}`;

  const res = await httpRequest({
    url,
    method: 'POST',
    headers: {
      'Ocp-Apim-Subscription-Key': cfg.azureKey,
      Accept: 'application/json',
      'Content-Type': 'audio/wav;codec=audio/pcm;samplerate=16000',
    },
    body: bytes,
  });
  if (!res || res.error) return { error: 'azure_error', detail: (res && res.error) || 'request_failed' };
  if (!res.status || res.status < 200 || res.status >= 300) return { error: 'azure_error', status: res.status };

  let json = null;
  try {
    json = JSON.parse(String(res.text || ''));
  } catch (err) {
    json = null;
  }
  if (!json) return { error: 'bad_azure_response' };

  let text = '';
  let confidence = 0;
  const words = [];
  try {
    if (json.NBest && json.NBest.length) {
      const alt = json.NBest[0];
      text = String(alt.Display || '');
      if (alt.Confidence !== undefined) confidence = Number(alt.Confidence) || 0;
      if (alt.Words && alt.Words.length) {
        for (const w of alt.Words) words.push({ w: String(w.Word || ''), c: Number(w.Confidence) || 0 });
      }
    } else if (json.Display) {
      text = String(json.Display);
    }
  } catch (err) {
    // 解析异常就返回能取到的部分
  }
  return { ok: true, text, confidence, words };
}

/**
 * 把 md-pay 的 HTTP 请求映射成上游协议（melayu-duolingo 的 op 请求）。
 *
 * 返回：
 *   { op, payload }  普通 op 请求
 *   { raw:true, body } 原样转发的请求（Dodo webhook：上游靠 type 字段识别）
 *   { error:'not_found' } 本模块不认识的路径
 */
function mapProxyRequest(req) {
  const method = String((req && req.method) || 'GET').toUpperCase();
  const body = (req && req.body && typeof req.body === 'object') ? req.body : {};
  const query = (req && req.query && typeof req.query === 'object') ? req.query : {};
  const path = String((req && (req.path || req.url)) || '').split('?')[0].replace(/\/+$/, '');
  const pick = (keys) => {
    const out = {};
    for (const key of keys) {
      if (body[key] !== undefined && body[key] !== null && body[key] !== '') out[key] = body[key];
    }
    return out;
  };

  switch (`${method} ${path}`) {
    case 'POST /checkout':
      return { op: 'checkout', payload: pick(['plan', 'cid', 'scope', 'channel']) };
    case 'POST /payment_status':
      return { op: 'payment_status', payload: pick(['cid', 'txId', 'channel']) };
    case 'POST /redeem':
      return { op: 'redeem', payload: pick(['code', 'cid', 'scope']) };
    case 'POST /trial':
      return { op: 'trial', payload: pick(['cid']) };
    case 'POST /pronounce':
      // 音频等字段原样透传（audio 是 base64 WAV，体积大，不要做无谓转换）。
      return { op: 'pronounce', payload: pick(['cid', 'sid', 'sig', 'lang', 'audio', 'syncKey']) };
    case 'POST /feedback':
      return { op: 'feedback', payload: pick(['cid', 'sid', 'sig', 'sentence', 'score', 'speed', 'rms', 'recognized', 'words', 'syncKey']) };
    case 'GET /entitlement':
      return { op: 'entitlement', payload: { cid: String(query.cid || body.cid || '').trim() } };
    /* ---- 圣诞月 Phase 2（跨用户排行榜 / 邀请裂变 / AI 报告次数额度） ----
       协议见 melayu-duolingo 仓库的 docs/XMAS-PHASE2.md。
       这些 op 的**状态只在上游存**（XmasProgress / XmasCredits / XmasReferrals / XmasRewards），
       所以代理模式只能转发，不能在本地实现 —— 否则会出现「两份数据」的问题。 */
    case 'POST /xmas/sync':
      return { op: 'xmas_sync', payload: pick(['cid', 'xp', 'gems', 'days', 'syncKey']) };
    case 'POST /xmas/leaderboard':
      return { op: 'xmas_leaderboard', payload: pick(['cid', 'syncKey']) };
    case 'POST /xmas/referral':
      return { op: 'xmas_referral', payload: pick(['cid', 'ref', 'syncKey']) };
    case 'POST /xmas/credit/use':
      return { op: 'xmas_credit_use', payload: pick(['cid', 'sid', 'syncKey']) };
    case 'POST /xmas/state':
      return { op: 'xmas_state', payload: pick(['cid', 'syncKey']) };
    case 'POST /dodo/webhook':
      // Dodo 的付款通知：整体转发，上游按 type 字段识别并自行复核。
      return { raw: true, body };
    case 'GET /codepay/notify':
    case 'POST /codepay/notify':
      // 代理模式下的上游不跑码支付（站内直付走 Dodo 收银台）。
      return { error: 'codepay_not_supported' };
    default:
      return { error: 'not_found' };
  }
}

/**
 * 代理模式：把请求转发给上游后端。
 * 上游用 text/plain 传 JSON（避免浏览器端 CORS 预检），返回平铺 JSON。
 * @returns {Promise<{ ok:true, status:number, json:object } | { error:string, detail?:string }>}
 */
async function proxyToUpstream(cfg, httpRequest, mapped) {
  const url = String((cfg && cfg.upstreamUrl) || '').trim();
  if (!url) return { error: 'upstream_not_configured' };
  const body = mapped && mapped.raw
    ? JSON.stringify(mapped.body || {})
    : JSON.stringify({ op: mapped.op, ...((mapped && mapped.payload) || {}) });
  const res = await httpRequest({
    url,
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body,
  });
  if (!res || res.error) {
    return { error: 'upstream_unreachable', detail: (res && res.error) || 'request_failed' };
  }
  let json = null;
  try { json = JSON.parse(String(res.text || '')); } catch (err) { json = null; }
  if (!json || typeof json !== 'object') {
    return { error: 'upstream_bad_response', detail: String((res && res.text) || '').slice(0, 200) };
  }
  return { ok: true, status: Number(res.status) || 0, json };
}

module.exports = {
  PLANS,
  PLAN_RANK,
  CODE_RE,
  CODE_PLAN,
  resolveCodePlan,
  TRIAL_DAYS,
  FREE_FEEDBACK_WINDOW,
  DEFAULT_UPSTREAM_URL,
  readConfig,
  isConfigured,
  isProxyMode,
  isOffMode,
  isCodepayReady,
  safeEqual,
  signPayload,
  isValidCid,
  entitlementView,
  isEntitled,
  shouldOverwrite,
  appendScope,
  signCodepay,
  verifyCodepaySignature,
  newOrderId,
  defaultHttpRequest,
  createCodepayOrder,
  azurePronounce,
  mapProxyRequest,
  proxyToUpstream,
};
