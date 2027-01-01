/**
 * 认证 API：登录、注册
 * 使用 requestRaw 以获取 token（登录/注册响应在顶层返回 token）
 */
import { requestRaw } from './request';
import { getApiErrorMessage } from '../utils/apiError';

/** 从 requestRaw 的 JSON 中取用户可读错误（优先后端 message，否则按 HTTP 状态兜底） */
function messageFromRaw(data) {
  const msg = data && typeof data.message === 'string' ? data.message.trim() : '';
  if (msg) return msg;
  const st = data && typeof data.__httpStatus === 'number' ? data.__httpStatus : undefined;
  return getApiErrorMessage({ status: st });
}

/**
 * 登录
 * @param {string} studentIdOrEmail - 邮箱或商家用户名（与登录页一致）
 * @param {string} password
 * @param {string} [captchaToken] - 后端回 `CAPTCHA` 后，带上人机验证结果重试
 * @returns {Promise<{ success: boolean, message?: string, token?: string, data?: object, httpStatus?: number, code?: string, scheduledAt?: string }>}
 */
export async function login(studentIdOrEmail, password, captchaToken) {
  const s = typeof studentIdOrEmail === 'string' ? studentIdOrEmail.trim() : '';
  const isEmail = s.includes('@');
  const body = { ...(isEmail ? { email: s } : { username: s }), password, captcha_token: captchaToken || undefined };
  const data = await requestRaw('/api/auth/login', {
    method: 'POST',
    body,
    skipAuth: true,
  });
  if (data.status === 0 && data.token) {
    return { success: true, token: data.token, data: data.data };
  }
  return { success: false, message: messageFromRaw(data), httpStatus: data.__httpStatus, code: data.code, scheduledAt: data.data?.scheduled_at };
}

/**
 * 注册
 * @param {Object} body - { email?, student_id?, username, password, role: 'student'|'merchant', invite_code? }
 * @returns {Promise<{ success: boolean, message?: string, token?: string, data?: object }>}
 */
export async function register(body) {
  const data = await requestRaw('/api/auth/register', {
    method: 'POST',
    body,
    skipAuth: true,
  });
  if (data.status === 0 && data.token) {
    return { success: true, token: data.token, data: data.data };
  }
  return { success: false, code: typeof data.code === 'string' ? data.code : undefined, message: messageFromRaw(data) };
}

/**
 * 发送邮箱验证码（学生注册用）
 * @param {string} email
 * @returns {Promise<{ success: boolean, message?: string, verificationCode?: string }>}
 *
 * ⚠️ **只增字段**（P2C2-02）：后端在 `NODE_ENV=development` 时会把验证码放在**响应体顶层**
 * （`routes/auth.js:110-114`），而这里以前把它丢掉了 —— App 在开发期就永远拿不到码。
 * 现在原样带回来（生产环境后端根本不返回该字段，所以这里会是 `undefined`）。
 * Web 侧不使用这个字段，行为不变。
 */
export async function sendVerificationCode(email, captchaToken) {
  const data = await requestRaw('/api/auth/send-verification-code', {
    method: 'POST',
    body: { email, captcha_token: captchaToken || undefined },
    skipAuth: true,
  });
  if (data.status === 0) {
    return {
      success: true,
      message: data.message || '验证码已发送',
      verificationCode: typeof data.verification_code === 'string' ? data.verification_code : undefined,
    };
  }
  return { success: false, code: typeof data.code === 'string' ? data.code : undefined, message: messageFromRaw(data) };
}

/**
 * 注册第 1 步：只核对验证码（不消耗，#161）。失败时带服务端的 `code`。
 * @returns {Promise<{ success: boolean, code?: string, message?: string }>}
 */
export async function verifyRegisterCode(email, verificationCode) {
  const data = await requestRaw('/api/auth/verify-code', {
    method: 'POST',
    body: { email, verification_code: verificationCode },
    skipAuth: true,
  });
  if (data.status === 0) return { success: true };
  return { success: false, code: typeof data.code === 'string' ? data.code : undefined, message: messageFromRaw(data) };
}

/**
 * 发送重置密码验证码
 * @param {string} email
 * @returns {Promise<{ success: boolean, message?: string, verificationCode?: string }>}
 * （同上：只增 `verificationCode`，Web 不受影响）
 */
export async function sendResetCode(email, captchaToken) {
  const data = await requestRaw('/api/auth/send-reset-code', {
    method: 'POST',
    body: { email, captcha_token: captchaToken || undefined },
    skipAuth: true,
  });
  if (data.status === 0) {
    return {
      success: true,
      message: data.message || '重置验证码已发送',
      verificationCode: typeof data.verification_code === 'string' ? data.verification_code : undefined,
    };
  }
  return { success: false, message: messageFromRaw(data) };
}

/**
 * 重置密码
 * @param {{ email: string, verification_code: string, new_password: string }} body
 */
export async function resetPassword(body) {
  const data = await requestRaw('/api/auth/reset-password', {
    method: 'POST',
    body,
    skipAuth: true,
  });
  if (data.status === 0) {
    return { success: true, message: data.message || '密码重置成功' };
  }
  return { success: false, message: messageFromRaw(data) };
}

/** 冷静期内撤销注销（#207）。 */
export async function restoreAccount({ email, username, password, captcha_token }) {
  const data = await requestRaw('/api/auth/restore-account', {
    method: 'POST',
    body: { email, username, password, captcha_token },
    skipAuth: true,
  });
  return { success: data.status === 0, code: data.code, message: messageFromRaw(data) };
}

/**
 * 「收不到验证码」的备用验证：学生用学校邮箱把代码发给我们（`routes/mailVerify.js`）。
 * @returns {Promise<boolean>} 服务端有没有开放
 */
export async function isMailVerifyEnabled() {
  const data = await requestRaw('/api/mail-verify', { method: 'GET', skipAuth: true });
  return data.status === 0 && data.data?.enabled === true;
}

/**
 * @param {string} email
 * @param {'register'|'reset_password'} scene
 * @returns {Promise<{ success: boolean, code?: string, message?: string, address?: string, token?: string, minutes?: number }>}
 */
export async function startMailVerify(email, scene) {
  const data = await requestRaw('/api/mail-verify/start', { method: 'POST', body: { email, scene }, skipAuth: true });
  if (data.status === 0) return { success: true, address: data.data.address, token: data.data.token, minutes: data.data.minutes };
  return { success: false, code: typeof data.code === 'string' ? data.code : undefined, message: messageFromRaw(data) };
}

/**
 * 查邮件收到没有。收到后带回一个普通验证码，直接填进表单。网络出错时抛出，由调用方下次再查。
 * @returns {Promise<{ expired: boolean, verificationCode: string | null }>}
 */
export async function checkMailVerify(email, scene, token) {
  const data = await requestRaw('/api/mail-verify/status', { method: 'POST', body: { email, scene, token }, skipAuth: true });
  if (data.status === 0) return { expired: false, verificationCode: data.data?.verified ? String(data.data.verification_code) : null };
  if (data.code === 'CODE_EXPIRED') return { expired: true, verificationCode: null };
  throw new Error(messageFromRaw(data));
}

/** 人机验证的公开 key；没启用时返回 null */
export async function getCaptchaSiteKey() {
  const data = await requestRaw('/api/captcha', { skipAuth: true });
  return data.status === 0 && typeof data.data?.site_key === 'string' ? data.data.site_key : null;
}
