import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { isHubDecline, isHubTimeout } from '../qdn/hubErrors';
import { isLoadError } from '../utils/lazyWithRetry';
import { APP_LANGUAGES } from './languages';
// @ts-expect-error a plain script, without types
import { check, collect, languages, read } from '../../scripts/texts.mjs';

const { texts, wrong } = collect() as { texts: Record<string, object>; wrong: string[] };
const all = languages() as string[];

describe("the languages' files", () => {
  it('every text is written so that it can be translated', () => expect(wrong).toEqual([]));

  it('there is one for every language of Hub', () => expect(all).toEqual(Object.keys(APP_LANGUAGES).filter((l) => l !== 'en').sort()));

  it.each(all)('%s has every text, with its names, numbers and plurals', (language) => expect(check(language, texts)).toEqual([]));

  // Hub's and Core's messages are known by their words; a text of ours must not be taken for one where the English isn't.
  // (Hub's public-node refusal is only looked for in Hub's own answer about the block list.)
  it.each(all)("%s has no text that reads like Hub's refusal, a timeout or a file that didn't load", (language) => {
    const found: string[] = [];
    for (const [key, value] of Object.entries(read(language) as Record<string, string | Record<string, string>>)) {
      for (const text of typeof value === 'string' ? [value] : Object.values(value)) {
        for (const known of [isHubDecline, isHubTimeout, (e: unknown) => isLoadError(e)]) if (known(text) && !known(key)) found.push(`${key} -> ${text}`);
      }
    }
    expect(found).toEqual([]);
  });

  it('nothing looks for an element by a text on screen', () => {
    const found = (readdirSync('src', { recursive: true }) as string[])
      .filter((f) => /\.(css|tsx?)$/.test(f) && !/\.test\./.test(f))
      .flatMap((f) => (readFileSync(join('src', f), 'utf8').match(/\[(aria-label|title|alt|placeholder)[~|^$*]?=\s*['"][^\]\n]*\]/g) ?? []).map((x) => `${f}: ${x}`));
    expect(found).toEqual([]);
  });
});
