'use strict';
/**
 * 被攻击时发邮件给管理员。ALERT_EMAIL 没配就不启用。
 * 计数在内存里，重启清零。发信和验证码共用 Resend 每天 100 封的额度，所以限制每天总数。
 */
const WINDOW_MS = 60 * 1000;
const COOLDOWN_MS = 30 * 60 * 1000;
const RETRY_MS = 5 * 60 * 1000; // 没发出去时，过一会儿再试
const DAY_MS = 24 * 60 * 60 * 1000;
const DAILY_MAX = 10;
const MAX_IPS = 1000;

// limit：windowMs 内到这个次数就通知
const KINDS = {
  login: {
    limit: 30,
    windowMs: WINDOW_MS,
    title: '有人在猜密码',
    advice: '后端已自动要求所有人登录前先过人机验证，网站可以照常用。持续几小时不停，再去 Cloudflare 查看来源。',
  },
  code: {
    limit: 20,
    windowMs: 10 * WINDOW_MS,
    title: '有人在刷验证码',
    advice: '统计的都是被拒的请求，没有给他们发码。同学反映收不到验证码时，让他点「收不到验证码？」。',
  },
  flood: {
    limit: 100,
    windowMs: WINDOW_MS,
    title: '有人在刷接口或图片',
    advice: '超出的请求已被限流。如果主要来自一两个 IP，去 Cloudflare 的 Security rules，加进 block-attackers 规则。',
  },
};

const cleanIp = (ip) => String(ip || '').replace(/^::ffff:/, '').replace(/[^0-9a-f:.]/gi, '').slice(0, 45) || '未知';

function createAttackAlert({
  now = Date.now,
  to = () => String(process.env.ALERT_EMAIL || '').trim(),
  send = (...args) => require('./email').sendMail(...args),
} = {}) {
  const states = new Map();
  let sentAt = [];

  function compose(kind, state) {
    const { title, advice } = KINDS[kind];
    const time = (t) => new Date(t).toLocaleString('zh-CN', { timeZone: 'Asia/Kuala_Lumpur', hour12: false });
    const top = [...state.ips].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([ip, n]) => `${ip}（${n} 次）`);
    const lines = [
      title,
      `时间：${time(state.since)} 到 ${time(now())}（马来西亚时间）`,
      `次数：${state.total}，来自 ${state.ips.size}${state.ips.size >= MAX_IPS ? ' 个以上' : ' 个'} IP`,
      `主要 IP：${top.join('、')}`,
      `怎么办：${advice}`,
      '同一种攻击 30 分钟内只发一封。',
    ];
    return { subject: `【厦马小筑告警】${title}`, text: lines.join('\n'), html: lines.map((line) => `<p>${line}</p>`).join('') };
  }

  /** 记一次可疑请求，不等发信，也不会抛错 */
  return function record(kind, ip) {
    const address = to();
    if (!address) return;
    const { limit, windowMs } = KINDS[kind];
    const t = now();
    let state = states.get(kind);
    if (!state) states.set(kind, state = { window: 0, windowEnd: 0, nextAt: 0, total: 0, since: t, ips: new Map() });
    if (t >= state.windowEnd) {
      state.window = 0;
      state.windowEnd = t + windowMs;
      // 冷却期内的次数留给下一封；平时零星的失败不累计
      if (t >= state.nextAt) Object.assign(state, { total: 0, since: t, ips: new Map() });
    }
    state.window += 1;
    state.total += 1;
    const from = cleanIp(ip);
    if (state.ips.has(from) || state.ips.size < MAX_IPS) state.ips.set(from, (state.ips.get(from) || 0) + 1);
    if (state.window < limit || t < state.nextAt) return;

    sentAt = sentAt.filter((at) => t - at < DAY_MS);
    if (sentAt.length >= DAILY_MAX) return;
    const mail = compose(kind, state);
    sentAt.push(t);
    Object.assign(state, { nextAt: t + COOLDOWN_MS, total: 0, since: t, ips: new Map() });
    console.warn(`[attack-alert] ${mail.subject}`);
    Promise.resolve()
      .then(() => send(address, mail.subject, mail.html, mail.text))
      .catch((error) => {
        state.nextAt = t + RETRY_MS;
        console.error('[attack-alert] 告警邮件没发出去:', error.message);
      });
  };
}

const record = createAttackAlert();

/** 统计被限流的请求；放在所有限流之前 */
const createFloodWatch = (note = record) => (req, res, next) => {
  res.on('finish', () => { if (res.statusCode === 429) note('flood', req.ip); });
  next();
};

module.exports = { KINDS, COOLDOWN_MS, RETRY_MS, DAILY_MAX, createAttackAlert, createFloodWatch, record };
