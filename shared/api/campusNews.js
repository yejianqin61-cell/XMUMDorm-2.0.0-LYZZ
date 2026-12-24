/**
 * 校园快讯读取接口（/api/campus-news，需登录）。App 使用；网页端仍走自己的适配层。
 */
import { get } from './request';

export const CAMPUS_NEWS_PAGE_SIZE = 20;

/** `{ items: [...], total }` */
export function listCampusNews({ page = 1, category } = {}) {
  const filter = category ? `&category=${encodeURIComponent(category)}` : '';
  return get(`/api/campus-news?page=${page}&pageSize=${CAMPUS_NEWS_PAGE_SIZE}${filter}`);
}

export function getCampusNews(id) {
  return get(`/api/campus-news/${encodeURIComponent(id)}`);
}
