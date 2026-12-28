/** 把屏幕上的文字图存进相册，或交给系统分享。 */
import * as Sharing from 'expo-sharing';
import { captureRef } from 'react-native-view-shot';

import { createAlbumWriter } from '@/shared/mediaLibrary';
import type { PosterView } from './WallPoster';

const capture = (view: PosterView) => captureRef(view, { format: 'png', quality: 1, result: 'tmpfile' });
const fileUri = (path: string) => (path.startsWith('file://') ? path : `file://${path}`);

export async function savePosters(views: readonly (PosterView | null)[]): Promise<'saved' | 'denied'> {
  const writer = createAlbumWriter();
  let permission = await writer.getWritePermission();
  if (!permission.granted && permission.canAskAgain) permission = await writer.requestWritePermission();
  if (!permission.granted) return 'denied';
  for (const view of views) {
    if (view) await writer.writeImage(fileUri(await capture(view)));
  }
  return 'saved';
}

/** 系统分享一次只收一个文件，多页时分享第一页 */
export async function sharePoster(view: PosterView): Promise<void> {
  await Sharing.shareAsync(fileUri(await capture(view)), { mimeType: 'image/png', UTI: 'public.png' });
}
