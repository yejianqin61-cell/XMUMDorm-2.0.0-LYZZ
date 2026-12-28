/**
 * 用户 API，与后端 /api/users 对应
 */
import { del, get, patch, post } from './request';

export function getMe() {
  return get('/api/users/me');
}

export function getMyPosts({ page = 1, pageSize = 10 } = {}) {
  return get(`/api/users/me/posts?${new URLSearchParams({ page: String(page), pageSize: String(pageSize) })}`);
}

export function getMyTermsStatus(options = {}) {
  return get('/api/users/me/terms', options);
}

export function acceptCurrentTerms(version) {
  return post('/api/users/me/terms/accept', { version });
}

/**
 * 个人空间：用户资料 + 帖子列表
 * @param {number|string} userId
 * @param {{ page?: number, pageSize?: number }} [options]
 */
export function getProfile(userId, options = {}) {
  const { page = 1, pageSize = 30 } = options;
  const params = new URLSearchParams({ page: String(page), pageSize: String(pageSize) });
  return get(`/api/users/${userId}/profile?${params.toString()}`);
}

export function followUser(userId) {
  return post(`/api/users/${userId}/follow`);
}

export function unfollowUser(userId) {
  return del(`/api/users/${userId}/follow`);
}

export function getUserRelations(userId, relation, options = {}) {
  const { page = 1, pageSize = 30 } = options;
  const type = relation === 'following' ? 'following' : 'followers';
  const params = new URLSearchParams({ page: String(page), pageSize: String(pageSize) });
  return get(`/api/users/${userId}/${type}?${params.toString()}`);
}

/**
 * 更新当前用户资料
 * @param {{ nickname?: string, username?: string, college?: string, grade?: string, major?: string, show_college?: boolean, show_grade?: boolean, show_major?: boolean, collegeId?: string|null, programmeId?: string|null }} body
 */
export function updateProfileInfo(body) {
  return patch('/api/users/me', body);
}

/**
 * 上传头像（FormData，字段名 avatar）
 * @param {File|{uri:string,name:string,type:string}} file Browser `File` or React Native FormData item.
 */
export function updateAvatar(file) {
  const form = new FormData();
  form.append('avatar', file);
  return patch('/api/users/me/avatar', form);
}

/** 能否注销、被什么阻止（#207）。 */
export function getDeletionStatus() {
  return get('/api/users/me/deletion');
}

/** 申请注销（7 天冷静期）。 */
export function requestAccountDeletion({ password, deleteContent = false }) {
  return post('/api/users/me/deletion', { password, delete_content: deleteContent });
}

/** Authenticated directory; stable IDs share campus audience colleges. */
export function getAcademicColleges() { return get('/api/academic-directory/colleges'); }
export function getAcademicProgrammes(collegeId) { return get(`/api/academic-directory/colleges/${encodeURIComponent(collegeId)}/programmes`); }

/** 全局屏蔽（#210）。 */
export function blockUser(userId) { return post(`/api/users/${encodeURIComponent(userId)}/block`); }
export function unblockUser(userId) { return del(`/api/users/${encodeURIComponent(userId)}/block`); }
export function getBlockedUsers({ cursor, limit } = {}) {
  const q = new URLSearchParams();
  if (cursor) q.set('cursor', cursor);
  if (limit) q.set('limit', String(limit));
  return get(`/api/users/me/blocks${q.size ? `?${q}` : ''}`);
}
