/**
 * P0-05 · 底栏导航壳 —— 自动化用例（TC-P0-05-1A … 8A）
 *
 * 设计取舍：**原生 Tabs 在 Jest 里跑不起来**（需要原生模块），所以这里验的是
 * 「配置 + 语义」这层 —— 而"点了不切页"恰恰是**纯逻辑**：
 *   `resolveTabPress('publish')` 必须返回 `switchTab: false`。
 * 真机行为（Android `disabled` 是否拒绝选中、`Label hidden` 是否只作用于中央发布格）
 * 见 P0-05 §4.8 的 6 条清单。
 *
 * 依据：App 设计宪法 4.1 / 4.3 / 4.9 · 骨架规范 §2 / §3。
 */
import * as fs from 'fs';
import * as path from 'path';

import { readCode } from './helpers/sourceScan';

import {
  MAX_TAB_SLOTS,
  PUBLISH_CENTER_ROUTE,
  TAB_DEFINITIONS,
  getTabByPath,
} from '@/features/navigation/tabConfig';
import {
  INITIAL_PUBLISH_CENTER_STATE,
  closePublishCenter,
  requestOpenPublishCenter,
} from '@/features/navigation/publishCenterGate';

const SRC_ROOT = path.resolve(__dirname, '..');
const APP_DIR = path.join(SRC_ROOT, 'app');

function walkSource(dir: string, out: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === '__tests__') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkSource(full, out);
    } else if (/\.(ts|tsx|js|jsx)$/.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

const readSrc = (rel: string): string => fs.readFileSync(path.join(SRC_ROOT, rel), 'utf8');

describe('P0-05 四格底栏导航壳', () => {
  describe('TC-P0-05-1A · 四格构成', () => {
    it('恰好 4 格：广场 / 工具 / 消息 / 我的（发布不占格）', () => {
      expect(TAB_DEFINITIONS.map((t) => t.key)).toEqual(['square', 'tools', 'mailbox', 'me']);
      expect(TAB_DEFINITIONS.length).toBeLessThanOrEqual(MAX_TAB_SLOTS);
    });

    it('route / path 唯一（否则深链与 Trigger 名会撞车）', () => {
      expect(new Set(TAB_DEFINITIONS.map((t) => t.route)).size).toBe(4);
      expect(new Set(TAB_DEFINITIONS.map((t) => t.path)).size).toBe(4);
    });
  });

  describe('TC-P0-05-2A · 只有图标、读屏有名', () => {
    it('每格有线框与实心两张图，且有读屏词条', () => {
      for (const tab of TAB_DEFINITIONS) {
        expect(tab.icon.default).toBeDefined();
        expect(tab.icon.selected).toBeDefined();
        expect(tab.a11yLabelKey).toBe(tab.titleKey);
      }
    });

    it('原生底栏不画字、不画选中胶囊，但保留文字给读屏', () => {
      const bar = readSrc(path.join('features', 'navigation', 'nativeTabs.tsx'));
      expect(bar).toContain('labelVisibilityMode="unlabeled"');
      expect(bar).toContain('disableIndicator');
      expect(bar).toContain('<NativeTabs.Trigger.Label>');
    });
  });

  describe('TC-P0-05-7A · 重复点击不叠加（4.4.4）', () => {
    it('第一次请求应打开', () => {
      const { next, shouldOpen } = requestOpenPublishCenter(INITIAL_PUBLISH_CENTER_STATE, {
        tab: '/',
      });
      expect(shouldOpen).toBe(true);
      expect(next.open).toBe(true);
      expect(next.openedFrom?.tab).toBe('/');
    });

    it('已打开时再点 → shouldOpen=false 且状态**引用不变**（无副作用）', () => {
      const first = requestOpenPublishCenter(INITIAL_PUBLISH_CENTER_STATE, { tab: '/tools' }).next;
      const second = requestOpenPublishCenter(first, { tab: '/me' });
      expect(second.shouldOpen).toBe(false);
      expect(second.next).toBe(first);
    });

    it('关闭后回到**进入前**的一级位置与滚动量（4.9.2-②）', () => {
      const opened = requestOpenPublishCenter(INITIAL_PUBLISH_CENTER_STATE, {
        tab: '/',
        secondary: 'wall',
        scrollOffset: 320,
      }).next;
      const closed = closePublishCenter(opened);
      expect(closed.restoreTo).toEqual({ tab: '/', secondary: 'wall', scrollOffset: 320 });
      expect(closed.next).toEqual(INITIAL_PUBLISH_CENTER_STATE);
    });

    it('未打开时关闭是空操作（不产生假状态）', () => {
      const closed = closePublishCenter(INITIAL_PUBLISH_CENTER_STATE);
      expect(closed.restoreTo).toBeNull();
      expect(closed.next.open).toBe(false);
    });
  });

  describe('TC-P0-05-8A · 源码扫描：原生容器纪律与唯一安全区 Provider', () => {
    const files = walkSource(SRC_ROOT);

    it('⛔ 0 处自绘 Tab 栏（4.3）', () => {
      const banned = [
        /createBottomTabNavigator/,
        /createMaterialTopTabNavigator/,
        /tabBarStyle\s*:/,
        /tabBarComponent\s*:/,
      ];
      const hits = files.filter((f) => {
        const content = fs.readFileSync(f, 'utf8');
        return banned.some((re) => re.test(content));
      });
      expect(hits.map((f) => path.relative(SRC_ROOT, f))).toEqual([]);
    });

    it('底栏用原生容器（unstable-native-tabs），且只有一处渲染它', () => {
      const hits = files.filter((f) =>
        /expo-router\/unstable-native-tabs/.test(fs.readFileSync(f, 'utf8'))
      );
      expect(hits.map((f) => path.relative(SRC_ROOT, f))).toEqual([
        path.join('features', 'navigation', 'nativeTabs.tsx'),
      ]);
    });

    it('SafeAreaProvider **恰好 1 处**，且在根布局（宪法 17.1-S4）', () => {
      const hits = files.filter((f) => /<SafeAreaProvider/.test(fs.readFileSync(f, 'utf8')));
      expect(hits.map((f) => path.relative(SRC_ROOT, f))).toEqual([
        path.join('app', '_layout.tsx'),
      ]);
    });

    it('根布局挂了主题 / 词条 / 图标 Provider，并设置状态栏样式', () => {
      const layout = readSrc(path.join('app', '_layout.tsx'));
      expect(layout).toContain('ThemeProvider');
      expect(layout).toContain('I18nProvider');
      expect(layout).toContain('LucideProvider');
      expect(layout).toContain('<StatusBar style=');
    });

    it('描边宽度只在根布局的 Provider 设一次（宪法 16.5-2：⛔ 调用点不得传给 Lucide 图标）', () => {
      // 只看"传值"（JSX prop / 对象字段赋值），类型声明 `strokeWidth?: number` 不算调用点
      const passing = /strokeWidth\s*[=:]\s*[^?\s]/;
      // ⚠️ 两类**误判**必须排除（P1-04 修复）：
      //   ① 注释里为了写明这条规则会提到该标识符 → 统一走 `readCode`（先剥注释）；
      //   ② `react-native-svg` 的 `strokeWidth` 是 **SVG 属性**（画线宽），
      //      与 Lucide 图标的描边 prop 是两回事 → 允许渲染 SVG 的文件使用它。
      const hits = files.filter((f) => {
        const code = readCode(f);
        if (!passing.test(code)) return false;
        if (/from ['"]react-native-svg['"]/.test(code)) return false;
        return true;
      });
      expect(hits.map((f) => path.relative(SRC_ROOT, f))).toEqual([
        path.join('app', '_layout.tsx'),
      ]);
    });

    it('Lucide 图标一律逐图标子路径导入（宪法 16.5-1：⛔ 禁 barrel）；仅 Provider 走包根', () => {
      const importRe = /from ['"](lucide-react-native[^'"]*)['"]/g;
      const bad: string[] = [];
      for (const file of files) {
        const content = fs.readFileSync(file, 'utf8');
        for (const match of content.matchAll(importRe)) {
          const specifier = match[1];
          const isIcon = /\/icons\//.test(specifier);
          const isProviderOnly =
            specifier === 'lucide-react-native' && /LucideProvider/.test(content);
          if (!isIcon && !isProviderOnly) {
            bad.push(`${path.relative(SRC_ROOT, file)} → ${specifier}`);
          }
        }
      }
      expect(bad).toEqual([]);
    });

    it('深链 /publish 只做重定向（防深链进死路由）', () => {
      const placeholder = readSrc(path.join('app', 'publish', 'index.tsx'));
      expect(placeholder).toContain('<Redirect');
      expect(placeholder).not.toContain('Screen');
    });

    it('发布中心的真实路由存在', () => {
      expect(PUBLISH_CENTER_ROUTE).toBe('/publish-center');
      expect(fs.existsSync(path.join(APP_DIR, 'publish-center.tsx'))).toBe(true);
    });

    it('四个目的地屏 + 发布中心都有路由文件', () => {
      for (const rel of ['(tabs)/index.tsx', '(tabs)/tools.tsx', '(tabs)/mailbox.tsx', '(tabs)/me.tsx', 'publish-center.tsx']) {
        expect(fs.existsSync(path.join(APP_DIR, rel))).toBe(true);
      }
      expect(fs.existsSync(path.join(APP_DIR, '(tabs)', 'campus.tsx'))).toBe(false);
      expect(fs.existsSync(path.join(APP_DIR, 'mailbox.tsx'))).toBe(false);
    });

    it('消息与广场深链能映射回对应一级格（栈底校正用，4.4.1）', () => {
      expect(getTabByPath('/')?.key).toBe('square');
      expect(getTabByPath('/tools')?.key).toBe('tools');
      expect(getTabByPath('/mailbox')?.key).toBe('mailbox');
      expect(getTabByPath('/campus')?.key).toBe('square');
      expect(getTabByPath('/nowhere')).toBeUndefined();
    });
  });

  describe('尺子 minTarget 的镜像断言（P0-02/P0-03 的缺口在此闭合）', () => {
    const files = walkSource(SRC_ROOT);

    it("页面已真的消费自有 UI 组件（`components/ui/` 引用 ≥1）", () => {
      const hits = files.filter((f) => fs.readFileSync(f, 'utf8').includes('components/ui/'));
      expect(hits.length).toBeGreaterThanOrEqual(1);
    });

    it("界面已真的调用 t('key')（≥1）", () => {
      const hits = files.filter((f) =>
        /(?<![\w.])t\(\s*['"]/.test(fs.readFileSync(f, 'utf8'))
      );
      expect(hits.length).toBeGreaterThanOrEqual(1);
    });
  });
});
