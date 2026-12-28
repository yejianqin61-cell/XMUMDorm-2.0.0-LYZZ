/** issue 183：新窗口留不留在 App 里；AC 视口脚本。 */
import { newWindowAction } from '@/features/tools/schoolNavigation';
import { buildViewportScript } from '@/features/tools/injectedScripts';

it.each([
  ['https://ac.xmu.edu.my/report', 'same'],
  ['https://sso.xmu.edu.my/login', 'same'],
  ['https://xmu.edu.my/', 'same'],
  ['https://evil-xmu.edu.my/', 'external'],
  ['https://xmu.edu.my.evil.com/', 'external'],
  ['about:blank', 'ignore'],
  ['javascript:alert(1)', 'ignore'],
  ['', 'ignore'],
])('新窗口 %s → %s', (url, action) => {
  expect(newWindowAction(url)).toBe(action);
});

describe('AC 视口脚本', () => {
  const run = (hasMeta: boolean, width: number) => {
    const appended: { name?: string; content?: string }[] = [];
    const document = {
      head: { appendChild: (node: object) => appended.push(node) },
      querySelector: () => (hasMeta ? {} : null),
      querySelectorAll: () => (width ? [{ getBoundingClientRect: () => ({ width }) }] : []),
      createElement: () => ({}),
    };
    new Function('document', buildViewportScript())(document);
    return appended;
  };

  it('按最宽元素定视口，夹在 420…1200', () => {
    expect(run(false, 700)[0]?.content).toContain('width=716,');
    expect(run(false, 100)[0]?.content).toContain('width=420,');
    expect(run(false, 3000)[0]?.content).toContain('width=1200,');
    expect(run(false, 0)[0]?.content).toContain('width=980,');
  });

  it('页面自带 viewport 就不动', () => {
    expect(run(true, 700)).toHaveLength(0);
  });
});
