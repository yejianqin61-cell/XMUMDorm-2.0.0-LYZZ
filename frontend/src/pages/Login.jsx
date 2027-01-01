import { useState } from 'react';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import { motion as Motion } from 'framer-motion';
import { useAuth } from '../context/AuthContextState';
import { useExpFeedback } from '../context/ExpFeedbackContextState';
import { useLanguage } from '../context/LanguageContextState';
import { Toast } from '../context/toast';
import { getApiErrorMessage } from '@shared/utils/apiError';
import { restoreAccount } from '@shared/api/auth';
import AuthPageShell from '../components/auth/AuthPageShell';
import AuthCardBrandHeader from '../components/auth/AuthCardBrandHeader';
import PetAnchorSlot from '../components/pet/PetAnchorSlot';
import LoginCard from '../components/auth/LoginCard';
import Captcha from '../components/auth/Captcha';
import InputField from '../components/auth/InputField';
import Button from '../components/auth/Button';
import { useCaptcha } from '../hooks/useCaptcha';
import { authPath, isShopPath, loginReturnTarget } from '../utils/loginReturn';

/** 登录页：手稿风格（渐变 + 玻璃卡片 + 组件化） */
function Login() {
  const [studentIdOrEmail, setStudentIdOrEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [pendingDeletion, setPendingDeletion] = useState(null);
  // 多次输错或全站被攻击时，后端才要求
  const [needCaptcha, setNeedCaptcha] = useState(false);
  const captcha = useCaptcha();

  const { login, skipLogin } = useAuth();
  const { isZh } = useLanguage();
  const { handleExpResponse } = useExpFeedback();
  const navigate = useNavigate();
  const location = useLocation();
  const from = loginReturnTarget(location);

  const handleSubmit = async (e) => {
    e.preventDefault();
    const sid = studentIdOrEmail.trim();
    if (!sid || !password) {
      Toast.error(isZh ? '请填写账号和密码' : 'Enter your account and password');
      return;
    }
    setLoading(true);
    try {
      const result = await login(sid, password, captcha.token);
      if (result.success) {
        if (result.exp) handleExpResponse({ __exp: result.exp });
        Toast.success(isZh ? '登录成功，正在跳转…' : 'Login successful. Redirecting…');
        setTimeout(() => navigate(from, { replace: true }), 500);
      } else if (result.code === 'ACCOUNT_PENDING_DELETION') {
        setPendingDeletion({ account: sid, scheduledAt: result.scheduledAt });
      } else {
        if (result.code === 'CAPTCHA') setNeedCaptcha(true);
        Toast.error(result.code === 'CAPTCHA' && captcha.siteKey ? (isZh ? '请完成人机验证后再登录' : 'Complete the security check, then log in') : result.message);
      }
    } catch (err) {
      Toast.error(getApiErrorMessage(err));
    } finally {
      captcha.reset();
      setLoading(false);
    }
  };

  const handleRestore = async () => {
    setLoading(true);
    try {
      const account = pendingDeletion.account;
      const result = await restoreAccount({ ...(account.includes('@') ? { email: account } : { username: account }), password, captcha_token: captcha.token || undefined });
      if (result.success) {
        setPendingDeletion(null);
        Toast.success(isZh ? '账号已恢复，请登录' : 'Account restored. Please log in.');
      } else {
        if (result.code === 'CAPTCHA') setNeedCaptcha(true);
        Toast.error(result.message);
      }
    } catch (err) {
      Toast.error(getApiErrorMessage(err));
    } finally {
      captcha.reset();
      setLoading(false);
    }
  };

  const handleSkip = () => {
    skipLogin();
    navigate(/^\/about\/campus\/[1-9]\d*(?:[?#]|$)/.test(from) ? from : '/', { replace: true });
  };

  return (
    <AuthPageShell>
      <Motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
        className="flex w-full max-w-md flex-col items-center gap-3"
      >
        <PetAnchorSlot />
        <LoginCard>
          <AuthCardBrandHeader title="XMUMDorm" />
          {/^\/about\/campus\/[1-9]\d*(?:[?#]|$)/.test(from) && <p role="status" className="text-sm text-slate-600">{isZh ? '校园快讯需要登录有效账号后阅读。登录成功后将返回原快讯。' : 'Sign in with an eligible account to read this news. You will return here after login.'}</p>}
          {isShopPath(from) && <p role="status" className="mb-4 text-sm text-slate-600">{isZh ? '使用商城需要先登录，没有账号请先注册。完成后会回到商城。' : 'Sign in or register to use the shop. You will return there afterwards.'}</p>}
          <form className="mt-0 space-y-4" onSubmit={handleSubmit}>
          <InputField
            id="login-account"
            label={isZh ? '学号、学校邮箱或用户名' : 'Student ID, school email or username'}
            type="text"
            placeholder={isZh ? '输入学号、邮箱或用户名' : 'Enter your student ID, email or username'}
            value={studentIdOrEmail}
            onChange={(e) => setStudentIdOrEmail(e.target.value)}
            autoComplete="username"
            disabled={loading}
          />
          <InputField
            id="login-pwd"
            label={isZh ? '密码' : 'Password'}
            type="password"
            placeholder={isZh ? '输入密码' : 'Enter your password'}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="current-password"
            disabled={loading}
          />
          {needCaptcha && <Captcha captcha={captcha} isZh={isZh} />}
          {pendingDeletion && (
            <div role="alert" className="space-y-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
              <p>{isZh ? '账号正在等待注销' : 'This account is scheduled for deletion'}{pendingDeletion.scheduledAt ? `（${new Date(pendingDeletion.scheduledAt).toLocaleDateString()}）` : ''}</p>
              <button type="button" onClick={handleRestore} disabled={loading} className="font-semibold underline">
                {isZh ? '恢复账号' : 'Restore account'}
              </button>
            </div>
          )}
          <div className="space-y-3 pt-1">
            <Button type="submit" variant="primary" disabled={loading || (needCaptcha && !captcha.ready)}>
              {loading ? (isZh ? '登录中…' : 'Logging in…') : (isZh ? '登录' : 'Log in')}
            </Button>
            <div className="flex items-center justify-between pt-1 text-[13px] font-medium text-slate-500">
              <Link to={authPath('/register', from)} className="hover:text-slate-900">
                {isZh ? '注册' : 'Register'}
              </Link>
              <Link to={authPath('/reset-password', from)} className="hover:text-slate-900">
                {isZh ? '重置密码' : 'Reset password'}
              </Link>
              <button type="button" onClick={handleSkip} className="hover:text-slate-900" disabled={loading}>
                {isZh ? '暂不登录' : 'Skip'}
              </button>
            </div>
          </div>
        </form>
        </LoginCard>
      </Motion.div>
    </AuthPageShell>
  );
}

export default Login;
