/**
 * 文字图的排版：把正文切成「页 → 行」，并给出字号。
 *
 * 自己断行而不是量屏幕上的文字：同一段话在列表小图、详情大图、存进相册的图里
 * 必须断在同一处。长度单位都是「图片宽度的几分之几」，与屏幕大小无关。
 */

/** 图片高宽比 4:3（竖图） */
export const POSTER_ASPECT = 4 / 3;

/** Figtree Bold 里 ASCII 32–126 的字宽，单位 0.01em（从 assets/fonts/Figtree-Bold.ttf 读出） */
const ASCII_WIDTH = [24,31,41,63,55,81,65,24,38,38,49,63,26,41,25,43,65,42,58,56,63,58,58,56,61,58,30,30,63,63,63,51,99,71,61,72,70,59,55,74,75,29,55,67,54,86,77,79,60,79,64,61,58,70,72,98,68,65,63,34,43,34,58,43,26,53,60,55,60,55,39,60,57,26,29,54,25,87,57,58,60,59,38,47,40,57,56,84,54,58,48,39,26,39,67];

/** 从大到小试；放得下就用大的，最小一档还放不下就分页 */
const SIZES = [0.115, 0.1, 0.088, 0.076, 0.066, 0.058] as const;
export const POSTER_LINE_HEIGHT = 1.42;
/** 不能出现在行首的标点 */
const NO_START = /^[，。！？；：、）》」』”’…,.!?;:)\]}%]/;

function charWidth(char: string): number {
  const code = char.codePointAt(0)!;
  if (code >= 32 && code < 127) return ASCII_WIDTH[code - 32] / 100;
  if (code < 0x250) return 0.66;
  return code > 0xffff ? 1.3 : 1;
}

export function textWidth(text: string): number {
  let total = 0;
  for (const char of text) total += charWidth(char);
  return total;
}

/** 英文按词、中文按字；`max` 是一行能放多少 em */
export function wrapLine(text: string, max: number): string[] {
  const tokens = text.match(/[\u0021-\u024f]+|\s|[\s\S]/gu) ?? [];
  const lines: string[] = [];
  let line: string[] = [];
  let width = 0;
  const flush = () => {
    lines.push(line.join('').trimEnd());
    line = [];
    width = 0;
  };
  const push = (token: string) => {
    line.push(token);
    width += textWidth(token);
  };
  for (const token of tokens) {
    if (width + textWidth(token) <= max) {
      push(token);
      continue;
    }
    if (/^\s$/.test(token)) {
      if (line.length > 0) flush();
      continue;
    }
    // 标点不放行首：把前一个字一起带到下一行
    const carried = NO_START.test(token) && line.length > 1 ? line.pop() : undefined;
    if (line.length > 0) flush();
    if (carried !== undefined) push(carried);
    if (width + textWidth(token) <= max) {
      push(token);
      continue;
    }
    // 单个词比一整行还长（网址），按字符硬断
    for (const char of token) {
      if (width + charWidth(char) > max && line.length > 0) flush();
      push(char);
    }
  }
  if (line.length > 0 || lines.length === 0) flush();
  return lines;
}

export type PosterPages = { size: number; pages: readonly (readonly string[])[] };

/** `width` / `height`：文字区占图片宽度的比例 */
export function layoutPoster(content: string, width: number, height: number): PosterPages {
  // 连续空行只留一行；段首段尾的空白不占位置
  const paragraphs = content.replace(/\r\n?/g, '\n').replace(/\n[^\S\n]*\n\s*\n/g, '\n\n').trim().split('\n');
  const smallest = SIZES[SIZES.length - 1];
  for (const size of SIZES) {
    const lines = paragraphs.flatMap((paragraph) => wrapLine(paragraph.trimEnd(), width / size));
    const room = Math.floor(height / (size * POSTER_LINE_HEIGHT));
    if (lines.length <= room) return { size, pages: [lines] };
    if (size !== smallest) continue;
    const pages: string[][] = [];
    let rest = lines;
    while (rest.length > 0) {
      pages.push(rest.slice(0, room));
      rest = rest.slice(room);
      while (rest[0] === '') rest = rest.slice(1);
    }
    return { size, pages };
  }
  return { size: smallest, pages: [[]] };
}
