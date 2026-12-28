/** 从相册挑图（系统多选器：一次选多张，不申请任何权限）。iOS 走应用内图库，见 `useGallery.ios.tsx`。 */
import * as ImagePicker from 'expo-image-picker';
import type { PublishImage } from './images';

const EXTENSIONS: Record<string, string> = { 'image/jpeg': 'jpeg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif' };
export const MAX_IMAGE_BYTES = 8 * 1024 * 1024;

export type Picked = { images: PublishImage[]; rejected: number };

export async function pickImages(limit: number): Promise<Picked> {
  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['images'], allowsMultipleSelection: true, selectionLimit: limit, orderedSelection: true, quality: 0.8,
  });
  const assets = result.canceled ? [] : result.assets.slice(0, limit);
  const images = assets.flatMap((asset, index): PublishImage[] => {
    const extension = asset.mimeType ? EXTENSIONS[asset.mimeType] : undefined;
    if (!asset.uri || !asset.mimeType || !extension || !asset.fileSize || asset.fileSize > MAX_IMAGE_BYTES) return [];
    return [{ uri: asset.uri, name: `upload-${Date.now()}-${index}.${extension}`, type: asset.mimeType, size: asset.fileSize }];
  });
  return { images, rejected: assets.length - images.length };
}
