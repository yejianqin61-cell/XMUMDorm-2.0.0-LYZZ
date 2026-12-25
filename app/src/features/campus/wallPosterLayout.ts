import {
  WALL_TEMPLATES, WALL_TEMPLATE_IDS, WALL_TEXT_BOX, type WallPosterStyle,
} from './wallPosterTemplates';
import { layoutPoster, POSTER_ASPECT, type PosterPages } from './wallPosterText';

export function isWallPosterStyle(value: unknown): value is WallPosterStyle {
  if (!value || typeof value !== 'object') return false;
  const style = value as WallPosterStyle;
  return style.version === 2 && Object.hasOwn(WALL_TEMPLATES, style.layoutId) &&
    WALL_TEMPLATES[style.layoutId].includes(style.colorId);
}

/** 第 n 种组合；旧帖子按 id 取，每次看到的都一样 */
export function wallPosterStyleAt(index: number): WallPosterStyle {
  const layoutId = WALL_TEMPLATE_IDS[index % WALL_TEMPLATE_IDS.length];
  const colors = WALL_TEMPLATES[layoutId];
  return { version: 2, layoutId, colorId: colors[Math.floor(index / WALL_TEMPLATE_IDS.length) % colors.length] };
}

export function wallPosterStyle(id: number, saved?: unknown): WallPosterStyle {
  // 乘一个与 8 互质的数打散，连续的旧帖子不会按固定顺序轮样式
  return isWallPosterStyle(saved) ? saved : wallPosterStyleAt(id * 13 + Math.floor(id / 8));
}

export function wallPosterPages(content: string, style: WallPosterStyle): PosterPages {
  const box = WALL_TEXT_BOX[style.layoutId];
  // 引用用衬线体，字宽没有实测表，留 8% 余量
  const width = (1 - box.x * 2) * (style.layoutId === 'quote' ? 0.92 : 1);
  return layoutPoster(content, width, POSTER_ASPECT - box.top - box.bottom);
}
