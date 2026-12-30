import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContextState';
import { isShopPath, isTokenExpired, loginPath } from '../utils/loginReturn';

/**
 * 未登录且未点击过「暂不登录」时跳转到登录页；否则渲染子组件。
 * 商城例外：没登录或登录已过期一律去登录页，点过「暂不登录」也一样。
 */
function AuthGuard({ children }) {
  const { isLoggedIn, token, hasSkippedLogin } = useAuth();
  const location = useLocation();

  const allowed = isShopPath(location.pathname)
    ? isLoggedIn && !isTokenExpired(token)
    : isLoggedIn || hasSkippedLogin();
  if (allowed) return children;

  return <Navigate to={loginPath(location)} replace state={{ from: location }} />;
}

export default AuthGuard;
