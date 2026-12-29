import { render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { inEnglish, listed, locale, msg, partsOf, phrase, setTexts, t, tc, tn, tp, tr } from './i18n';
import { formatDate, num, shownCountry } from './format';
import { T } from './T';

afterEach(() => setTexts('en'));

describe('texts', () => {
  it('are themselves in English', () => {
    setTexts('en');
    expect(t('Save')).toBe('Save');
    expect(t('Hide {name}?', { name: 'Seller' })).toBe('Hide Seller?');
    expect(tn(1, '{n} order', '{n} orders')).toBe('1 order');
    expect(tn(1200, '{n} order', '{n} orders')).toBe('1,200 orders');
    expect(tc('verb', 'Order')).toBe('Order');
    expect(tr(msg('Save'))).toBe('Save');
    expect(listed(['a', 'b', 'c'])).toBe('a, b and c');
  });

  it("have the language's plurals and numbers, and are English where it has none", () => {
    setTexts('ru', {
      Save: 'Сохранить',
      '{n} orders': { one: '{n} заказ', few: '{n} заказа', many: '{n} заказов', other: '{n} заказа' },
      'Order ## noun': 'Заказ',
      Order: 'Заказать',
      Empty: '',
    });
    expect(locale()).toBe('ru');
    expect(t('Save')).toBe('Сохранить');
    expect([1, 2, 5, 21, 11].map((n) => tn(n, '{n} order', '{n} orders'))).toEqual(['1 заказ', '2 заказа', '5 заказов', '21 заказ', '11 заказов']);
    expect(tc('noun', 'Order')).toBe('Заказ');
    expect(tc('verb', 'Order')).toBe('Заказать');
    expect(t('Empty')).toBe('Empty');
    expect(tn(3, '{n} shop', '{n} shops')).toBe('3 shops');
    expect(t('constructor')).toBe('constructor');
  });

  it('that are kept are shown in the language of then, and have their English for older versions', () => {
    const kept = phrase('Not recorded: {reason}', { reason: phrase('unknown error') });
    setTexts('de', { 'Not recorded: {reason}': 'Nicht erfasst: {reason}', 'unknown error': 'unbekannter Fehler' });
    expect(tp(JSON.parse(JSON.stringify(kept)))).toBe('Nicht erfasst: unbekannter Fehler');
    expect(inEnglish(kept)).toBe('Not recorded: unknown error');
    expect(tp('kept before')).toBe('kept before');
  });

  it('keep Arabic in its direction around names', () => {
    setTexts('ar', { '{name} bid': '{name} زايد', Save: 'حفظ' });
    expect(t('Save')).toBe('حفظ');
    expect(t('{name} bid', { name: 'Buyer' })).toBe('\u200F\u2068Buyer\u2069 زايد');
  });

  it('can have links and bold words in them', () => {
    expect(partsOf('By <a>{name}</a> 3 < 4')).toEqual(['By ', { tag: 'a', parts: ['{name}'] }, ' 3 < 4']);
    setTexts('de', { 'Sold by <a>{name}</a>': '<a>{name}</a> verkauft es' });
    const { container } = render(<T text="Sold by <a>{name}</a>" tags={{ a: (x) => <b>{x}</b> }} vars={{ name: 'Seller' }} />);
    expect(container.innerHTML).toBe('<b>Seller</b> verkauft es');
  });
});

describe('counts, dates and countries', () => {
  it('follow the language', () => {
    vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['en-GB']);
    const day = new Date(2026, 11, 29);
    const options = { day: 'numeric', month: 'long', year: 'numeric' } as const;
    setTexts('en');
    expect([num(1234), formatDate(day, options), shownCountry('DE')]).toEqual(['1,234', '29 December 2026', 'Germany']);
    setTexts('de');
    expect([num(1234), formatDate(day, options), shownCountry('DE')]).toEqual(['1.234', '29. Dezember 2026', 'Deutschland']);
  });
});
