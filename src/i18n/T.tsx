import { Fragment, type ReactNode } from 'react';
import { filled, partsOf, t, tn, type Part } from './i18n';

/** What a <tag> of the text becomes, given what stands inside it. */
type Tags = Record<string, (inside: ReactNode) => ReactNode>;

const shown = (v: ReactNode) => (typeof v === 'string' || typeof v === 'number' ? filled(v) : v);
const show = (parts: Part[], tags: Tags, vars: Record<string, ReactNode>): ReactNode =>
  parts.map((p, i) => {
    if (typeof p === 'string')
      return p.split(/(\{\w+\})/).map((s, j) => {
        const name = /^\{(\w+)\}$/.exec(s)?.[1];
        return <Fragment key={`${i}.${j}`}>{name && name in vars ? shown(vars[name]) : s}</Fragment>;
      });
    const inside = show(p.parts, tags, vars);
    return <Fragment key={i}>{tags[p.tag] ? tags[p.tag](inside) : inside}</Fragment>;
  });

/**
 * A text with links, bold words or other elements inside, whole for the translators:
 * <T text="Published by <a>{name}</a>" tags={{ a: (x) => <Link to={to}>{x}</Link> }} vars={{ name }} />.
 * With a number: `n` and `one`, `text` being the form for many (as tn). `vars` may be elements.
 */
export function T({ text, one, n, tags = {}, vars = {} }: { text: string; one?: string; n?: number; tags?: Tags; vars?: Record<string, ReactNode> }) {
  const found = n == null ? (t as (s: string) => string)(text) : (tn as (n: number, one: string, many: string) => string)(n, one ?? text, text);
  return <>{show(partsOf(found), tags, vars)}</>;
}
