/**
 * iOS 应用内图库（线框 2026-12-25）：最近项目网格、按点选顺序编号、可切换相簿。
 * 相册里多是 HEIC，上传前统一转成 JPEG。
 */
import * as React from 'react';
import { Modal, useWindowDimensions, View } from 'react-native';
import { Image } from 'expo-image';
import { File } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as Photos from 'expo-media-library/legacy';
import X from 'lucide-react-native/icons/x';

import { Button } from '@/components/ui/Button';
import { IconButton } from '@/components/ui/IconButton';
import { ListItem } from '@/components/ui/ListItem';
import { ListScreen, useListPagination } from '@/components/ui/ListScreen';
import { Pressable } from '@/components/ui/Pressable';
import { Screen } from '@/components/ui/Screen';
import { Text } from '@/components/ui/Text';
import { useTheme } from '@/design-system/theme';
import { useI18n } from '@/i18n';
import { MAX_IMAGE_BYTES, pickImages, type Picked } from './pickImages';

const PAGE = 90;
const COLUMNS = 4;

async function toJpeg(asset: Photos.Asset, index: number) {
  const info = await Photos.getAssetInfoAsync(asset);
  const rendered = await ImageManipulator.manipulate(info.localUri ?? asset.uri).renderAsync();
  const saved = await rendered.saveAsync({ compress: 0.8, format: SaveFormat.JPEG });
  return { uri: saved.uri, name: `upload-${Date.now()}-${index}.jpeg`, type: 'image/jpeg', size: new File(saved.uri).size ?? 0 };
}

export function useGallery(): { open: (limit: number) => Promise<Picked>; node: React.ReactNode } {
  const [request, setRequest] = React.useState<{ limit: number; done: (result: Picked) => void } | null>(null);
  const open = React.useCallback(async (limit: number): Promise<Picked> => {
    const permission = await Photos.requestPermissionsAsync(false, ['photo']);
    // 用户不给相册权限时退回系统选图器（它不需要权限）
    if (!permission.granted) return pickImages(limit);
    return new Promise((done) => setRequest({ limit, done }));
  }, []);
  const finish = (result: Picked) => { request?.done(result); setRequest(null); };
  return { open, node: request ? <Gallery limit={request.limit} onDone={finish} /> : null };
}

function Gallery({ limit, onDone }: { limit: number; onDone: (result: Picked) => void }): React.ReactElement {
  const { t } = useI18n();
  const theme = useTheme();
  const { width } = useWindowDimensions();
  const cell = Math.floor(width / COLUMNS);
  const [assets, setAssets] = React.useState<readonly Photos.Asset[]>([]);
  const [albums, setAlbums] = React.useState<readonly Photos.Album[]>([]);
  const [album, setAlbum] = React.useState<Photos.Album | null>(null);
  const [choosing, setChoosing] = React.useState(false);
  const [picked, setPicked] = React.useState<readonly Photos.Asset[]>([]);
  const [busy, setBusy] = React.useState(false);
  const cursor = React.useRef<string | undefined>(undefined);
  const { pagination, dispatch } = useListPagination({ scope: { primaryTab: 'publish', secondaryTab: 'gallery' } });

  const load = React.useCallback(async (mode: 'refresh' | 'append') => {
    dispatch({ type: `${mode}:start` });
    try {
      const page = await Photos.getAssetsAsync({
        first: PAGE, mediaType: 'photo', sortBy: 'creationTime',
        ...(album ? { album } : {}), ...(mode === 'append' && cursor.current ? { after: cursor.current } : {}),
      });
      cursor.current = page.endCursor;
      setAssets((current) => (mode === 'append' ? [...current, ...page.assets] : page.assets));
      dispatch({ type: `${mode}:success`, hasMore: page.hasNextPage });
    } catch {
      dispatch({ type: `${mode}:failure`, error: { kind: 'unknown' } });
    }
  }, [album, dispatch]);
  React.useEffect(() => { void load('refresh'); }, [load]);
  React.useEffect(() => { void Photos.getAlbumsAsync({ includeSmartAlbums: true }).then((list) => setAlbums(list.filter((item) => item.assetCount > 0))).catch(() => {}); }, []);

  const toggle = (asset: Photos.Asset) => setPicked((current) => {
    if (current.some((item) => item.id === asset.id)) return current.filter((item) => item.id !== asset.id);
    return current.length < limit ? [...current, asset] : current;
  });

  const confirm = async () => {
    setBusy(true);
    const images = [];
    let rejected = 0;
    // 一张一张转，避免同时解码多张大图
    for (let index = 0; index < picked.length; index += 1) {
      try {
        const image = await toJpeg(picked[index], index);
        if (image.size > 0 && image.size <= MAX_IMAGE_BYTES) images.push(image);
        else rejected += 1;
      } catch {
        rejected += 1;
      }
    }
    onDone({ images, rejected });
  };

  return (
    <Modal visible animationType="slide" onRequestClose={() => onDone({ images: [], rejected: 0 })}>
      <Screen testID="gallery" bottomMode="own"
        header={<View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: theme.space('space_2') }}>
          <IconButton testID="gallery-close" Icon={X} accessibilityLabel={t('action.cancel')} onPress={() => onDone({ images: [], rejected: 0 })} />
          <Button testID="gallery-album" variant="link" label={album?.title ?? t('publish.gallery.recent')} onPress={() => setChoosing((value) => !value)} />
          <View style={{ width: theme.touchTarget }} />
        </View>}
        footer={<View style={{ paddingHorizontal: theme.space('space_4'), paddingVertical: theme.space('space_2') }}>
          <Button testID="gallery-done" fullWidth loading={busy} disabled={picked.length === 0 || busy}
            label={t('publish.gallery.done', { n: picked.length, max: limit })} onPress={() => void confirm()} />
        </View>}>
        {choosing ? (
          <ListScreen testID="gallery-albums" data={[null, ...albums]} keyExtractor={(item) => item?.id ?? 'recent'} pagination={pagination}
            onRefresh={() => {}} onEndReached={() => {}} labels={{ empty: { kind: 'firstRun', title: t('publish.gallery.empty') }, errorActionLabel: t('action.retry'), endLabel: '' }}
            renderItem={(item) => <ListItem title={item?.title ?? t('publish.gallery.recent')} meta={item ? String(item.assetCount) : undefined}
              onPress={() => { setAlbum(item); setChoosing(false); }} />} />
        ) : (
          <ListScreen testID="gallery-grid" data={assets} keyExtractor={(asset) => asset.id} numColumns={COLUMNS} pagination={pagination}
            onRefresh={() => void load('refresh')} onRetryRefresh={() => void load('refresh')}
            onEndReached={() => void load('append')} onRetryAppend={() => void load('append')}
            labels={{ empty: { kind: 'firstRun', title: t('publish.gallery.empty') }, errorActionLabel: t('action.retry'), retryLabel: t('action.retry'), endLabel: t('screen.list.end') }}
            renderItem={(asset) => {
              const order = picked.findIndex((item) => item.id === asset.id) + 1;
              return (
                <Pressable testID={`gallery-${asset.id}`} onPress={() => toggle(asset)} accessibilityRole="checkbox"
                  accessibilityLabel={asset.filename} accessibilityState={{ checked: order > 0 }} feedback="none" style={{ width: cell, height: cell }}>
                  <Image source={{ uri: asset.uri }} contentFit="cover" style={{ width: cell - 2, height: cell - 2 }} />
                  <View style={{ position: 'absolute', top: theme.space('space_1'), end: theme.space('space_1'), width: theme.space('space_6'), height: theme.space('space_6'),
                    borderRadius: theme.radius('radius_full'), alignItems: 'center', justifyContent: 'center', borderWidth: theme.borderWidth('border_width_brutal'),
                    borderColor: theme.color['text-on-fill'].value, backgroundColor: order > 0 ? theme.color['action-accent'].value : 'transparent' }}>
                    {order > 0 ? <Text role="caption" emphasis="strong" colorToken="text-on-accent">{String(order)}</Text> : null}
                  </View>
                </Pressable>
              );
            }} />
        )}
      </Screen>
    </Modal>
  );
}
