/**
 * 开发贡献榜（#233）：读 GitHub 仓库的提交数。只回 GitHub 用户名、头像、主页和次数，不碰邮箱。
 * 不计合并提交、机器人账号和 AI 协作账号。仓库公开，无需令牌；配了 GITHUB_TOKEN 只为提高限额。
 */
const DAY_MS = 24 * 60 * 60 * 1000;
const TTL_MS = 60 * 60 * 1000;
const PAGE_LIMIT = 30;
const EXCLUDED = new Set(['claude']);

const repository = () => process.env.CONTRIBUTE_GITHUB_REPO || 'yejianqin61-cell/XMUMDorm-2.0.0-LYZZ';
const counted = (account) => Boolean(account?.login) && account.type !== 'Bot' && !EXCLUDED.has(account.login.toLowerCase());
const person = (account, commits) => ({ login: account.login, avatar: account.avatar_url || null, url: account.html_url || null, commits });

async function pages(fetchImpl, path) {
  const headers = { Accept: 'application/vnd.github+json', 'User-Agent': 'xmum-dorm' };
  if (process.env.GITHUB_TOKEN) headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  const rows = [];
  for (let page = 1; page <= PAGE_LIMIT; page++) {
    const res = await fetchImpl(`https://api.github.com/repos/${repository()}/${path}${path.includes('?') ? '&' : '?'}per_page=100&page=${page}`, {
      headers,
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) throw new Error(`GitHub ${res.status}`);
    const batch = await res.json();
    rows.push(...batch);
    if (batch.length < 100) break;
  }
  return rows;
}

async function load(range, fetchImpl, now) {
  let people;
  if (range === 'all') {
    // /contributors 本身不计合并提交
    people = (await pages(fetchImpl, 'contributors')).filter(counted).map((row) => person(row, row.contributions));
  } else {
    const since = new Date(now - 30 * DAY_MS).toISOString();
    const byLogin = new Map();
    for (const commit of await pages(fetchImpl, `commits?since=${encodeURIComponent(since)}`)) {
      if ((commit.parents?.length || 0) > 1 || !counted(commit.author)) continue;
      const found = byLogin.get(commit.author.login) || person(commit.author, 0);
      found.commits += 1;
      byLogin.set(found.login, found);
    }
    people = [...byLogin.values()];
  }
  return people
    .sort((a, b) => b.commits - a.commits || a.login.localeCompare(b.login))
    .map((row, index) => ({ rank: index + 1, ...row }));
}

function createContributorService({ fetchImpl = (...args) => fetch(...args), clock = Date.now } = {}) {
  const cache = new Map();
  return async function leaderboard(range) {
    const hit = cache.get(range);
    if (hit && clock() - hit.at < TTL_MS) return hit.data;
    try {
      const data = { range, repo_url: `https://github.com/${repository()}`, list: await load(range, fetchImpl, clock()) };
      cache.set(range, { at: clock(), data });
      return data;
    } catch (error) {
      // GitHub 限流或超时时给上一次的结果
      if (hit) return hit.data;
      throw error;
    }
  };
}

module.exports = { createContributorService };
