/** 文字图翻页：一张时就是一张图，多张时左右滑，下面是页码点。 */
import * as React from 'react';
import { ScrollView, View } from 'react-native';

import { useTheme } from '@/design-system/theme';
import { WallPoster, type PosterView } from './WallPoster';
import { wallPosterPages } from './wallPosterLayout';
import type { WallPosterStyle } from './wallPosterTemplates';

export function WallPosterPager({ content, posterStyle, width, testID, pageRefs }: {
  content: string;
  posterStyle: WallPosterStyle;
  width: number;
  testID: string;
  /** 给了就把每一页的 View 填进去，保存图片时逐页截 */
  pageRefs?: React.RefObject<(PosterView | null)[]>;
}): React.ReactElement {
  const theme = useTheme();
  const count = React.useMemo(() => wallPosterPages(content, posterStyle).pages.length, [content, posterStyle]);
  const [position, setPosition] = React.useState(0);
  const current = Math.min(position, count - 1);
  React.useEffect(() => { if (pageRefs) pageRefs.current.length = count; }, [count, pageRefs]);
  const frame = { width, borderRadius: theme.radius('radius_medium'), overflow: 'hidden' as const };
  const page = (index: number) => (
    <View key={index} style={frame}>
      <WallPoster testID={`${testID}-page-${index}`} content={content} posterStyle={posterStyle} width={width} page={index}
        {...(pageRefs ? { ref: (view: PosterView | null) => { pageRefs.current[index] = view; } } : {})} />
    </View>
  );
  if (count === 1) return <View testID={testID}>{page(0)}</View>;
  return (
    <View testID={testID} style={{ width, gap: theme.space('space_2') }}>
      <ScrollView testID={`${testID}-scroll`} horizontal pagingEnabled showsHorizontalScrollIndicator={false} nestedScrollEnabled scrollEventThrottle={16}
        onScroll={(event) => setPosition(Math.max(0, Math.round(event.nativeEvent.contentOffset.x / width)))}>
        {Array.from({ length: count }, (_, index) => page(index))}
      </ScrollView>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: theme.space('space_1') }}>
        {Array.from({ length: count }, (_, index) => <View key={index} style={{
          width: theme.space('space_2'), height: theme.space('space_2'), borderRadius: theme.radius('radius_full'),
          backgroundColor: theme.color[index === current ? 'text-brand' : 'border-input'].value,
        }} />)}
      </View>
    </View>
  );
}
