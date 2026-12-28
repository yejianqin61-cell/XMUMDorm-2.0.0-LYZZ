/** 贡献站读形状；认不出返回 null（显示错误态）。 */
type Row = Record<string, unknown>;
const row = (value: unknown): Row | null => (value && typeof value === 'object' && !Array.isArray(value) ? (value as Row) : null);
const num = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? value : 0);
const str = (value: unknown) => (typeof value === 'string' && value ? value : null);
const rows = (value: unknown): Row[] => (Array.isArray(value) ? value.flatMap((item) => (row(item) ? [item as Row] : [])) : []);

export type Leaderboard = readonly { rank: number; userId: number; name: string; avatar: string | null; points: number; contributions: number }[];
export function readLeaderboard(raw: unknown): Leaderboard | null {
  const data = row(raw);
  if (!data || !Array.isArray(data.list)) return null;
  return rows(data.list).map((item) => {
    const user = row(item.user);
    return { rank: num(item.rank), userId: num(user?.id), name: str(user?.name) ?? '', avatar: str(user?.avatar), points: num(item.points), contributions: num(item.contributions) };
  });
}

export type Mine = { points30: number; rank30: number | null; total: number; actions: readonly { action: string; points: number; contributions: number }[] };
export function readMine(raw: unknown): Mine | null {
  const data = row(raw);
  const recent = row(data?.last30d);
  if (!recent) return null;
  return {
    points30: num(recent.points), rank30: num(recent.rank) || null, total: num(row(data?.total)?.points),
    actions: Object.entries(row(recent.byAction) ?? {})
      .map(([action, value]) => ({ action, points: num(row(value)?.points), contributions: num(row(value)?.contributions) }))
      .sort((a, b) => b.points - a.points),
  };
}

export type Developers = { repoUrl: string | null; rows: readonly { rank: number; login: string; avatar: string | null; commits: number }[] };
export function readDevelopers(raw: unknown): Developers | null {
  const data = row(raw);
  if (!data || !Array.isArray(data.list)) return null;
  const url = str(data.repo_url);
  return {
    repoUrl: url?.startsWith('https://') ? url : null,
    rows: rows(data.list).flatMap((item) => (str(item.login) ? [{ rank: num(item.rank), login: item.login as string, avatar: str(item.avatar), commits: num(item.commits) }] : [])),
  };
}
