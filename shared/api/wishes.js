import { request } from './request';

/** 许愿池：form 里放 kind（bug / idea）、content、client，以及 images（最多 3 张） */
export function submitWish(form) {
  return request('/api/wishes', { method: 'POST', body: form });
}
