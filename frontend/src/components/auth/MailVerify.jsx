import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { checkMailVerify, isMailVerifyEnabled, startMailVerify } from '@shared/api/auth';
import { getApiErrorMessage } from '@shared/utils/apiError';

/**
 * 「收不到验证码」的备用验证：学生用学校邮箱把代码发给我们，收到后自动填好验证码。
 * 服务端没配置时什么都不显示。父组件用 `key={email}`，换邮箱就重新开始。
 */
export default function MailVerify({ email, scene, isZh, onVerified }) {
  const [ticket, setTicket] = useState(null);
  const [error, setError] = useState('');
  const [starting, setStarting] = useState(false);
  const [copied, setCopied] = useState('');

  const { data: enabled } = useQuery({ queryKey: ['mail-verify'], queryFn: isMailVerifyEnabled, staleTime: 5 * 60 * 1000 });
  const { data: result } = useQuery({
    queryKey: ['mail-verify', email, scene, ticket?.token],
    queryFn: () => checkMailVerify(email, scene, ticket.token),
    enabled: Boolean(ticket),
    retry: false,
    gcTime: 0,
    refetchOnWindowFocus: (query) => !isDone(query.state.data),
    refetchInterval: (query) => (isDone(query.state.data) ? false : 5000),
  });
  const code = result?.verificationCode;
  useEffect(() => {
    if (code) onVerified(code);
    // 只在拿到验证码的那一次回填，用户之后改了也不再覆盖
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code]);

  if (!enabled) return null;

  const start = async () => {
    setError('');
    if (!email.endsWith('@xmu.edu.my')) {
      setError(isZh ? '请先填写学号或学校邮箱' : 'Enter your student ID or school email first');
      return;
    }
    setStarting(true);
    try {
      const res = await startMailVerify(email, scene);
      if (res.success) setTicket(res);
      else setError(res.message);
    } catch (err) {
      setError(getApiErrorMessage(err));
    } finally {
      setStarting(false);
    }
  };

  const copy = async (value) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(value);
    } catch {
      setError(isZh ? '复制失败，请长按选中复制' : 'Copy failed. Select the text instead');
    }
  };

  const linkClass = 'text-xs font-semibold text-emerald-700 underline disabled:opacity-50';
  const row = (label, value) => (
    <div className="flex items-center justify-between gap-2">
      <span className="min-w-0 break-all">{label}<b className="select-all">{value}</b></span>
      <button type="button" className={`${linkClass} shrink-0 py-1`} onClick={() => copy(value)} aria-label={`${isZh ? '复制' : 'Copy'} ${value}`}>
        {copied === value ? (isZh ? '已复制' : 'Copied') : (isZh ? '复制' : 'Copy')}
      </button>
    </div>
  );

  return (
    <div className="space-y-2 pl-0.5 text-xs leading-relaxed text-slate-600">
      {!ticket || result?.expired ? (
        <button type="button" className={`${linkClass} py-1`} onClick={start} disabled={starting}>
          {result?.expired
            ? (isZh ? '代码已过期，重新获取' : 'The code expired. Get a new one')
            : (isZh ? '收不到验证码？用学校邮箱发信验证' : 'No code? Verify by sending us an email')}
        </button>
      ) : code ? (
        <p role="status" className="font-semibold text-emerald-800">
          {isZh ? '已收到你的邮件，验证码填好了。请在 10 分钟内完成。' : 'We got your email and filled in the code. Finish within 10 minutes.'}
        </p>
      ) : (
        <div className="space-y-1 rounded-xl border border-slate-200 bg-slate-50 p-3">
          <p>{isZh ? <>用 <b className="break-all">{email}</b> 写一封<b>新邮件</b>，正文留空：</> : <>Write a <b>new email</b> from <b className="break-all">{email}</b>. Leave the body empty:</>}</p>
          {row(isZh ? '收件人：' : 'To: ', ticket.address)}
          {row(isZh ? '主题：' : 'Subject: ', ticket.token)}
          <p role="status">{isZh ? '主题只写这串代码。发出后回到这个页面，收到会自动填好验证码。' : 'The subject must be only this code. Then come back here and we will fill in the code.'}</p>
        </div>
      )}
      {error ? <p role="alert" className="font-medium text-red-700">{error}</p> : null}
    </div>
  );
}

const isDone = (data) => Boolean(data?.verificationCode || data?.expired);
