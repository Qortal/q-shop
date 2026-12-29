/**
 * What is published, sent or stored must be the same in every language. Run
 *
 *   QSHOP_MARK_TEXTS=1 npm test
 *
 * and every text that goes through the translation (i18n/i18n.ts) ends in a
 * mark nobody sees and Testing Library trims away; the qortalRequest mock
 * then refuses any write that carries it. An ordinary run marks nothing.
 */
import { setTexts, type Texts } from '../i18n/i18n';
// @ts-expect-error a plain script, without types
import { collect } from '../../scripts/texts.mjs';

export const MARK = '\uFEFF';
const marking = process.env.QSHOP_MARK_TEXTS === '1';
let texts: Texts | null = null;

export function markTexts(): void {
  if (!marking) return;
  texts ??= Object.fromEntries(
    Object.entries((collect() as { texts: Record<string, { one?: string }> }).texts).map(([key, { one }]) => {
      const plain = key.split(' ## ')[0];
      return [key, one === undefined ? plain + MARK : { one: one + MARK, other: plain + MARK }];
    })
  );
  setTexts('en', texts);
}

/** The first text with the mark in what a write would send (also inside base64), or null. */
export function findMark(value: unknown): string | null {
  if (!marking) return null;
  if (typeof value === 'string') {
    if (value.includes(MARK)) return value.slice(0, 300);
    if (value.length < 8 || !/^[A-Za-z0-9+/]+={0,2}$/.test(value)) return null;
    const decoded = Buffer.from(value, 'base64').toString('utf8');
    return decoded.includes(MARK) ? decoded.slice(0, 300) : null;
  }
  if (!value || typeof value !== 'object') return null;
  for (const item of Object.values(value)) {
    const found = findMark(item);
    if (found) return found;
  }
  return null;
}
