import type { MessageKey } from '@/i18n';
import type { DarkColorTokenName } from '@/design-system/tokens';
import contract from '../../../../shared/constants/wallPosterContract.json';

/** 样式与配色的取值范围以 `shared/constants/wallPosterContract.json` 为准，后端按同一份校验。 */
export type WallTemplateId = keyof typeof contract.templates;
export type WallColorId = 'yellow' | 'blue' | 'white' | 'cream' | 'green' | 'pink' | 'red';
export const WALL_TEMPLATES = contract.templates as Record<WallTemplateId, WallColorId[]>;
export const WALL_TEMPLATE_IDS = Object.keys(WALL_TEMPLATES) as WallTemplateId[];

export const WALL_TEMPLATE_NAMES: Record<WallTemplateId, MessageKey> = {
  big: 'wall.poster.big', memo: 'wall.poster.memo', grid: 'wall.poster.grid', quote: 'wall.poster.quote',
  mark: 'wall.poster.mark', blue: 'wall.poster.blue', chat: 'wall.poster.chat', ticket: 'wall.poster.ticket',
};
export const WALL_COLOR_NAMES: Record<WallColorId, MessageKey> = {
  yellow: 'wall.poster.color.yellow', blue: 'wall.poster.color.blue', white: 'wall.poster.color.white', cream: 'wall.poster.color.cream',
  green: 'wall.poster.color.green', pink: 'wall.poster.color.pink', red: 'wall.poster.color.red',
};

/** 字段名沿用已上线的存储格式（layoutId），旧数据和旧版 App 才认得 */
export type WallPosterStyle = { version: 2; layoutId: WallTemplateId; colorId: WallColorId };

/**
 * 文字区在图片里的位置，单位是图片宽度的比例（图高 = 4/3）。
 * `x`/`top`/`bottom` 是文字到图片边缘的距离。
 */
export const WALL_TEXT_BOX: Record<WallTemplateId, { x: number; top: number; bottom: number }> = {
  big: { x: 0.09, top: 0.1, bottom: 0.1 },
  blue: { x: 0.09, top: 0.1, bottom: 0.1 },
  grid: { x: 0.09, top: 0.1, bottom: 0.1 },
  mark: { x: 0.08, top: 0.1, bottom: 0.1 },
  memo: { x: 0.09, top: 0.18, bottom: 0.08 },
  quote: { x: 0.12, top: 0.32, bottom: 0.1 },
  chat: { x: 0.16, top: 0.17, bottom: 0.17 },
  ticket: { x: 0.17, top: 0.2, bottom: 0.2 },
};

export function posterToken(colorId: WallColorId, part: 'bg' | 'ink' | 'accent' | 'line'): DarkColorTokenName {
  return `poster-${colorId}-${part}` as DarkColorTokenName;
}
