import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { useAuth } from '../context/AuthContextState';
import { useLanguage } from '../context/LanguageContextState';
import { getDeletionStatus, requestAccountDeletion } from '@shared/api/users';
import { getApiErrorMessage } from '@shared/utils/apiError';
import './Settings.css';

/**
 * 网页注销页（#207，AC-05）。不需要装 App：游客能看到说明，登录后可直接申请。
 */
export default function AccountDeletion() {
  const { lang } = useLanguage();
  const { isLoggedIn, logout } = useAuth();
  const zh = lang !== 'en';
  const [password, setPassword] = useState('');
  const [deleteContent, setDeleteContent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [scheduledAt, setScheduledAt] = useState(null);

  // 检查失败时不放行提交
  const status = useQuery({
    queryKey: ['account-deletion'],
    queryFn: getDeletionStatus,
    enabled: isLoggedIn && !scheduledAt,
  });
  const blockers = status.data?.blockers || [];
  const canSubmit = status.data?.eligible === true && password !== '' && !busy;

  const submit = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const result = await requestAccountDeletion({ password, deleteContent });
      setScheduledAt(result?.scheduled_at || true);
      logout();
    } catch (err) {
      setError(getApiErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const date = typeof scheduledAt === 'string' ? new Date(scheduledAt).toLocaleDateString() : '';

  return (
    <div className="settings-page">
      <div className="settings-content">
        <h1>{zh ? '注销账号' : 'Delete your account'}</h1>
        <p className="settings-subtitle">XMUMDorm（厦马小筑） · {zh ? '由 XMUMDorm 开发团队运营' : 'Operated by the XMUMDorm team'}</p>

        {scheduledAt ? (
          <section className="settings-section" role="status">
            <p>{zh ? `已申请，将于 ${date} 完成。你已退出登录；在那之前重新登录即可恢复账号。` : `Requested. It will complete on ${date}. You are signed out; log in before then to restore the account.`}</p>
            <p><Link to="/">{zh ? '返回首页' : 'Back to home'}</Link></p>
          </section>
        ) : (
          <>
            <section className="settings-section">
              <h2>{zh ? '将被删除' : 'Will be deleted'}</h2>
              <p>{zh ? '邮箱、学号、昵称、头像、学院年级专业；课表、待办、日记、清单、收货地址、付款截图、通知；点赞、收藏与关注。' : 'Email, student ID, nickname, avatar, college, grade and major; timetable, todos, diary, checklists, addresses, payment screenshots, notifications; likes, saves and follows.'}</p>
              <h2>{zh ? '将被保留' : 'Will be kept'}</h2>
              <p>{zh ? '公开发布的内容（作者显示为“已注销用户”），订单的商品与金额（不含收货人信息），举报与处罚记录，对方手里的私信。' : 'Public posts (shown as a deleted user), order items and amounts without recipient details, report and moderation records, and messages the other person holds.'}</p>
              <p>{zh ? '申请后有 7 天冷静期，期间重新登录可以撤销。' : 'There is a 7-day cooling-off period; log in during it to cancel.'}</p>
            </section>

            {!isLoggedIn ? (
              <section className="settings-section">
                <p><Link to="/login" state={{ from: { pathname: '/account/delete' } }}>{zh ? '登录后申请注销' : 'Log in to request deletion'}</Link></p>
              </section>
            ) : (
              <form className="settings-section" onSubmit={submit}>
                {status.isPending && <p role="status">{zh ? '正在检查账号…' : 'Checking your account…'}</p>}
                {status.isError && (
                  <p role="alert">
                    {zh ? '检查失败，暂时不能提交。' : 'Could not check your account. '}
                    <button type="button" className="settings-back" onClick={() => status.refetch()}>{zh ? '重试' : 'Retry'}</button>
                  </p>
                )}
                {blockers.map((b) => <p key={b.code} role="alert">{b.message}</p>)}
                <p>
                  <label>
                    <input type="checkbox" checked={deleteContent} onChange={(e) => setDeleteContent(e.target.checked)} />
                    {' '}{zh ? '同时删除我发布的内容' : 'Also delete what I posted'}
                  </label>
                </p>
                <p>
                  <label htmlFor="deletion-password">{zh ? '输入密码确认' : 'Enter your password'}</label>
                  <br />
                  <input id="deletion-password" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
                </p>
                {error && <p role="alert">{error}</p>}
                <div className="settings-group">
                  <button type="submit" className="settings-row settings-row--danger" disabled={!canSubmit}>
                    <span>{busy ? (zh ? '提交中…' : 'Submitting…') : (zh ? '确认注销' : 'Delete account')}</span>
                  </button>
                </div>
              </form>
            )}
          </>
        )}
      </div>
    </div>
  );
}
