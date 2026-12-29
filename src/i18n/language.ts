/**
 * Which language the app is in: the one chosen in Settings, else Hub's (in
 * the page's address; index.html remembers it for reloads, and Hub posts
 * LANGUAGE_CHANGED), else the browser's. A language's texts are loaded when
 * it is needed (src/i18n/locales); English is in the code itself.
 *
 * Another language makes everything on screen anew (GlobalWrapper has it as
 * a key), so one that comes from Hub waits while a window is open, something
 * is typed or a request is out.
 */
import { useSyncExternalStore } from "react";
import { flushSync } from "react-dom";
import { readStoredSettings, writeStoredSettings } from "../utils/settingsStorage";
import { setTexts, type Texts } from "./i18n";
import { matchLanguage, type AppLanguage } from "./languages";
import { HOST_LANGUAGE_KEY } from "../constants/plus";

const files = import.meta.glob<{ default: Texts }>("./locales/*.json");

/** So long the first page waits for its texts; then it starts in English and changes when they are there. */
const PATIENCE_MS = 4_000;
/** So long after a file didn't come it is asked for again, each time. */
const AGAIN_AFTER_MS = [1_500, 15_000, 60_000];
/** A spinner holds a change up for so long: a bid or a save on its way through Hub. */
const SPINNER_WAIT_MS = 5 * 60_000;
const LOOK_AGAIN_MS = 500;

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
/** What index.html found out: Hub's language, as far as there is one. */
const host = window as unknown as { _qshopHostLang?: string | null };

let shown: AppLanguage = "en";
/** What Settings says: "" is as in Hub. */
let chosen = "";
/** Counts the languages asked for: only the newest one shows. */
let run = 0;
/** The texts of the language chosen just now didn't come. */
let missing = false;
const listeners = new Set<() => void>();
const tell = () => [...listeners].forEach((listener) => listener());

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** The language on screen. */
export function useLanguage(): AppLanguage {
  return useSyncExternalStore(subscribe, () => shown);
}

/** The language chosen in Settings: "" is as in Hub. */
export function useChosenLanguage(): string {
  return useSyncExternalStore(subscribe, () => chosen);
}

/** Whether the language chosen just now didn't load (it is still tried). */
export function useLanguageMissing(): boolean {
  return useSyncExternalStore(subscribe, () => missing);
}

export function hostLanguage(): AppLanguage {
  for (const tag of [host._qshopHostLang, ...(navigator.languages ?? [navigator.language])]) {
    const found = matchLanguage(tag);
    if (found) return found;
  }
  return "en";
}

/** True while another language would take something away that is open or under way. */
export function isPageBusy(waited = 0): boolean {
  if (document.querySelector('[role="dialog"], [role="alertdialog"]')) return true;
  const typed = [...document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>("textarea, input, .ql-editor")].some((el) => {
    // A select keeps its value in a hidden text field: nobody typed that.
    if (el.closest('[aria-hidden="true"]')) return false;
    if (el.classList.contains("ql-editor")) return (el.textContent ?? "").trim() !== "";
    return (el.tagName === "TEXTAREA" || ["text", "search", "number", "tel", "url", "email"].includes(el.type)) && !el.readOnly && el.value.trim() !== "";
  });
  return typed || (waited < SPINNER_WAIT_MS && !!document.querySelector('[role="progressbar"]'));
}

/** Loads a language's texts, trying again when they don't come; null when they never did, or another was asked for. */
async function textsOf(language: AppLanguage, mine: number, asked: boolean): Promise<Texts | null> {
  const load = files[`./locales/${language}.json`];
  if (!load) return null;
  for (let n = 0; ; n++) {
    const found = await load().then((file) => file.default, () => null);
    if (found || mine !== run) return found;
    // Said after the second try, when it was chosen here.
    if (asked && n === 1) {
      missing = true;
      tell();
    }
    if (n >= AGAIN_AFTER_MS.length) return null;
    await sleep(AGAIN_AFTER_MS[n]);
    if (mine !== run) return null;
  }
}

/** `asked`: chosen here just now, on a page that keeps nothing. `isFirst`: whether nothing is on screen yet. */
async function show(language: AppLanguage, { asked = false, isFirst = () => false }: { asked?: boolean; isFirst?: () => boolean } = {}): Promise<void> {
  const mine = ++run;
  missing = false;
  let texts: Texts | null = {};
  if (language !== "en") texts = await textsOf(language, mine, asked);
  if (!texts) return;
  const from = Date.now();
  while (mine === run && !asked && !isFirst() && isPageBusy(Date.now() - from)) await sleep(LOOK_AGAIN_MS);
  if (mine !== run) return;
  missing = false;
  if (language === shown) return tell();
  const { scrollX, scrollY } = window;
  setTexts(language, texts);
  shown = language;
  document.documentElement.lang = language;
  flushSync(tell);
  if (isFirst()) return;
  window.scrollTo(scrollX, scrollY);
  // The field it was chosen in is a new one now.
  if (asked) document.querySelector<HTMLElement>("[data-language-field] [role=combobox]")?.focus();
}

/** Before the first paint. Waits for the texts, but not for long. */
export function startLanguage(): Promise<void> {
  chosen = matchLanguage(readStoredSettings().language) ?? "";
  let started = false;
  const texts = show(matchLanguage(chosen) ?? hostLanguage(), { isFirst: () => !started });
  return Promise.race([texts, sleep(PATIENCE_MS)]).then(() => {
    started = true;
  });
}

/** Settings changed it: "" is as in Hub. */
export function chooseLanguage(setting: string): void {
  chosen = matchLanguage(setting) ?? "";
  writeStoredSettings({ language: chosen || undefined });
  tell();
  void show(matchLanguage(chosen) ?? hostLanguage(), { asked: true });
}

/** Hub's own language changed (LANGUAGE_CHANGED). */
export function setHostLanguage(language: string): void {
  host._qshopHostLang = language;
  for (const kept of ["localStorage", "sessionStorage"] as const) {
    try {
      // Where index.html keeps it.
      if (window[kept].getItem(HOST_LANGUAGE_KEY) !== null) window[kept].setItem(HOST_LANGUAGE_KEY, language);
    } catch {
      // Not kept then.
    }
  }
  if (!matchLanguage(chosen)) void show(hostLanguage());
}

/** Hub posts `{ action: "LANGUAGE_CHANGED", language }` into the app when its own language is changed. */
export function watchHostLanguage(): () => void {
  const onMessage = (event: MessageEvent) => {
    const data = event.data as { action?: unknown; language?: unknown } | null;
    if (data?.action === "LANGUAGE_CHANGED" && typeof data.language === "string") setHostLanguage(data.language);
  };
  window.addEventListener("message", onMessage);
  return () => window.removeEventListener("message", onMessage);
}

/** For tests. */
export function resetLanguage(): void {
  run++;
  shown = "en";
  chosen = "";
  missing = false;
  delete host._qshopHostLang;
  setTexts("en");
}
