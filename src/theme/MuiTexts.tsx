/**
 * The words MUI's own parts bring with them (a search field's "Open" and
 * "No options", an alert's "Close", the stars' "4 Stars"), in the app's
 * language, for the whole app at once: a component that passes its own text
 * keeps it. Inside GlobalWrapper's language key, so another language makes
 * them anew.
 */
import type { ReactNode } from "react";
import { ThemeProvider, type Theme } from "@mui/material/styles";
import { t, tc, tn } from "../i18n/i18n";

function withTexts(theme: Theme): Theme {
  const { MuiAlert, MuiAutocomplete, MuiRating } = theme.components ?? {};
  return {
    ...theme,
    components: {
      ...theme.components,
      MuiAlert: { ...MuiAlert, defaultProps: { closeText: t("Close"), ...MuiAlert?.defaultProps } },
      MuiAutocomplete: {
        ...MuiAutocomplete,
        defaultProps: {
          clearText: t("Clear"),
          closeText: t("Close"),
          openText: tc("verb", "Open"),
          loadingText: t("Loading…"),
          noOptionsText: t("No options"),
          ...MuiAutocomplete?.defaultProps,
        },
      },
      MuiRating: {
        ...MuiRating,
        defaultProps: {
          emptyLabelText: tc("no stars given", "Empty"),
          getLabelText: (stars: number) => tn(stars || 0, "{n} Star", "{n} Stars"),
          ...MuiRating?.defaultProps,
        },
      },
    },
  };
}

export function MuiTexts({ children }: { children: ReactNode }) {
  return <ThemeProvider theme={withTexts}>{children}</ThemeProvider>;
}
