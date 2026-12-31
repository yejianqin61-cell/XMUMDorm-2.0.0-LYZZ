/** iOS 专用组件：系统弹窗、系统菜单、玻璃按钮，以及三端隔离的守卫。 */
import * as fs from 'fs';
import * as path from 'path';
import * as React from 'react';
import { ActionSheetIOS, Alert, StyleSheet } from 'react-native';
import { act, fireEvent, render, screen } from '@testing-library/react-native';

import { ActionSheet } from '@/components/ui/ActionSheet';
import { AlertDialog } from '@/components/ui/AlertDialog';
import { Button } from '@/components/ui/Button';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { ThemeProvider } from '@/design-system/theme';
import { TabBarInset, TabBarScope, useTabBar } from '@/features/navigation/tabBarState.ios';

let mockGlass = true;
jest.mock('expo-glass-effect', () => {
  const { View } = require('react-native');
  const { createElement } = require('react');
  return {
    GlassView: (props: object) => createElement(View, { ...props, testID: 'glass' }),
    isGlassEffectAPIAvailable: () => mockGlass,
    isLiquidGlassAvailable: () => mockGlass,
  };
});

const themed = (node: React.ReactElement) => <ThemeProvider source="light">{node}</ThemeProvider>;
beforeEach(() => { mockGlass = true; });

describe('按钮', () => {
  it('主按钮用玻璃并能点；提交中不能再点', async () => {
    const onPress = jest.fn();
    const view = await render(themed(<Button testID="b" label="保存" onPress={onPress} />));
    expect(screen.getByTestId('glass').props.tintColor).toBeTruthy();
    await fireEvent.press(screen.getByTestId('b'));
    await view.rerender(themed(<Button testID="b" label="保存" onPress={onPress} loading />));
    await fireEvent.press(screen.getByTestId('b'));
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('旧系统和停用态不画玻璃', async () => {
    const view = await render(themed(<Button label="保存" disabled />));
    expect(screen.queryByTestId('glass')).toBeNull();
    mockGlass = false;
    await view.rerender(themed(<Button label="保存" />));
    expect(screen.queryByTestId('glass')).toBeNull();
    expect(screen.getByText('保存')).toBeTruthy();
  });

  it('玻璃胶囊和分段格子不靠 flexGrow 撑开（真机上会被拉成一长条）', async () => {
    await render(themed(<Button label="去签到" />));
    expect(StyleSheet.flatten(screen.getByTestId('glass').props.style).flexGrow).toBeUndefined();
    await render(themed(<SegmentedControl value="a" options={[{ value: 'a', label: '日' }]} />));
    expect(StyleSheet.flatten(screen.getByTestId('glass').props.style).flexGrow).toBeUndefined();
  });

  it('无底的文字按钮不会被撑宽', async () => {
    await render(themed(<Button testID="b" variant="link" label="跳过" />));
    expect(screen.queryByTestId('glass')).toBeNull();
    expect(StyleSheet.flatten(screen.getByTestId('b').props.style).flexGrow).toBeUndefined();
  });

  it('分段控件只有选中项是玻璃，点另一项会切换', async () => {
    const onChange = jest.fn();
    await render(themed(<SegmentedControl testID="s" value="a" onChange={onChange} options={[{ value: 'a', label: '日' }, { value: 'b', label: '周' }]} />));
    expect(screen.getAllByTestId('glass')).toHaveLength(1);
    await fireEvent.press(screen.getByTestId('s-b'));
    expect(onChange).toHaveBeenCalledWith('b');
  });
});

describe('系统弹窗', () => {
  const base = { title: '删除', confirmLabel: '删除', cancelLabel: '取消' };

  it('打开时弹一次，确认与取消各走各的回调', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    const onConfirm = jest.fn();
    const onCancel = jest.fn();
    const view = await render(themed(<AlertDialog {...base} visible={false} onConfirm={onConfirm} onCancel={onCancel} />));
    expect(alert).not.toHaveBeenCalled();
    await view.rerender(themed(<AlertDialog {...base} variant="danger" visible onConfirm={onConfirm} onCancel={onCancel} />));
    await view.rerender(themed(<AlertDialog {...base} variant="danger" visible onConfirm={onConfirm} onCancel={onCancel} />));
    expect(alert).toHaveBeenCalledTimes(1);
    const buttons = alert.mock.calls[0][2]!;
    expect(buttons.map((button) => button.style)).toEqual(['cancel', 'destructive']);
    buttons[0].onPress?.();
    expect([onCancel.mock.calls.length, onConfirm.mock.calls.length]).toEqual([1, 0]);
    buttons[1].onPress?.();
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it('要求逐字输入时，输错会再问，输对才放行', async () => {
    const prompt = jest.spyOn(Alert, 'prompt').mockImplementation(() => undefined);
    const onConfirm = jest.fn();
    await render(themed(<AlertDialog {...base} visible requireTypedConfirmation="奶龙" onConfirm={onConfirm} onCancel={jest.fn()} />));
    const submit = (call: number, text: string) => (prompt.mock.calls[call][2] as { onPress: (value: string) => void }[])[1].onPress(text);
    await act(async () => submit(0, '奶豆'));
    expect(onConfirm).not.toHaveBeenCalled();
    expect(prompt).toHaveBeenCalledTimes(2);
    await act(async () => submit(1, '奶龙'));
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it('动作菜单按序号回到正确的动作，最后一项是取消', async () => {
    const show = jest.spyOn(ActionSheetIOS, 'showActionSheetWithOptions').mockImplementation(() => undefined);
    const onSelect = jest.fn();
    const onCancel = jest.fn();
    await render(themed(<ActionSheet visible cancelLabel="取消" onSelect={onSelect} onCancel={onCancel}
      actions={[{ key: 'share', label: '分享' }, { key: 'block', label: '屏蔽', danger: true }]} />));
    const [options, callback] = show.mock.calls[0];
    expect(options).toMatchObject({ options: ['分享', '屏蔽', '取消'], cancelButtonIndex: 2, destructiveButtonIndex: [1] });
    callback(1);
    expect(onSelect).toHaveBeenCalledWith('block');
    callback(2);
    expect(onCancel).toHaveBeenCalledTimes(1);
  });
});

it('底栏让位 = 安全区 + 系统底栏高度；不在底栏里的页面不让位', async () => {
  const seen: number[] = [];
  const Probe = () => { seen.push(useTabBar().clearance); return null; };
  await render(<><Probe /><TabBarScope.Provider value><TabBarInset.Provider value={34}><Probe /></TabBarInset.Provider></TabBarScope.Provider></>);
  expect(seen).toEqual([0, 83]);
});

describe('三端隔离', () => {
  const SRC = path.resolve(__dirname, '../..');
  const walk = (dir: string): string[] => fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.name === '__tests__' ? [] : entry.isDirectory() ? walk(path.join(dir, entry.name)) : [path.join(dir, entry.name)]);
  const files = walk(SRC);
  const ios = files.filter((file) => /\.ios\.tsx?$/.test(file));

  it('共用和安卓文件不引用 iOS 文件，也不引用玻璃包', () => {
    const leaked = files.filter((file) => !ios.includes(file) && /\.tsx?$/.test(file)
      && /from '(?:[^']*\.ios|expo-glass-effect|expo-router\/native-tabs)'/.test(fs.readFileSync(file, 'utf8')));
    expect(leaked).toEqual([]);
  });

  it('iOS 版覆盖了安卓版被别处用到的全部导出', () => {
    const names = (file: string) => [...fs.readFileSync(file, 'utf8').matchAll(/^export (?:const|function) (\w+)/gm)].map((match) => match[1]);
    // 只有安卓的悬浮胶囊自己用到这三个
    const androidOnly = ['CAPSULE_HEIGHT', 'CAPSULE_GAP', 'setTabBarState'];
    const missing = ios.flatMap((file) => {
      const twin = file.replace('.ios.', '.');
      if (!fs.existsSync(twin)) return [];
      const own = names(file);
      return names(twin).filter((name) => !own.includes(name) && !androidOnly.includes(name)).map((name) => `${path.basename(file)}: ${name}`);
    });
    expect(missing).toEqual([]);
  });
});
