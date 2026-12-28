/**
 * P2D-02 · 安全区 10 条清单（甲域）—— 自动化用例
 *
 * 依据：[骨架规范 §6.5](../../../docs/design/authority/App页面骨架与布局规范.md) 与宪法第 17 条（八条铁律）。
 * 台账文档：[甲-安全区10条清单.md](../../../docs/testing/app/甲-安全区10条清单.md)。
 *
 * ## 本用例只测**能机器验证**的那 5 条
 * 第 3/5/9/10 条依赖真机（滚动到最后一项、横屏、系统最大字号、机型矩阵），
 * ⛔ 不用"源码里有这行"冒充"真机上看过" —— 它们在台账里如实标 `⚠️ 静态` / `❌ 未验`。
 * 第 6 条是**真缺陷**（代码里没有任何大屏断点）→ 用例把它**钉成当前事实**，修好时用例会提醒改台账。
 */

import * as fs from 'fs';
import * as path from 'path';

import { stripComments } from './helpers/sourceScan';

const SRC_ROOT = path.resolve(__dirname, '..');
const APP_DIR = path.join(SRC_ROOT, 'app');
const UI_DIR = path.join(SRC_ROOT, 'components', 'ui');

const read = (rel: string): string => fs.readFileSync(path.join(SRC_ROOT, rel), 'utf8');
const readApp = (rel: string): string => fs.readFileSync(path.join(APP_DIR, rel), 'utf8');
const readUi = (file: string): string => fs.readFileSync(path.join(UI_DIR, file), 'utf8');

describe('P2D-02 安全区 10 条清单', () => {
  it('第 1 条 · 顶栏铺满顶边：`Screen` 是唯一 inset 消费者（页面里 0 处自算）', () => {
    const walk = (dir: string, out: string[] = []): string[] => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        if (entry.name === '__tests__') continue;
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full, out);
        else if (/\.tsx?$/.test(entry.name)) out.push(full);
      }
      return out;
    };
    const callers = walk(SRC_ROOT)
      .filter((file) => stripComments(fs.readFileSync(file, 'utf8')).includes('useSafeAreaInsets'))
      .map((file) => path.relative(SRC_ROOT, file))
      .sort();
    // 只允许两处：唯一容器 `Screen` 与根布局（S2）
    expect(callers).toEqual([
      path.join('app', '_layout.tsx'),
      path.join('components', 'ui', 'Screen.tsx'),
      // iOS 原生底栏不像安卓的导航器那样把安全区传进来，由布局自己取
      path.join('features', 'navigation', 'TabsLayout.ios.tsx'),
    ]);
  });

  it('第 2 条 · 底部留白归属唯一：`bottomMode:"tabbar"` 必须传 `tabBarHeight`（⛔ 不双倍）', () => {
    for (const file of ['index.tsx', 'tools.tsx', 'mailbox.tsx', 'me.tsx']) {
      const code = stripComments(readApp(path.join('(tabs)', file)));
      // `me.tsx` 是一行转发壳 → 跟到页面组合再断言（同 P2B-01 的处理）
      const forwarded = code.match(/from '@\/([^']+)'/);
      const screen = forwarded ? stripComments(read(`${forwarded[1]}.tsx`)) : code;
      if (!screen.includes('bottomMode="tabbar"')) continue;
      expect({ file, tabBarHeight: screen.includes('tabBarHeight') }).toEqual({ file, tabBarHeight: true });
    }
    // 悬浮胶囊盖在内容上：净空不由整屏留白，而由滚动容器垫在末尾（两处共用容器）
    for (const file of ['Screen.tsx', path.join('ListScreen.tsx')]) {
      expect(readUi(file)).toContain('useTabBarScroll');
    }
  });

  it('第 2 条 · 消息是一级 Tab：仍按 tabbar 模式，⛔ 不整屏重复留白', () => {
    const mailbox = stripComments(read(path.join('features', 'mailbox', 'MailboxScreen.tsx')));
    expect(mailbox).toContain('bottomMode="tabbar"');
    expect(mailbox).toContain('tabBarHeight={0}');
  });

  it('第 4 条 · 键盘：走容器显式计算（⛔ 不用 `KeyboardAvoidingView` 的隐式行为）', () => {
    const screen = stripComments(readUi('Screen.tsx'));
    expect(screen).not.toContain('KeyboardAvoidingView');
    // 键盘高度来自上下文（S6 的唯一来源）
    expect(readUi('Screen.tsx')).toMatch(/keyboard/i);
  });

  it('第 7 条 · 覆盖层各自处理 insets：经 prop 拿，⛔ 不自己读安全区', () => {
    // ⚠️ 用**原始源码**断言，不用 `stripComments`：
    //    这两个文件的说明注释里就写着"insets 由根布局注入"，剥注释会把证据一起剥掉
    for (const file of ['ActionSheet.tsx', 'Toast.tsx']) {
      const raw = readUi(file);
      expect({ file, viaProp: raw.includes('bottomInset') }).toEqual({ file, viaProp: true });
      // 判据用 import（注释里不会出现完整 import 语句）
      expect({ file, ownImport: raw.includes("from 'react-native-safe-area-context'") }).toEqual({
        file,
        ownImport: false,
      });
    }
  });

  it('第 8 条 · 暗/亮状态栏图标跟主题（⛔ 不出现"暗色主题 + 黑字"）', () => {
    const layout = stripComments(readApp('_layout.tsx'));
    expect(layout).toContain('StatusBar');
    expect(layout).toMatch(/scheme === 'dark' \? 'light' : 'dark'/);
  });

  it('第 6 条 · 大屏（`sw≥600dp`）：窗口尺寸读取已登记，平板断点仍未验', () => {
    const walk = (dir: string, out: string[] = []): string[] => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        if (entry.name === '__tests__') continue;
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full, out);
        else if (/\.tsx?$/.test(entry.name)) out.push(full);
      }
      return out;
    };
    const windowReaders = walk(SRC_ROOT)
      .filter((file) => /useWindowDimensions|Dimensions\.get/.test(fs.readFileSync(file, 'utf8')))
      .map((file) => path.relative(SRC_ROOT, file))
      .sort();
    // ⚠️ 这是**事实登记**而不是"合格判定"：读宽度 ≠ 做了大屏布局。
    //    台账里第 6 条标 `❌ 未验`；若将来真的做了断点布局，这里会红，逼着同步改台账。
    expect(windowReaders).toEqual([
      path.join('components', 'ui', 'BannerSlot.tsx'),
      // 2026-10-18：O06 BottomSheet 读窗口**高度**算半屏高度，不参与宽度断点
      path.join('components', 'ui', 'BottomSheet.tsx'),
      // 第四轮：商品图全屏看图按窗口宽度分页（全屏弹层，不是大屏断点布局）
      path.join('components', 'ui', 'ImageViewer.tsx'),
      path.join('components', 'ui', 'Screen.tsx'),
      // LoginLayout 按窗口尺寸安排品牌画，不等于实现平板断点。
      path.join('features', 'auth', 'LoginLayout.tsx'),
      // 2026-10-31：树洞详情全屏看图器按窗口宽度分页/对齐（全屏弹层，不是大屏断点布局）
      path.join('features', 'campus', 'TreeholeMedia.tsx'),
      // 2026-11-09：阶段 2 文字海报按窗口宽度决定行宽 / 预览列数（不是平板断点布局）
      path.join('features', 'campus', 'WallFeed.tsx'),
      path.join('features', 'campus', 'WallPosterDetail.tsx'),
      path.join('features', 'campus', 'WallStylePicker.tsx'),
      // 2026-12-24：悬浮胶囊底栏按窗口宽度定胶囊宽（上限固定，不是平板断点）
      path.join('features', 'navigation', 'CapsuleTabBar.tsx'),
      // 2026-12-25：iOS 应用内图库按窗口宽度算四列格子
      path.join('features', 'publish', 'useGallery.ios.tsx'),
    ]);
  });

  it('第 9 条 · 静态：文本默认参与系统字号缩放（⛔ 没有全局关掉）', () => {
    const text = stripComments(readUi('Text.tsx'));
    expect(text).not.toContain('allowFontScaling={false}');
  });

  it('台账完整性：`甲-安全区10条清单.md` 正好 10 行结论，且每行都有结论标记', () => {
    const doc = fs.readFileSync(
      path.resolve(__dirname, '..', '..', '..', 'docs', 'testing', 'app', '甲-安全区10条清单.md'),
      'utf8'
    );
    const rows = doc
      .split('\n')
      .filter((line) => /^\|\s*\d+\s*\|/.test(line));
    expect(rows).toHaveLength(10);
    for (const row of rows) {
      expect(row).toMatch(/✅ 机器|⚠️ 静态|❌ 未验/);
    }
  });
});
