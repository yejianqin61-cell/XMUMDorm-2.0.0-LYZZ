/**
 * 万能墙的文字图。同一个组件画列表小图、详情大图和存进相册的图：
 * 所有尺寸都按 `width` 等比算，所以三处看起来是同一张。
 *
 * ⛔ 不跟随系统字号，也不跟随深浅色：它是图片，不是界面文字。
 */
import * as React from 'react';
import { Platform, Text, View, type TextStyle } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { useTheme } from '@/design-system/theme';
import { FONT_FAMILY } from '@/design-system/typography';
import { wallPosterPages } from './wallPosterLayout';
import { posterToken, WALL_TEXT_BOX, type WallPosterStyle } from './wallPosterTemplates';
import { POSTER_ASPECT, POSTER_LINE_HEIGHT } from './wallPosterText';

const SERIF = Platform.select({ ios: 'Songti SC', default: 'serif' });
const GRID_COLUMNS = 11;

/** 截图要拿到的原生视图实例 */
export type PosterView = React.ComponentRef<typeof View>;

export type WallPosterProps = {
  content: string;
  posterStyle: WallPosterStyle;
  /** 图片宽度（dp），高度固定为宽的 4/3 */
  width: number;
  page?: number;
  testID?: string;
  ref?: React.Ref<PosterView>;
};

export function WallPoster({ content, posterStyle, width, page = 0, testID, ref }: WallPosterProps): React.ReactElement {
  const theme = useTheme();
  const { layoutId, colorId } = posterStyle;
  const { size, pages } = React.useMemo(() => wallPosterPages(content, posterStyle), [content, posterStyle]);
  const lines = pages[Math.min(page, pages.length - 1)];
  const color = (part: 'bg' | 'ink' | 'accent' | 'line') => theme.color[posterToken(colorId, part)].value;
  const height = width * POSTER_ASPECT;
  const at = (ratio: number) => ratio * width;
  const box = WALL_TEXT_BOX[layoutId];
  const lineHeight = at(size * POSTER_LINE_HEIGHT);
  const onPaper = layoutId === 'chat' || layoutId === 'ticket';
  const textStyle: TextStyle = {
    color: onPaper ? theme.color['poster-paper-ink'].value : color('ink'),
    fontFamily: layoutId === 'quote' ? SERIF : FONT_FAMILY,
    fontSize: at(size),
    lineHeight,
    fontWeight: layoutId === 'memo' ? 'normal' : 'bold',
    includeFontPadding: false,
  };

  const text = lines.map((line, index) => {
    const row = (
      <Text key={index} allowFontScaling={false} numberOfLines={1} ellipsizeMode="clip" style={textStyle}>{line || ' '}</Text>
    );
    return layoutId === 'mark' && line ? (
      <View key={index} style={{ alignSelf: 'flex-start', height: lineHeight, justifyContent: 'center' }}>
        <View style={{ position: 'absolute', start: -at(0.015), end: -at(0.015), top: lineHeight * 0.1, bottom: lineHeight * 0.1, backgroundColor: theme.color[posterToken(colorId, 'accent')].value }} />
        {row}
      </View>
    ) : row;
  });

  return (
    <View ref={ref} testID={testID} collapsable={false} accessible accessibilityRole="image" accessibilityLabel={content}
      style={{ width, height, backgroundColor: theme.color[posterToken(colorId, 'bg')].value, overflow: 'hidden' }}>
      {layoutId === 'grid' ? <Lines width={width} height={height} color={color('line')} d={gridPath(width, height)} /> : null}
      {layoutId === 'memo' ? <>
        <View style={{ position: 'absolute', top: 0, start: 0, end: 0, height: at(0.13), backgroundColor: theme.color[posterToken(colorId, 'accent')].value }} />
        <Lines width={width} height={height} color={color('line')} d={rulePath(width, height, at(box.top), lineHeight, at(box.x))} />
      </> : null}
      {onPaper ? (
        <View style={{ flex: 1, justifyContent: 'center', paddingHorizontal: at(0.08) }}>
          <View style={{
            backgroundColor: theme.color['poster-paper'].value,
            paddingHorizontal: at(box.x - 0.08), paddingVertical: at(layoutId === 'ticket' ? 0.12 : 0.07),
            borderRadius: at(layoutId === 'ticket' ? 0.025 : 0.06),
            ...(layoutId === 'chat' ? { borderBottomLeftRadius: at(0.01) } : null),
          }}>
            {text}
            {layoutId === 'ticket' ? <><Notch size={at(0.07)} token={posterToken(colorId, 'bg')} side="start" /><Notch size={at(0.07)} token={posterToken(colorId, 'bg')} side="end" /></> : null}
          </View>
        </View>
      ) : (
        <View style={{
          flex: 1, justifyContent: layoutId === 'memo' ? 'flex-start' : 'center',
          paddingHorizontal: at(box.x), paddingTop: at(layoutId === 'memo' ? box.top : box.bottom), paddingBottom: at(box.bottom),
        }}>
          {layoutId === 'quote' ? (
            // 字形上半截是引号、下半截是空的，只留上半截的高度
            <View style={{ height: at(box.top - box.bottom), overflow: 'hidden' }}>
              <Text allowFontScaling={false} style={{ color: color('accent'), fontFamily: SERIF, fontSize: at(0.36), lineHeight: at(0.42), includeFontPadding: false }}>“</Text>
            </View>
          ) : null}
          {text}
        </View>
      )}
    </View>
  );
}

function Notch({ size, token, side }: { size: number; token: ReturnType<typeof posterToken>; side: 'start' | 'end' }): React.ReactElement {
  const theme = useTheme();
  return <View style={{ position: 'absolute', top: 0, bottom: 0, justifyContent: 'center', ...(side === 'start' ? { start: -size / 2 } : { end: -size / 2 }) }}>
    <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: theme.color[token].value }} />
  </View>;
}

function Lines({ width, height, color, d }: { width: number; height: number; color: string; d: string }): React.ReactElement {
  return <Svg width={width} height={height} style={{ position: 'absolute' }}><Path d={d} stroke={color} strokeWidth={Math.max(0.5, width / 360)} /></Svg>;
}

function gridPath(width: number, height: number): string {
  const cell = width / GRID_COLUMNS;
  let d = '';
  for (let x = cell; x < width - 1; x += cell) d += `M${x} 0V${height}`;
  for (let y = cell; y < height; y += cell) d += `M0 ${y}H${width}`;
  return d;
}

function rulePath(width: number, height: number, top: number, gap: number, inset: number): string {
  let d = '';
  for (let y = top + gap; y < height - inset / 2; y += gap) d += `M${inset} ${y}H${width - inset}`;
  return d;
}
