import { Navigate, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContextState';
import { useLanguage } from '../context/LanguageContextState';
import { setPetVisible, usePetVisible } from '../pet/visibility';
import './Settings.css';

const Row = ({ children, onClick, danger = false }) => (
    <button type="button" className={`settings-row${danger ? ' settings-row--danger' : ''}`} onClick={onClick}>
      <span>{children}</span><span className="settings-row-chevron" aria-hidden="true">›</span>
    </button>
  );

export default function Settings() {
  const navigate = useNavigate();
  const { lang, setLang } = useLanguage();
  const { isLoggedIn, logout } = useAuth();
  const petVisible = usePetVisible();
  const isZh = lang !== 'en';
  if (!isLoggedIn) return <Navigate to="/login" replace state={{ from: { pathname: '/myzone/settings' } }} />;
  return (
    <div className="settings-page">
      <div className="settings-content">
        <button type="button" className="settings-back" onClick={() => navigate('/myzone')}>‹ {isZh ? '我的' : 'My Zone'}</button>
        <h1>{isZh ? '设置' : 'Settings'}</h1>
        <p className="settings-subtitle">{isZh ? '管理个人资料、语言与账号' : 'Manage your profile, language and account'}</p>
        <section className="settings-section">
          <h2>{isZh ? '个人' : 'Personal'}</h2>
          <div className="settings-group"><Row onClick={() => navigate('/myzone/profile')}>{isZh ? '编辑资料' : 'Edit profile'}</Row></div>
        </section>
        <section className="settings-section">
          <h2>{isZh ? '语言' : 'Language'}</h2>
          <div className="settings-group settings-language">
            <button type="button" className={isZh ? 'active' : ''} onClick={() => setLang('zh')}>中文</button>
            <button type="button" className={!isZh ? 'active' : ''} onClick={() => setLang('en')}>English</button>
          </div>
        </section>
        <section className="settings-section">
          <h2>{isZh ? '显示' : 'Display'}</h2>
          <div className="settings-group">
            <button type="button" role="switch" aria-checked={petVisible} className="settings-row" onClick={() => setPetVisible(!petVisible)}>
              <span>{isZh ? '显示站娘' : 'Show mascot'}</span><span className="settings-switch" aria-hidden="true" />
            </button>
          </div>
        </section>
        <section className="settings-section">
          <h2>{isZh ? '账号' : 'Account'}</h2>
          <div className="settings-group">
            <Row onClick={() => { logout(); navigate('/', { replace: true }); }}>{isZh ? '退出登录' : 'Log out'}</Row>
            <Row danger onClick={() => navigate('/account/delete')}>{isZh ? '注销账号' : 'Delete account'}</Row>
          </div>
        </section>
      </div>
    </div>
  );
}
