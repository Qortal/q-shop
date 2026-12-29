// The words people read, in their language. The English text is the key: t('Save') gives the text
// itself in English, and what src/i18n/locales/<language>.json has for it otherwise (English again
// where that has nothing). Pure, so everything that uses it can be tested on its own; language.ts
// says which language it is and loads it.
//
//   t('Hide {name}?', { name })          a text; what is in { } is filled in (checked by the compiler)
//   tn(n, '{n} video', '{n} videos')     with a number: every language has its own plurals
//   tc('verb', 'Order')                  a word that means two things in English: says which
//   msg('Save')                          marks a text kept in a constant, shown later with tr(text)
//   phrase('Hide {name}?', { name })     the same with what is filled in: kept in a store, shown with tp(phrase)
//   <T text="By <a>{name}</a>" … />      a text with parts of its own (T.tsx)
//
// Always a whole sentence, never one glued from parts: the order of words differs. Never for what is
// published or stored: that stays as it is, in every language. `node scripts/texts.mjs` lists the
// texts and says what a language lacks.

/** The names in { } of a text. */
export type VarsOf<S extends string> = S extends `${string}{${infer V}}${infer Rest}` ? V | VarsOf<Rest> : never;
type Given = string | number;
type Args<S extends string> = [VarsOf<S>] extends [never] ? [] : string extends S ? [vars?: Record<string, Given>] : [vars: Record<VarsOf<S>, Given>];
type More<S extends string> = [Exclude<VarsOf<S>, 'n'>] extends [never] ? [] : [vars: Record<Exclude<VarsOf<S>, 'n'>, Given>];

/** By the plural forms of the language (Intl.PluralRules): { one, few, many, other }. */
export type Plurals = Partial<Record<Intl.LDMLPluralRule, string>>;
export type Texts = Readonly<Record<string, string | Plurals>>;

/** Between a text and what it means (tc). */
export const CONTEXT = ' ## ';

let lang = 'en';
let texts: Texts = {};
let rules = new Intl.PluralRules('en');
let numbers = new Intl.NumberFormat('en');

/** The language in use: for dates and numbers too (`toLocaleDateString(locale())`). */
export const locale = (): string => lang;

/**
 * The page is laid out from left to right in Arabic too, and each text on it goes in the direction of
 * its first letter (index.css). One that begins with a name or a Latin word is marked as Arabic here,
 * and what is filled in stands apart from the words around it.
 */
let isRtl = false;
const RTL_MARK = '\u200F';
const marked = (text: string): string => (/^(?:<[^>]*>|[^\p{L}{])*\p{Script=Arabic}/u.test(text) ? text : RTL_MARK + text);
/** What is filled into a text, as it stands in it. */
export const filled = (v: Given): string => (isRtl && typeof v === 'string' ? `\u2068${v}\u2069` : String(v));

export function setTexts(language: string, dictionary: Texts = {}): void {
  lang = language;
  isRtl = language === 'ar';
  texts = isRtl
    ? Object.fromEntries(
        Object.entries(dictionary).map(([k, v]) => [k, typeof v === 'string' ? marked(v) : Object.fromEntries(Object.entries(v).map(([form, text]) => [form, marked(text)]))])
      )
    : dictionary;
  rules = new Intl.PluralRules(language);
  numbers = new Intl.NumberFormat(language);
}

const has = (key: string) => Object.prototype.hasOwnProperty.call(texts, key);

const fill = (text: string, vars?: Record<string, Given>): string =>
  vars ? text.replace(/\{(\w+)\}/g, (whole, name: string) => (Object.prototype.hasOwnProperty.call(vars, name) ? filled(vars[name]) : whole)) : text;

function find(key: string): string | undefined {
  if (!has(key)) return undefined;
  const v = texts[key];
  return typeof v === 'string' ? v || undefined : v.other;
}

/** A text in the language in use. A number goes in as it is: num() from format.ts writes it with its separators. */
export function t<const S extends string>(text: S, ...[vars]: Args<S>): string {
  return fill(find(text) ?? text, vars as Record<string, Given> | undefined);
}

/** A text that a constant holds (marked there with msg): only known while the app runs. One with a meaning has it as in the files: msg('Like ## verb'). */
export function tr(text: string): string {
  const at = text.indexOf(CONTEXT);
  return find(text) ?? (at < 0 ? text : (find(text.slice(0, at)) ?? text.slice(0, at)));
}

/** Marks a text that is shown later (tr): the list of texts needs to know it. */
export const msg = <const S extends string>(text: S): S => text;

/**
 * A text that is kept (in a store, on this device) and may be shown in another language than it was
 * made in: the English one with what is filled in. A string stays as it is: a name, what the host
 * said, a text kept before there were phrases. Several of them are joined with " · ".
 */
export type Phrase = string | { text: string; vars?: Record<string, Given | Phrase> } | Phrase[];
type PhraseArgs<S extends string> = [VarsOf<S>] extends [never] ? [] : [vars: Record<VarsOf<S>, Given | Phrase>];

/** Makes one: phrase('More from {name}', { name }), and with a meaning phrase('Order ## verb'). */
export const phrase = <const S extends string>(text: S, ...[vars]: PhraseArgs<S>): Phrase => (vars ? { text, vars } : { text });

/** A phrase in the language in use. */
export function tp(p: Phrase): string {
  if (typeof p === 'string') return p;
  if (Array.isArray(p)) return p.map(tp).join(' · ');
  return fill(tr(p.text), p.vars && Object.fromEntries(Object.entries(p.vars).map(([k, v]) => [k, typeof v === 'number' ? v : tp(v)])));
}

/** A phrase in English, for what is kept where every version of the app reads it. */
export function inEnglish(p: Phrase): string {
  if (typeof p === 'string') return p;
  if (Array.isArray(p)) return p.map(inEnglish).join(' · ');
  const text = p.text.split(CONTEXT)[0];
  return text.replace(/\{(\w+)\}/g, (whole, name: string) => {
    const v = p.vars && Object.prototype.hasOwnProperty.call(p.vars, name) ? p.vars[name] : whole;
    return typeof v === 'number' ? String(v) : inEnglish(v);
  });
}

/** An error in words of ours: its message is in the language of now, its phrase can be kept . */
export class PhraseError extends Error {
  readonly phrase: Phrase;
  constructor(phrase: Phrase) {
    super(tp(phrase));
    this.phrase = phrase;
  }
}

/** `what` says which of its meanings an English text has: tc('noun', 'Like'). */
export function tc<const S extends string>(what: string, text: S, ...[vars]: Args<S>): string {
  return fill(find(text + CONTEXT + what) ?? find(text) ?? text, vars as Record<string, Given> | undefined);
}

/** A text with a number, `{n}` in it: `one` and `many` are the English forms, and `many` is the key (with a meaning: '{n} items ## cart'). */
export function tn<const S extends string>(n: number, one: string, many: S, ...[vars]: More<S>): string {
  const at = many.indexOf(CONTEXT);
  const plain = at < 0 ? many : many.slice(0, at);
  const v = has(many) ? texts[many] : has(plain) ? texts[plain] : undefined;
  const form = !v ? (n === 1 ? one : plain) : typeof v === 'string' ? v : (v[rules.select(n)] ?? v.other ?? plain);
  return fill(form, { ...(vars as Record<string, Given> | undefined), n: numbers.format(n) });
}

/** "a, b and c" in the language's own way. */
export const listed = (items: readonly string[], type: 'conjunction' | 'disjunction' = 'conjunction'): string =>
  new Intl.ListFormat(lang === 'en' ? 'en-GB' : lang, { type, style: 'long' }).format(items);

export type Part = string | { tag: string; parts: Part[] };

/** A text with <tag>parts</tag>, taken apart. A tag that is never closed is text. */
export function partsOf(text: string): Part[] {
  const out: Part[] = [];
  let last = 0;
  for (const m of text.matchAll(/<(\w+)>([\s\S]*?)<\/\1>|<(\w+)\/>/g)) {
    if (m.index > last) out.push(text.slice(last, m.index));
    out.push({ tag: m[1] ?? m[3], parts: m[1] ? partsOf(m[2]) : [] });
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}
