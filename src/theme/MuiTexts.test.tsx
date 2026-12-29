import { describe, expect, it } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { Alert, Autocomplete, Rating, TextField } from "@mui/material";
import { createTheme, ThemeProvider } from "@mui/material/styles";
import { setTexts } from "../i18n/i18n";
import { MuiTexts } from "./MuiTexts";

const parts = (
  <ThemeProvider theme={createTheme()}>
    <MuiTexts>
      <Alert onClose={() => undefined}>Note</Alert>
      <Rating readOnly value={4} />
      <Autocomplete options={[]} renderInput={(params) => <TextField {...params} label="Shop" />} />
      <Autocomplete options={[]} openText="Pick" renderInput={(params) => <TextField {...params} label="Coin" />} />
    </MuiTexts>
  </ThemeProvider>
);

describe("MUI's own words", () => {
  it("are MUI's in English", () => {
    setTexts("en");
    render(parts);
    expect(screen.getByRole("img", { name: "4 Stars" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Close" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Open" }));
    expect(screen.getByText("No options")).toBeInTheDocument();
  });

  it("are in the app's language otherwise, and a part's own text stays", () => {
    setTexts("de", { Close: "Schließen", Open: "Öffnen", "No options": "Keine Auswahl", "{n} Stars": { one: "{n} Stern", other: "{n} Sterne" } });
    try {
      render(parts);
      expect(screen.getByRole("img", { name: "4 Sterne" })).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Schließen" })).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Pick" })).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "Öffnen" }));
      expect(screen.getByText("Keine Auswahl")).toBeInTheDocument();
    } finally {
      setTexts("en");
    }
  });
});
