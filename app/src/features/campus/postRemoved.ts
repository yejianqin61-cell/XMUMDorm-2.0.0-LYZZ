/** 帖子在详情页删掉后，通知已经挂着的列表把那一行拿走。 */
type Listener = (postId: number) => void;
const listeners = new Set<Listener>();

export function onPostRemoved(listener: Listener): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function emitPostRemoved(postId: number): void {
  listeners.forEach(listener => listener(postId));
}
