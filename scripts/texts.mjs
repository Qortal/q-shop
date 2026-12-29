// The texts of Q-Shop and their translations (src/i18n/i18n.ts, src/i18n/locales/<language>.json).
//   node scripts/texts.mjs list [file…]      every text as JSON: { key: { one?, what?, at: [file:line…] } }
//   node scripts/texts.mjs check [language]  what a language lacks or has too much, and { } or <tags> that differ; 1 if anything
//   node scripts/texts.mjs missing <language>  the texts it lacks, as JSON to fill in
//   node scripts/texts.mjs add <language> <file.json>  puts them in, in order; what is no longer used goes
//   node scripts/texts.mjs loose [file…]     texts on screen that no t(), tn(), msg() … has around it (candidates: read them)
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const LOCALES = join(ROOT, 'src/i18n/locales');
const CONTEXT = ' ## ';
/** Names, units and marks that are the same everywhere. */
const SAME = /^(Q-Shop\+?|Q-Mail|Q-Share|Q-Blog|Q-Fund|Q-Shops|Qortal|QORT|ARRR|QDN|Hub|GO|JSON|PDF|MP4|WebM|KB|MB|GB|px|[A-Z]{2,4}|[\W\d_]+|[A-Za-z])$/;
const SHOWN = new Set(['title', 'hint', 'label', 'placeholder', 'alt', 'aria-label', 'aria-description', 'aria-roledescription', 'aria-valuetext', 'data-tip', 'body', 'confirmLabel', 'cancelLabel', 'heading', 'sub', 'text', 'more', 'message', 'note', 'empty', 'what', 'children', 'helperText', 'primary', 'secondary', 'msg', 'description', 'error', 'question', 'answer', 'loadingText', 'noOptionsText']);

/** The files of the app: all that src/main.tsx brings with it. */
export function files() {
  const seen = new Set();
  const follow = (f) => {
    if (seen.has(f)) return;
    seen.add(f);
    for (const { fileName: name } of ts.preProcessFile(readFileSync(join(ROOT, f), 'utf8'), true, true).importedFiles) {
      if (!name.startsWith('.')) continue;
      const found = ['', '.ts', '.tsx', '/index.ts', '/index.tsx'].map((e) => join(dirname(f), name) + e).find((x) => /\.tsx?$/.test(x) && existsSync(join(ROOT, x)));
      if (found) follow(found);
    }
  };
  follow('src/main.tsx');
  return [...seen].filter((f) => !/src\/i18n\/(i18n|T|languages)\.tsx?$|src\/shop\/languages\.ts$|src\/constants\/changelog\.ts$/.test(f)).sort();
}

const parse = (f) => ts.createSourceFile(f, readFileSync(join(ROOT, f), 'utf8'), ts.ScriptTarget.Latest, true, f.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
const at = (s, n) => `${s.fileName}:${s.getLineAndCharacterOfPosition(n.getStart(s)).line + 1}`;

/** The texts an argument can be: one, or those of a condition. Null for what is only known while it runs. */
function literals(n) {
  if (!n) return null;
  if (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) return [n.text];
  if (ts.isParenthesizedExpression(n)) return literals(n.expression);
  if (ts.isConditionalExpression(n)) {
    const [a, b] = [literals(n.whenTrue), literals(n.whenFalse)];
    return a && b ? [...a, ...b] : null;
  }
  return null;
}

/** Every text of the code: { key: { one?, what?, at } }, and what is wrong with how it is written. */
export function collect(list = files()) {
  const texts = {};
  const wrong = [];
  const add = (key, where, more = {}) => {
    const e = (texts[key] ??= { at: [] });
    if (more.one !== undefined && e.one !== undefined && e.one !== more.one) wrong.push(`${where}: "${key}" has two forms for one: "${e.one}" and "${more.one}"`);
    Object.assign(e, more);
    e.at.push(where);
  };
  for (const f of list) {
    const s = parse(f);
    if (!/i18n\/(i18n|T)['"]|\.\/i18n['"]/.test(s.text)) continue;
    (function visit(n) {
      if (ts.isCallExpression(n) && ts.isIdentifier(n.expression)) {
        const fn = n.expression.text;
        const [a, b, c] = n.arguments;
        const where = at(s, n);
        if (fn === 't' || fn === 'msg' || fn === 'phrase') {
          const l = literals(a);
          if (l) l.forEach((k) => add(k, where));
          else wrong.push(`${where}: ${fn}() needs the text itself (tr() for one that a constant holds)`);
        } else if (fn === 'tc') {
          const what = literals(a);
          const l = literals(b);
          if (l && what?.length === 1) l.forEach((k) => add(k + CONTEXT + what[0], where, { what: what[0] }));
          else wrong.push(`${where}: tc() needs both texts themselves`);
        } else if (fn === 'tn') {
          const one = literals(b);
          const many = literals(c);
          if (one?.length === 1 && many?.length === 1) add(many[0], where, { one: one[0] });
          else wrong.push(`${where}: tn() needs both texts themselves`);
        }
      } else if ((ts.isJsxSelfClosingElement(n) || ts.isJsxOpeningElement(n)) && n.tagName.getText(s) === 'T') {
        const attr = (name) => {
          const p = n.attributes.properties.find((x) => ts.isJsxAttribute(x) && x.name.getText(s) === name);
          return p?.initializer && literals(ts.isJsxExpression(p.initializer) ? p.initializer.expression : p.initializer);
        };
        const text = attr('text');
        const one = attr('one');
        if (text) text.forEach((k) => add(k, at(s, n), one ? { one: one[0] } : {}));
        else wrong.push(`${at(s, n)}: <T> needs the text itself`);
      }
      ts.forEachChild(n, visit);
    })(s);
  }
  return { texts, wrong };
}

const marks = (text) => [...text.matchAll(/\{\w+\}|<\/?\w+\/?>/g)].map((m) => m[0]).sort().join(' ');
export const read = (language) => JSON.parse(readFileSync(join(LOCALES, `${language}.json`), 'utf8'));
export const languages = () => readdirSync(LOCALES).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5)).sort();

/** What is wrong with a language's texts. */
export function check(language, texts, has = read(language)) {
  const out = [];
  const forms = new Intl.PluralRules(language).resolvedOptions().pluralCategories;
  for (const [key, { one }] of Object.entries(texts)) {
    const v = Object.prototype.hasOwnProperty.call(has, key) ? has[key] : undefined;
    if (v === undefined || v === '') {
      out.push(`lacks "${key}"`);
      continue;
    }
    const plain = key.split(CONTEXT)[0];
    if (one === undefined) {
      if (typeof v !== 'string') out.push(`"${key}" has plural forms but no number`);
      else if (marks(v) !== marks(plain)) out.push(`"${key}" and "${v}" differ in { } or <tags>`);
    } else if (typeof v === 'string') out.push(`"${key}" needs its plural forms: ${forms.join(', ')}`);
    else {
      const lacks = forms.filter((f) => !v[f]);
      if (lacks.length) out.push(`"${key}" lacks ${lacks.join(', ')}`);
      for (const [form, text] of Object.entries(v)) {
        if (!forms.includes(form)) out.push(`"${key}" has "${form}", which ${language} has not`);
        // "1 video" may be written "a video": {n} can go there, nothing else can.
        const less = (x) => marks(x).replace(/\{n\} ?/, '').trim();
        if (less(text) !== less(plain) || (!text.includes('{n}') && !['zero', 'one', 'two'].includes(form))) out.push(`"${key}" and "${text}" differ in { } or <tags>`);
      }
    }
  }
  for (const key of Object.keys(has)) if (!Object.prototype.hasOwnProperty.call(texts, key)) out.push(`has "${key}", which nothing uses`);
  return out;
}

/** Texts that look as if they were on screen, without a translation around them. */
export function loose(list = files()) {
  const out = [];
  for (const f of list) {
    const s = parse(f);
    const say = (n, text) => {
      const x = text.replace(/\s+/g, ' ').trim();
      if (/[A-Za-z]{2}/.test(x) && !SAME.test(x)) out.push(`${at(s, n)}: ${x.slice(0, 140)}`);
    };
    const FN = /^(t|tn|tc|tr|msg|phrase|require|querySelector(All)?|closest|matches|getItem|setItem|addEventListener|removeEventListener|dispatchEvent|setAttribute|getAttribute|getPropertyValue|setProperty|import)$/;
    (function visit(n) {
      if (ts.isImportDeclaration(n) || ts.isExportDeclaration(n) || ts.isTypeNode(n) || ts.isInterfaceDeclaration(n) || ts.isTypeAliasDeclaration(n)) return;
      if (ts.isCallExpression(n)) {
        const fn = ts.isIdentifier(n.expression) ? n.expression.text : ts.isPropertyAccessExpression(n.expression) ? n.expression.name.text : '';
        const of = ts.isPropertyAccessExpression(n.expression) ? n.expression.expression.getText(s) : '';
        if (FN.test(fn) || of === 'console') {
          if (/^(t|tn|tc|msg|phrase)$/.test(fn)) n.arguments.slice(1).forEach((x) => ts.isObjectLiteralExpression(x) && visit(x));
          return;
        }
      }
      if (ts.isJsxText(n)) say(n, n.text);
      else if (ts.isJsxAttribute(n)) {
        const name = n.name.getText(s);
        if (n.parent.parent.tagName?.getText(s) === 'T' && (name === 'text' || name === 'one')) return;
        if (n.initializer && ts.isStringLiteral(n.initializer)) {
          if (SHOWN.has(name)) say(n, n.initializer.text);
          return;
        }
        if (!SHOWN.has(name) && /^(className|style|id|key|to|href|src|type|role|d|viewBox|fill|stroke.*|on[A-Z].*|data-(?!tip).*|variant|kind)$/.test(name) && !/^on[A-Z]/.test(name)) return;
      } else if (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) {
        if (ts.isPropertyAssignment(n.parent) && n.parent.name === n) return;
        const isShown = ts.isPropertyAssignment(n.parent) && SHOWN.has(n.parent.name.getText(s));
        if (isShown || /^[A-Z][\w’'-]*[a-z](?:[ .…!?,:]|$)|^\S+ [a-z’'“”-]+ .*[a-z]/.test(n.text)) say(n, n.text);
      } else if (ts.isTemplateExpression(n)) {
        const text = n.head.text + n.templateSpans.map((x) => `{}${x.literal.text}`).join('');
        if (/(^|[^\w/.#-])[A-Za-z][a-z’']+( |$|[,.…!?])/.test(text) && !/^[\w.]*[/:#[]|var\(--|translate|px|rgba?\(/.test(text)) say(n, text);
      }
      ts.forEachChild(n, visit);
    })(s);
  }
  return out;
}

export const sorted = (o) => Object.fromEntries(Object.entries(o).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const [cmd, a, b] = process.argv.slice(2);
  const given = process.argv.slice(3).map((f) => relative(ROOT, join(process.cwd(), f)));
  const { texts, wrong } = cmd === 'loose' ? { texts: {}, wrong: [] } : collect(cmd === 'list' && given.length ? given : undefined);
  if (cmd === 'list') console.log(JSON.stringify(sorted(texts), null, 1));
  else if (cmd === 'loose') console.log(loose(given.length ? given : undefined).join('\n'));
  else if (cmd === 'missing') {
    const has = languages().includes(a) ? read(a) : {};
    console.log(JSON.stringify(sorted(Object.fromEntries(Object.entries(texts).filter(([k]) => !Object.prototype.hasOwnProperty.call(has, k)).map(([k, v]) => [k, v.one === undefined ? '' : { one: v.one, other: '' }]))), null, 1));
  } else if (cmd === 'add') {
    const has = languages().includes(a) ? read(a) : {};
    const all = { ...has, ...JSON.parse(readFileSync(b, 'utf8')) };
    writeFileSync(join(LOCALES, `${a}.json`), JSON.stringify(sorted(Object.fromEntries(Object.entries(all).filter(([k]) => Object.prototype.hasOwnProperty.call(texts, k)))), null, 2) + '\n');
    console.log(check(a, texts).slice(0, 40).join('\n') || `${a}: complete, ${Object.keys(texts).length} texts`);
  } else if (cmd === 'check') {
    let bad = wrong.length;
    wrong.forEach((w) => console.log(w));
    for (const l of a ? [a] : languages()) {
      const list = check(l, texts);
      bad += list.length;
      console.log(`${l}: ${list.length ? `${list.length} to do` : 'complete'}`);
      list.slice(0, 60).forEach((x) => console.log(`  ${x}`));
    }
    console.log(`${Object.keys(texts).length} texts`);
    process.exit(bad ? 1 : 0);
  } else {
    console.log(readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\n').slice(0, 7).join('\n'));
    process.exit(2);
  }
}
