import { act, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { chooseLanguage, hostLanguage, isPageBusy, resetLanguage, setHostLanguage, startLanguage, useLanguage, watchHostLanguage } from './language';
import { locale, setTexts, t } from './i18n';
import { matchLanguage } from './languages';
import { SETTINGS_STORAGE_KEY } from '../constants/plus';

const host = window as unknown as { _qshopHostLang?: string };

function Screen() {
  const language = useLanguage();
  return <p key={language}>{`${language}: ${t('Language')}`}</p>;
}

beforeEach(() => {
  resetLanguage();
  setTexts('en');
});
afterEach(() => vi.restoreAllMocks());

describe('the language the app is in', () => {
  it("knows Hub's languages however they are written", () => {
    expect(matchLanguage('de-AT')).toBe('de');
    expect(matchLanguage('pt_BR')).toBe('pt');
    expect(matchLanguage(' ZH ')).toBe('zh');
    for (const tag of ['pl', '', null, undefined, 'constructor', 'english', '../de']) expect(matchLanguage(tag)).toBeNull();
  });

  it("takes Hub's, else the browser's, else English", () => {
    vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['pl', 'fr-CA', 'de']);
    expect(hostLanguage()).toBe('fr');
    host._qshopHostLang = 'et';
    expect(hostLanguage()).toBe('et');
    delete host._qshopHostLang;
    vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['pl']);
    expect(hostLanguage()).toBe('en');
  });

  it('starts in the one chosen in Settings', async () => {
    localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify({ language: 'de' }));
    host._qshopHostLang = 'fr';
    await startLanguage();
    expect(locale()).toBe('de');
    expect(document.documentElement.lang).toBe('de');
  });

  it("changes with Hub's, unless one is chosen, and back", async () => {
    render(<Screen />);
    expect(screen.getByText('en: Language')).toBeInTheDocument();
    const stop = watchHostLanguage();
    act(() => void window.dispatchEvent(new MessageEvent('message', { data: { action: 'LANGUAGE_CHANGED', language: 'de' } })));
    expect(await screen.findByText('de: Sprache')).toBeInTheDocument();
    chooseLanguage('en');
    expect(await screen.findByText('en: Language')).toBeInTheDocument();
    setHostLanguage('de');
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(screen.getByText('en: Language')).toBeInTheDocument();
    chooseLanguage('');
    expect(await screen.findByText('de: Sprache')).toBeInTheDocument();
    stop();
  });

  it("lets a change of Hub's wait while a window is open or something is typed", async () => {
    render(<Screen />);
    const open = document.createElement('div');
    open.setAttribute('role', 'dialog');
    document.body.append(open);
    expect(isPageBusy()).toBe(true);
    setHostLanguage('de');
    await new Promise((resolve) => setTimeout(resolve, 700));
    expect(screen.getByText('en: Language')).toBeInTheDocument();
    open.remove();
    const field = document.createElement('input');
    field.value = '12';
    document.body.append(field);
    expect(isPageBusy()).toBe(true);
    field.remove();
    // MUI's select: a value nobody typed, in a hidden field.
    const select = document.createElement('input');
    select.value = 'newest';
    select.setAttribute('aria-hidden', 'true');
    document.body.append(select);
    expect(isPageBusy()).toBe(false);
    select.remove();
    await waitFor(() => expect(screen.getByText('de: Sprache')).toBeInTheDocument());
  });
});
