import type { AppThemeConfig } from "../hub-theme";
import { darkThemeOptions, lightThemeOptions } from "../styles/theme";

import { THEME_STORAGE_KEY } from "../constants/plus";
import { msg } from "../i18n/i18n";

/** localStorage key for the chosen theme (JSON string, e.g. "hub30"), from constants/plus. */
export { THEME_STORAGE_KEY };

/** The texts of the theme kit's own themes (hub-theme/tokens.ts, a copy): marked here, shown by ThemePicker with tr(). */
export const KIT_THEME_TEXTS: string[] = [
  msg("Hub surfaces and soft blue"),
  msg("Black"),
  msg("Lights-out black, X blue, grey borders"),
  msg("White"),
  msg("Clean white surfaces and black text"),
];

export const themeConfig: AppThemeConfig = {
  hub20: {
    name: "Q-Shop Classic",
    description: msg("The original Q-Shop blue on near-black or off-white"),
    swatches: ["#111111", "#1A1C1E", "#5b93e3", "#fcfcfc"],
    bootBackground: { light: "#fcfcfc", dark: "#111111" },
  },
  hub20Options: (mode) => (mode === "dark" ? darkThemeOptions : lightThemeOptions),
};
