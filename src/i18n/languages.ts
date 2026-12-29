// The languages the app speaks: Hub's twelve. (Those a seller answers in are another list:
// shop/languages.ts.) Pure, so it can be tested on its own.

/** By their own names, as Hub lists them. */
export const APP_LANGUAGES = {
  en: 'English',
  ar: 'العربية',
  de: 'Deutsch',
  es: 'Español',
  et: 'Eesti',
  fi: 'Suomi',
  fr: 'Français',
  it: 'Italiano',
  ja: '日本語',
  pt: 'Português',
  ru: 'Русский',
  zh: '中文',
} as const;
export type AppLanguage = keyof typeof APP_LANGUAGES;

/** "de-AT", "pt_BR", "ZH": the language of these that it is, null for any other. */
export function matchLanguage(tag: string | null | undefined): AppLanguage | null {
  const base = /^[a-z]{2,3}(?=$|[-_])/i.exec(tag?.trim() ?? '')?.[0].toLowerCase();
  return base && Object.prototype.hasOwnProperty.call(APP_LANGUAGES, base) ? (base as AppLanguage) : null;
}
