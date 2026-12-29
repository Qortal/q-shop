/**
 * What is published, sent or stored must be the same in every language. Run
 *
 *   npm run test:marked
 *
 * and every text that goes through the translation (i18n/i18n.ts) ends in a
 * mark nobody sees; the qortalRequest mock then refuses any write that
 * carries it. An ordinary run marks nothing.
 */
import { expect } from 'vitest';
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

/** Lists and plain objects are looked into; elements, class instances and mocks are left as they are. */
const isPlain = (value: unknown): value is object =>
  !!value && typeof value === 'object' && (Array.isArray(value) || Object.getPrototypeOf(value) === Object.prototype);

function holdsMark(value: unknown, seen = new Set<object>()): boolean {
  if (typeof value === 'string') return value.includes(MARK);
  if (!isPlain(value) || seen.has(value)) return false;
  seen.add(value);
  return Object.values(value).some((item) => holdsMark(item, seen));
}

/** A value without the marks; the very same value when it has none. */
function unmarked(value: unknown, seen = new Map<object, unknown>()): unknown {
  if (typeof value === 'string') return value.replaceAll(MARK, '');
  if (!isPlain(value)) return value;
  if (seen.has(value)) return seen.get(value);
  if (!holdsMark(value)) return value;
  const out: Record<string, unknown> | unknown[] = Array.isArray(value) ? [] : {};
  seen.set(value, out);
  for (const [key, item] of Object.entries(value)) (out as Record<string, unknown>)[key] = unmarked(item, seen);
  return out;
}

/** What the marked run's tests compare with (vitest.marked.config.ts). */
export const unmarkedExpect = Object.assign((value: unknown, message?: string) => expect(unmarked(value), message), expect) as typeof expect;

if (marking) {
  const words = (text: string | null) => (text ?? '').replaceAll(MARK, '').replace(/\s+/g, ' ').trim();
  expect.extend({
    toHaveTextContent(node: Element, wanted: string | RegExp) {
      const text = words(node.textContent);
      const pass = wanted instanceof RegExp ? wanted.test(text) : text.includes(String(wanted));
      return { pass, message: () => `the text is ${JSON.stringify(text)}, asked for ${String(wanted)}` };
    },
    toHaveValue(node: HTMLInputElement, wanted: unknown) {
      const value = node.type === 'number' ? (node.value === '' ? null : Number(node.value)) : words(node.value);
      return { pass: this.equals(value, typeof wanted === 'string' ? words(wanted) : wanted), message: () => `the value is ${JSON.stringify(value)}, asked for ${String(wanted)}` };
    },
    toHaveAttribute(node: Element, name: string, ...wanted: unknown[]) {
      const value = node.hasAttribute(name) ? node.getAttribute(name)!.replaceAll(MARK, '') : null;
      return { pass: value !== null && (!wanted.length || this.equals(value, wanted[0])), message: () => `${name} is ${JSON.stringify(value)}, asked for ${String(wanted[0])}` };
    },
  });
}
