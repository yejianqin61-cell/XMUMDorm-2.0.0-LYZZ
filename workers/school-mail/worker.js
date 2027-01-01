/**
 * Cloudflare Email Worker：把发到 news@xmumdorm.com 的邮件交给后端（issue 232）。
 * 邮箱发信验证（verify@）也用这份代码，只是 INGEST_URL 不同，见 docs/ops/邮箱发信验证配置.md。
 * 可直接粘贴到 Cloudflare 控制台，无需打包。变量见 docs/ops/学校通知邮件配置.md。
 */
export default {
  async email(message, env) {
    const raw = await new Response(message.raw).arrayBuffer();
    // 先留一份副本（可选），后端出错时邮件也不会丢。
    if (env.COPY_TO) await message.forward(env.COPY_TO);
    const response = await fetch(env.INGEST_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'message/rfc822', 'X-Mail-Secret': env.SCHOOL_MAIL_SECRET },
      body: raw,
    });
    if (!response.ok) throw new Error(`ingest failed: ${response.status}`);
  },
};
