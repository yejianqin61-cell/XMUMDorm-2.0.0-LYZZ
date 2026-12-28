/**
 * LS-008 · npm overrides 不得把 `@expo/cli` 的 ws 压出它声明的版本范围
 *
 * 事故：2026-12-04 为修 ws 7.5.13 的漏洞，在 app/package.json 加了顶层覆盖
 * `"ws": "^7.5.14"`，把 `@expo/cli`（声明 `ws ^8.x`）也压成了 7.5.14 →
 * Expo CLI 用 ws 8 才有的 `WebSocketServer`，release 打包报
 * `WebSocketServer is not a constructor`，main 从 12-04 起打不出 APK。
 *
 * 守护：读 `@expo/cli` 实际解析到的 ws 版本，必须落在它自己 package.json 声明的范围内；
 * 同时 RN / metro 一侧的 ws 7 副本不得低于 7.5.14（漏洞修复版本）。
 * 依据：docs/lessons/教训登记册.md LS-008；docs/engineering/依赖overrides维护清单.md。
 */
import * as fs from 'fs';
import * as path from 'path';

const APP_ROOT = path.resolve(__dirname, '..', '..');

/** 最小版本比较：只认 x.y.z；不为一个测试引入 @types/semver（依赖准入）。 */
function parse(v: string): [number, number, number] {
  const m = /^(\d+)\.(\d+)\.(\d+)/.exec(v);
  if (!m) throw new Error(`无法解析版本号：${v}`);
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}
function gte(a: string, b: string): boolean {
  const x = parse(a);
  const y = parse(b);
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i];
  return true;
}
/** 只支持 `^x.y.z`（x ≥ 1）；其他写法直接判不满足，逼人来改这里而不是静默通过。 */
function satisfiesCaret(version: string, range: string): boolean {
  const m = /^\^(\d+\.\d+\.\d+)$/.exec(range.trim());
  if (!m) return false;
  return parse(version)[0] === parse(m[1])[0] && parse(m[1])[0] >= 1 && gte(version, m[1]);
}

function pkgDir(name: string, from: string): string {
  return path.dirname(require.resolve(`${name}/package.json`, { paths: [from] }));
}

function readPkg(dir: string): { version: string; dependencies?: Record<string, string> } {
  return JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
}

describe('LS-008 · @expo/cli 的 ws 版本', () => {
  const expoDir = pkgDir('expo', APP_ROOT);
  const cliDir = pkgDir('@expo/cli', expoDir);
  const cli = readPkg(cliDir);

  it('app/package.json 不再有顶层 ws 覆盖', () => {
    const appPkg = JSON.parse(fs.readFileSync(path.join(APP_ROOT, 'package.json'), 'utf8'));
    expect(appPkg.overrides?.ws).toBeUndefined();
  });

  it('@expo/cli 解析到的 ws 满足它自己声明的范围', () => {
    const declared = cli.dependencies?.ws;
    expect(declared).toBeDefined();
    const resolved = readPkg(pkgDir('ws', cliDir)).version;
    expect(satisfiesCaret(resolved, declared as string)).toBe(true);
  });

  it('RN 一侧的 ws 7 副本不低于漏洞修复版本 7.5.14', () => {
    const rnDir = pkgDir('react-native', APP_ROOT);
    const devMiddlewareDir = pkgDir('@react-native/dev-middleware', rnDir);
    for (const dir of [rnDir, devMiddlewareDir]) {
      const resolved = readPkg(pkgDir('ws', dir)).version;
      if (parse(resolved)[0] === 7) {
        expect(gte(resolved, '7.5.14')).toBe(true);
      }
    }
  });
});
