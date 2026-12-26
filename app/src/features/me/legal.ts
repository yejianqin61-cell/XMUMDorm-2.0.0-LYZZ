/**
 * 法务与关于文本（`M-18`/`M-19`/`M-20`）—— **内置（bundled）**
 *
 * ## 为什么是内置而不是远端
 * 页面清单对 `M-19`/`M-20` 的端点写的是"**无**（静态；**离线可读**）"，而"离线可读"是
 * **商店红线**（隐私政策 URL 必须可无错加载）。所以正文随包内置，⛔ 不依赖网络。
 *
 * 正文在 `shared/constants/legalText.js`，与网页共用一份（issue 216）。
 *
 * ## 为什么交给 `StaticPage` 时算"远端来源"
 * `StaticPage` 对非 `remote` 来源会挂"这不是最新的"提示（宪法 10.6）——那对**权威内置文本**
 * 是误导。所以页面把内置正文当作 `fetchRemote` 的返回值（它永远是本地即时可得、永不失败），
 * 语义上 = "这段文字就是权威版本，不需要网络"。⛔ 不是伪造来源：它确实不需要回落。
 */

import type { Locale } from '@/i18n';
import { legalMarkdown } from '../../../../shared/constants/legalText';

export type LegalDocId = 'privacy' | 'terms';

export type LegalDoc = {
  id: LegalDocId;
  titleKey: 'me.legal.privacy' | 'me.legal.terms';
  route: string;
};

/** 两份法务文档（`M-19` / `M-20`） */
export const LEGAL_DOCS: readonly LegalDoc[] = [
  { id: 'privacy', titleKey: 'me.legal.privacy', route: '/me/legal/privacy' },
  { id: 'terms', titleKey: 'me.legal.terms', route: '/me/legal/terms' },
];

/** 取某份文档在某语言下的正文（⛔ 永远不返回空串：空白的法务页等于没有法务页） */
export function legalDocText(docId: LegalDocId, locale: Locale): string {
  return legalMarkdown(docId, locale);
}

/** 三份文档 × 两种语言都非空（用例直接断言这一条） */
export function assertLegalDocsComplete(): void {
  for (const doc of LEGAL_DOCS) {
    for (const locale of ['zh', 'en'] as const) {
      if (legalDocText(doc.id, locale).trim().length === 0) {
        throw new Error(`法务文本缺失：${doc.id}/${locale}`);
      }
    }
  }
}
