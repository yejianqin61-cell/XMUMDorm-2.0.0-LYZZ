/** 选图入口。安卓和其它平台直接开系统多选器，没有自己的界面。 */
import type * as React from 'react';
import { pickImages, type Picked } from './pickImages';

export function useGallery(): { open: (limit: number) => Promise<Picked>; node: React.ReactNode } {
  return { open: pickImages, node: null };
}
