/** 点赞结果广播：列表和详情是两份状态，一处点了另一处要跟着变。 */
type Listener = (id: number, liked: boolean, count: number | null) => void;
const listeners = new Set<Listener>();

export function onPostLiked(listener: Listener): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function postLiked(id: number, liked: boolean, count: number | null): void {
  for (const listener of listeners) listener(id, liked, count);
}
