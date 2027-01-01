/**
 * 会话（P1-13）—— 登录最小链路的状态与副作用
 *
 * ## 状态机（纯函数 `sessionReducer`，可测）
 * ```
 * restoring ── hydrate 有令牌 ──▶ signedIn
 *           └─ hydrate 无令牌 ──▶ signedOut
 * signedOut ── login 成功 ──▶ signedIn
 * signedIn  ── 401/403(令牌) ──▶ expired      ← 令牌已清
 * signedIn  ── logout ────────▶ signedOut
 * expired   ── login 成功 ──▶ signedIn
 * ```
 * ⛔ **被封禁 / 被禁言（403 + `banned`/`muted`）不进 `expired`**：令牌仍然有效，
 *    只是不能发内容；把人登出会把"被处罚"伪装成"登录过期"（见 `authFailure.ts`）。
 *
 * ## 三件必须做对的事
 * 1. **令牌只进 `expo-secure-store`**（宪法 4.1.2-2）——`tokenStore.ts` 负责；
 * 2. **请求层要能同步读到令牌**：`setTokenGetter(readTokenSync)` 在这里注入一次；
 * 3. **登出要清落盘**：`clearNamespace()`（P1-02 的落盘层注释里就写了"登出时调用"），
 *    否则下一个账号会看到上一个账号的草稿与缓存。
 */

import { disablePush } from '@/features/push/registration';
import * as React from 'react';

import { clearNamespace } from '@/shared/storage';
import { getQueryClient } from '@/shared/queryClient';
import { login as loginApi, register as registerApi } from '../../../../shared/api/auth';
import { setTokenGetter } from '@/shared/api';
import {
  authFailureToAppError,
  classifyAuthFailure,
  isSessionInvalid,
  type AuthFailureKind,
  type AuthPhase,
} from './authFailure';
import { clearToken, hydrateToken, readTokenSync, saveToken } from './tokenStore';
import { clearMoodleCache } from '@/features/tools/moodle/cache';
import { setGuestMode } from '@/features/todos/guestMode';
import { syncLocalTodosToAccount } from '@/features/todos/localTodos';
import { createRemoteTodo } from '@/features/todos/todoApi';
import { notifyTodosSynced } from '@/features/todos/todos';
import type { AppError } from '@/i18n/errors';

/* ────────────────────────── 状态机（纯函数） ────────────────────────── */

export type SessionStatus = 'restoring' | 'signedOut' | 'signedIn' | 'expired';

export type SessionState = {
  status: SessionStatus;
  /** 登录接口返回的用户标识（页面自行决定怎么显示） */
  identifier: string | null;
};

export const INITIAL_SESSION_STATE: SessionState = { status: 'restoring', identifier: null };

export type SessionAction =
  | { type: 'hydrate'; hasToken: boolean; identifier?: string | null }
  | { type: 'login:success'; identifier: string }
  | { type: 'session:expired' }
  | { type: 'logout' };

export function sessionReducer(state: SessionState, action: SessionAction): SessionState {
  switch (action.type) {
    case 'hydrate':
      if (state.status !== 'restoring') return state;
      // 水合只决定"有没有令牌"，**不校验有效性**（校验要靠第一次请求的 401/403）
      return {
        status: action.hasToken ? 'signedIn' : 'signedOut',
        identifier: action.hasToken ? (action.identifier ?? state.identifier) : null,
      };
    case 'login:success':
      return { status: 'signedIn', identifier: action.identifier };
    case 'session:expired':
      // 只有「已登录」的会话才会过期；游客收到 401 只是游客
      return state.status === 'signedIn' ? { status: 'expired', identifier: null } : state;
    case 'logout':
      return { status: 'signedOut', identifier: null };
    default:
      return state;
  }
}

/* ────────────────────────── Context ────────────────────────── */

export type LoginResult =
  | { ok: true }
  | {
      ok: false;
      error: AppError;
      failure: AuthFailureKind;
      /** 账号处于注销冷静期时的预定执行时间（issue 208，AC-04） */
      pendingDeletionAt?: string;
      /** 失败时服务端的 `code`（issue 161）；登录回 `CAPTCHA` 表示要先过人机验证 */
      code?: string;
    };

export type SessionValue = {
  status: SessionStatus;
  identifier: string | null;
  isSignedIn: boolean;
  /** 登录：成功即写令牌 + 进 `signedIn` */
  login: (identifier: string, password: string, captchaToken?: string) => Promise<LoginResult>;
  /**
   * 注册（`A-03`，P2C2-02）：成功后后端**直接返回 token** → 与登录同一条落地路径
   * （写令牌 + 进 `signedIn`）。⛔ 不复用 `login()`：那是另一条端点与另一套错误口径。
   */
  register: (body: {
    role: string;
    email: string;
    username: string;
    password: string;
    verification_code: string;
  }) => Promise<LoginResult>;
  logout: () => Promise<void>;
  /** 任何请求捕获到会话失效时调用（401 / 403 令牌类） */
  markExpired: () => Promise<void>;
  /**
   * 把任意错误过一遍鉴权口径：会话失效就**顺手**清令牌并置 `expired`。
   * 返回可直接喂给 `T02` / `K04` 的 `AppError`。
   */
  handleAuthFailure: (error: unknown, phase?: AuthPhase) => Promise<AppError>;
};

const SessionContext = React.createContext<SessionValue | null>(null);

export function SessionProvider({ children }: { children: React.ReactNode }): React.ReactElement {
  const [state, dispatch] = React.useReducer(sessionReducer, INITIAL_SESSION_STATE);

  // 请求层注入**同步**读取器（只做一次）
  React.useEffect(() => {
    setTokenGetter(readTokenSync);
    return () => setTokenGetter(null);
  }, []);

  // 冷启动水合
  React.useEffect(() => {
    let cancelled = false;
    void (async () => {
      const token = await hydrateToken();
      if (!cancelled) dispatch({ type: 'hydrate', hasToken: token !== null });
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const statusRef = React.useRef(state.status);
  statusRef.current = state.status;
  // 待办层要在 hook 之外知道「已确认未登录」→ 走本地存储（游客也能建待办）
  React.useEffect(() => { setGuestMode(state.status === 'signedOut'); }, [state.status]);

  const markExpired = React.useCallback(async () => {
    // 游客/水合中收到 401：没有会话可过期，什么都不动
    if (statusRef.current !== 'signedIn') return;
    await clearToken();
    // 投稿凭据与草稿按账户隔离，续登后仍可核对超时的同一次发布。
    await clearNamespace({ preserveWallDrafts: true });
    // 设计文档承诺：过期立即清 Moodle 内存与磁盘快照（审计 D-3）
    clearMoodleCache();
    getQueryClient().clear();
    dispatch({ type: 'session:expired' });
  }, []);

  const logout = React.useCallback(async () => {
    // 趁会话还在解绑推送；最多等 2 秒，不挡退出
    await Promise.race([disablePush(), new Promise((resolve) => setTimeout(resolve, 2000))]).catch(() => undefined);
    await clearToken();
    // ⛔ 不清落盘的话，下一个账号会看到上一个账号的草稿与缓存
    await clearNamespace();
    // 快照前缀与 storage 命名空间不同，必须显式清（审计 D-3）
    clearMoodleCache();
    getQueryClient().clear();
    dispatch({ type: 'logout' });
  }, []);

  const login = React.useCallback(
    async (identifier: string, password: string, captchaToken?: string): Promise<LoginResult> => {
      try {
        const result = await (captchaToken ? loginApi(identifier, password, captchaToken) : loginApi(identifier, password));
        if (!result.success || !result.token) {
          const failure = classifyAuthFailure({ status: result.httpStatus }, 'login');
          const pendingDeletionAt =
            result.code === 'ACCOUNT_PENDING_DELETION' && typeof result.scheduledAt === 'string'
              ? result.scheduledAt
              : undefined;
          return { ok: false, failure, error: authFailureToAppError(failure), pendingDeletionAt, code: result.code };
        }
        await clearNamespace({ preserveWallDrafts: true });
        // 换账号：旧账号的 Moodle 快照不得进入新会话（审计 D-3）
        clearMoodleCache();
        await saveToken(result.token);
        // 换账号：清掉上一账号的资料/列表缓存（与 logout 同口径；否则「我的」会先显示旧账号的资料）
        getQueryClient().clear();
        // 游客期间建的待办补到账号（失败的留在本地，下次再试）
        void syncLocalTodosToAccount(createRemoteTodo).then(notifyTodosSynced).catch(() => undefined);
        dispatch({ type: 'login:success', identifier });
        return { ok: true };
      } catch (error) {
        const failure = classifyAuthFailure(error, 'login');
        return {
          ok: false,
          failure,
          error: error instanceof TypeError ? { kind: 'unreachable' } : authFailureToAppError(failure),
        };
      }
    },
    []
  );

  const register = React.useCallback(
    async (body: {
      role: string;
      email: string;
      username: string;
      password: string;
      verification_code: string;
    }): Promise<LoginResult> => {
      try {
        const result = await registerApi(body);
        if (!result.success || !result.token) {
          // 后端把业务失败放在 200 + message 里（`requestRaw` 不抛）→ 按校验失败处理
          return {
            ok: false,
            failure: 'badCredentials',
            code: (result as { code?: string }).code,
            error: authFailureToAppError('badCredentials'),
          };
        }
        await clearNamespace({ preserveWallDrafts: true });
        // 注册成功等同换账号，同样清旧 Moodle 快照（审计 D-3）
        clearMoodleCache();
        await saveToken(result.token);
        // 注册成功等同换账号：同样清缓存（与 login/logout 同口径）
        getQueryClient().clear();
        void syncLocalTodosToAccount(createRemoteTodo).then(notifyTodosSynced).catch(() => undefined);
        dispatch({ type: 'login:success', identifier: body.username });
        return { ok: true };
      } catch (error) {
        const failure = classifyAuthFailure(error, 'login');
        return { ok: false, failure, error: authFailureToAppError(failure) };
      }
    },
    []
  );

  const handleAuthFailure = React.useCallback(
    async (error: unknown, phase: AuthPhase = 'request'): Promise<AppError> => {
      const failure = classifyAuthFailure(error, phase);
      // 401 = 这次请求根本没带令牌（带了坏令牌后端回 403）。手里明明有令牌却收到 401，
      // 只可能是水合前发出的请求姗姗来迟 —— 不能因此把有效会话清掉。
      const staleNoToken = failure === 'noToken' && readTokenSync() !== null;
      if (isSessionInvalid(failure) && !staleNoToken) await markExpired();
      return authFailureToAppError(failure);
    },
    [markExpired]
  );

  const value = React.useMemo<SessionValue>(
    () => ({
      status: state.status,
      identifier: state.identifier,
      isSignedIn: state.status === 'signedIn',
      login,
      register,
      logout,
      markExpired,
      handleAuthFailure,
    }),
    [state.status, state.identifier, login, register, logout, markExpired, handleAuthFailure]
  );

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

/** ⛔ 没有 Provider 就抛（早失败优于"静默当成已登录/未登录"） */
export function useSession(): SessionValue {
  const value = React.useContext(SessionContext);
  if (value === null) {
    throw new Error('useSession 必须在 SessionProvider 内使用');
  }
  return value;
}
