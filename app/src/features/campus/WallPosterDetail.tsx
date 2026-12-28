/** 详情里的大图，下面是「保存图片」「分享图片」。 */
import * as React from 'react';
import { useWindowDimensions, View } from 'react-native';

import { Button } from '@/components/ui/Button';
import { useToast } from '@/components/ui/Toast';
import { useTheme } from '@/design-system/theme';
import { useI18n } from '@/i18n';
import type { PosterView } from './WallPoster';
import { WallPosterPager } from './WallPosterPager';
import { savePosters, sharePoster } from './wallPosterExport';
import { wallPosterStyle } from './wallPosterLayout';
import type { WallPosterStyle } from './wallPosterTemplates';

export function WallPosterDetail({ id, content, savedStyle }: { id: number; content: string; savedStyle?: WallPosterStyle }): React.ReactElement {
  const { t } = useI18n();
  const theme = useTheme();
  const toast = useToast();
  const window = useWindowDimensions();
  const [box, setBox] = React.useState(0);
  const width = box || window.width - theme.space('space_4') * 2;
  const posterStyle = React.useMemo(() => wallPosterStyle(id, savedStyle), [id, savedStyle]);
  const pages = React.useRef<(PosterView | null)[]>([]);
  const [busy, setBusy] = React.useState(false);

  const run = async (task: () => Promise<void>, failed: 'wall.poster.saveFailed' | 'wall.share.failed') => {
    if (busy) return;
    setBusy(true);
    try {
      await task();
    } catch {
      toast.show({ message: t(failed), tone: 'danger' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <View onLayout={(event) => setBox(Math.min(event.nativeEvent.layout.width, window.width))} style={{ gap: theme.space('space_2') }}>
      <WallPosterPager testID="wall-poster" content={content} posterStyle={posterStyle} width={width} pageRefs={pages} />
      <View style={{ flexDirection: 'row', gap: theme.space('space_2') }}>
        <Button testID="wall-poster-save" variant="secondary" size="small" disabled={busy} label={t('wall.poster.save')}
          onPress={() => void run(async () => {
            const result = await savePosters(pages.current);
            toast.show(result === 'saved' ? { message: t('wall.poster.saved'), tone: 'success' } : { message: t('wall.poster.saveDenied'), tone: 'danger' });
          }, 'wall.poster.saveFailed')} />
        <Button testID="wall-poster-share" variant="secondary" size="small" disabled={busy} label={t('wall.poster.share')}
          onPress={() => void run(async () => { if (pages.current[0]) await sharePoster(pages.current[0]); }, 'wall.share.failed')} />
      </View>
    </View>
  );
}
