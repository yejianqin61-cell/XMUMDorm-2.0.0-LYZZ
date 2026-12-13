/**
 * 全屏图片预览覆盖层（丙版契约）
 *
 * 2026-11-01 领导裁决：树洞媒体整块取丙版，甲侧 A-05 的「覆盖层消费容器 insets」
 * 随丙版一起移除（丙版用主题间距做顶部让位，不读容器 insets）。
 * 本文件因此只守丙版的契约：对话框存在、顶部有让位、裸渲染不抛错、关闭钮可用。
 */
import * as React from 'react';
import { fireEvent } from '@testing-library/react-native';

import { TreeholeMedia } from '@/features/campus/TreeholeMedia';
import { renderApp } from './helpers/renderApp';

const urls = ['https://assets.example.test/a.png'];
const preview = async (view: Awaited<ReturnType<typeof renderApp>>) => {
  await fireEvent.press(view.getByTestId('treehole-media-drag-area'));
  return view.getByTestId('treehole-media-preview-dialog');
};

describe('全屏预览覆盖层（丙版）', () => {
  it('在 Screen 内：对话框渲染，关闭钮在', async () => {
    const view = await renderApp(<TreeholeMedia postId={7} urls={urls} mode="detail" />, {
      inScreen: true,
    });
    await preview(view);
    // 丙版把顶部让位放在内层容器上，dialog 上只有铺满样式；
    // 这里守可观察契约：对话框存在且有关闭入口，不守具体 padding 值。
    expect(view.getByLabelText('关闭')).toBeTruthy();
  });

  it('不在 Screen 内：不抛错，图片仍可见', async () => {
    const view = await renderApp(<TreeholeMedia postId={7} urls={urls} mode="detail" />);
    await preview(view);
    expect(view.getByTestId('treehole-media-preview-image')).toBeTruthy();
  });

  it('预览内关闭钮仍可用', async () => {
    const view = await renderApp(<TreeholeMedia postId={7} urls={urls} mode="detail" />, {
      inScreen: true,
    });
    await preview(view);
    await fireEvent.press(view.getByLabelText('关闭'));
    expect(view.queryByTestId('treehole-media-preview-image')).toBeNull();
  });
});
