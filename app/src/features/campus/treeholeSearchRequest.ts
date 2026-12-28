/** 广场右上角搜索 → 树洞就地展开。树洞还没挂载时先记下，挂载时补上。 */
type Listener = () => void;
const listeners = new Set<Listener>();
let pending = false;

export function requestTreeholeSearch(): void {
  if (listeners.size === 0) pending = true;
  listeners.forEach(listener => listener());
}

export function onTreeholeSearch(listener: Listener): () => void {
  listeners.add(listener);
  if (pending) { pending = false; listener(); }
  return () => { listeners.delete(listener); };
}
