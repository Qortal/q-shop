/**
 * The home page's search field and its sort and filters: a row on desktop,
 * a "Sort & filter" button and a bottom sheet on phones (https://github.com/SJQortal/Q-Apps-Plus/blob/main/docs/DESIGN.md →
 * Mobile: menus and filters open as sheets).
 */
import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  Box,
  Button,
  Checkbox,
  Chip,
  FormControl,
  FormControlLabel,
  FormLabel,
  IconButton,
  InputAdornment,
  MenuItem,
  Radio,
  RadioGroup,
  Switch,
  TextField,
  Typography,
} from "@mui/material";
import ClearIcon from "@mui/icons-material/Clear";
import SearchIcon from "@mui/icons-material/Search";
import TuneIcon from "@mui/icons-material/Tune";
import { BottomSheet } from "../components/common/mobile/BottomSheet";
import { PHONE_MEDIA } from "../hooks/usePhoneLayout";
import { PAY_FILTERS, SHOP_SORTS, parsePay, parseSort, type PayFilter, type ShopSort } from "./sortFilter";
import { selectMenuProps } from "../components/common/menuStyle";
import type { BuyerPlace } from "../delivery/buyerPlace";
import { ShipsToChips, ShipsToSelect } from "../delivery/ShipsToControls";
import { msg, t, tr } from "../i18n/i18n";
import { shownCountry } from "../i18n/format";

export const SEARCH_DEBOUNCE_MS = 300;
/** The search text is capped like Hub caps a name search; Core matches substrings. */
const SEARCH_MAX_LENGTH = 100;

/**
 * The search field. It applies what is typed once typing pauses (300 ms), or
 * at once on Enter (which also closes a phone's keyboard), and follows the
 * URL when Back or a link changes `?q=`.
 */
export function ShopSearchField({ q, onSearch }: { q: string; onSearch: (text: string) => void }) {
  const [text, setText] = useState(q);
  const [seenQ, setSeenQ] = useState(q);
  const input = useRef<HTMLInputElement>(null);
  // The URL changed under the field (Back, a link): show what it searches for.
  if (seenQ !== q) {
    setSeenQ(q);
    if (text.trim() !== q) setText(q);
  }

  useEffect(() => {
    const next = text.trim();
    if (next === q) return;
    const timer = setTimeout(() => onSearch(next), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [text, q, onSearch]);

  return (
    <Box
      component="form"
      role="search"
      aria-label={t("Shops")}
      onSubmit={(event) => {
        event.preventDefault();
        onSearch(text.trim());
        input.current?.blur();
      }}
    >
      <TextField
        fullWidth
        value={text}
        onChange={(event) => setText(event.target.value)}
        placeholder={t("Search shops, sellers and descriptions")}
        inputRef={input}
        slotProps={{
          htmlInput: {
            "aria-label": t("Search shops"),
            inputMode: "search",
            enterKeyHint: "search",
            autoComplete: "off",
            spellCheck: false,
            maxLength: SEARCH_MAX_LENGTH,
          },
          input: {
            sx: { minHeight: 48, bgcolor: "background.paper" },
            startAdornment: (
              <InputAdornment position="start">
                <SearchIcon sx={{ color: "text.secondary" }} />
              </InputAdornment>
            ),
            endAdornment: text ? (
              <InputAdornment position="end">
                <IconButton
                  aria-label={t("Clear the search")}
                  edge="end"
                  // Keep focus (and a phone's keyboard) in the field.
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => {
                    setText("");
                    onSearch("");
                    input.current?.focus();
                  }}
                  sx={{ width: 40, height: 40, [`@media ${PHONE_MEDIA}`]: { width: 44, height: 44 } }}
                >
                  <ClearIcon fontSize="small" />
                </IconButton>
              </InputAdornment>
            ) : undefined,
          },
        }}
      />
    </Box>
  );
}

export interface SortFilterProps {
  sort: ShopSort;
  pay: PayFilter;
  /** "Ships to": a country code, or "" for anywhere. */
  ships: string;
  /** Where the buyer gets things delivered (delivery/buyerPlace.ts), offered first. */
  place: BuyerPlace | null;
  mine: boolean;
  /** Show "My shops" (signed in, with a shop). */
  canFilterMine: boolean;
  /** "Hide shops without products", ticked by default. */
  hideEmpty: boolean;
  onSort: (sort: ShopSort) => void;
  onPay: (pay: PayFilter) => void;
  onShips: (ships: string) => void;
  onMine: (mine: boolean) => void;
  onHideEmpty: (hide: boolean) => void;
  onReset: () => void;
  /** The count line, e.g. "24 shops". */
  status: ReactNode;
}

const ANY = "any";
const HIDE_EMPTY_LABEL = msg("Hide shops without products");
/** Desktop and wide Hub panes: one row of controls. */
export function SortFilterRow(props: SortFilterProps) {
  const { sort, pay, ships, place, mine, canFilterMine, hideEmpty, onSort, onPay, onShips, onMine, onHideEmpty, status } = props;
  return (
    <Box sx={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: 1.5 }}>
      <TextField
        select
        size="small"
        label={t("Sort by")}
        value={sort}
        onChange={(event) => onSort(parseSort(event.target.value))}
        slotProps={{ select: { MenuProps: selectMenuProps } }}
        sx={{ minWidth: 190 }}
      >
        {SHOP_SORTS.map((option) => (
          <MenuItem key={option.value} value={option.value}>
            {tr(option.label)}
          </MenuItem>
        ))}
      </TextField>
      <TextField
        select
        size="small"
        label={t("Pays in")}
        value={pay || ANY}
        onChange={(event) => onPay(parsePay(event.target.value === ANY ? "" : event.target.value))}
        slotProps={{ select: { MenuProps: selectMenuProps } }}
        sx={{ minWidth: 190 }}
      >
        {PAY_FILTERS.map((option) => (
          <MenuItem key={option.value || ANY} value={option.value || ANY}>
            {option.label}
          </MenuItem>
        ))}
      </TextField>
      <ShipsToSelect value={ships} place={place} onChange={onShips} />
      {canFilterMine && (
        <Chip
          label={t("My shops")}
          clickable
          onClick={() => onMine(!mine)}
          color={mine ? "primary" : "default"}
          variant={mine ? "filled" : "outlined"}
          aria-pressed={mine}
          sx={{ minHeight: 40 }}
        />
      )}
      <FormControlLabel
        control={<Checkbox checked={hideEmpty} onChange={(event) => onHideEmpty(event.target.checked)} />}
        label={tr(HIDE_EMPTY_LABEL)}
        sx={{ minHeight: 40, mr: 0 }}
      />
      <Typography role="status" variant="body2" color="text.secondary" sx={{ ml: "auto" }}>
        {status}
      </Typography>
    </Box>
  );
}

/** Phones: a button that opens the sheet, and the filters that are on as chips that turn them off. */
export function SortFilterSheet(props: SortFilterProps) {
  const { sort, pay, ships, place, mine, canFilterMine, hideEmpty, onSort, onPay, onShips, onMine, onHideEmpty, onReset, status } = props;
  const [open, setOpen] = useState(false);
  // Shops without products shown counts as a change from the default.
  const active = (sort !== "newest" ? 1 : 0) + (pay ? 1 : 0) + (ships ? 1 : 0) + (mine ? 1 : 0) + (hideEmpty ? 0 : 1);
  const chip = { minHeight: 44, fontSize: 14 } as const;

  return (
    <Box sx={{ display: "flex", flexDirection: "column", gap: 1.5 }}>
      <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
        <Button
          variant={active ? "contained" : "outlined"}
          startIcon={<TuneIcon />}
          onClick={() => setOpen(true)}
          aria-haspopup="dialog"
          sx={{ minHeight: 44, flexShrink: 0 }}
        >
          {active ? `${t("Sort & filter")} · ${active}` : t("Sort & filter")}
        </Button>
        <Typography role="status" variant="body2" color="text.secondary" sx={{ ml: "auto", textAlign: "right" }}>
          {status}
        </Typography>
      </Box>
      {active > 0 && (
        <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1 }}>
          {sort !== "newest" && (
            <RemovableChip label={tr(SHOP_SORTS.find((s) => s.value === sort)?.label ?? "")} onRemove={() => onSort("newest")} />
          )}
          {pay && <RemovableChip label={t("Pays in {coins}", { coins: pay === "assets" ? "Q-Assets" : pay })} onRemove={() => onPay("")} />}
          {ships && <RemovableChip label={t("Ships to {places}", { places: shownCountry(ships) })} onRemove={() => onShips("")} />}
          {mine && <RemovableChip label={t("My shops")} onRemove={() => onMine(false)} />}
          {!hideEmpty && <RemovableChip label={t("Shops without products")} onRemove={() => onHideEmpty(true)} />}
        </Box>
      )}
      <BottomSheet
        open={open}
        onClose={() => setOpen(false)}
        title={t("Sort and filter")}
        actions={
          <Box sx={{ display: "flex", gap: 1, flex: 1, "& .MuiButton-root": { minHeight: 48, flex: 1 } }}>
            <Button variant="contained" onClick={() => setOpen(false)}>
              {t("Done")}
            </Button>
            <Button variant="outlined" onClick={onReset} disabled={!active}>
              {t("Reset")}
            </Button>
          </Box>
        }
      >
        <Box sx={{ display: "flex", flexDirection: "column", gap: 2 }}>
          <FormControl>
            <FormLabel id="home-sort-label" sx={{ fontWeight: 700, color: "text.primary" }}>
              {t("Sort by")}
            </FormLabel>
            <RadioGroup aria-labelledby="home-sort-label" value={sort} onChange={(event) => onSort(parseSort(event.target.value))}>
              {SHOP_SORTS.map((option) => (
                <FormControlLabel
                  key={option.value}
                  value={option.value}
                  control={<Radio />}
                  label={tr(option.label)}
                  sx={{ minHeight: 44, mr: 0 }}
                />
              ))}
            </RadioGroup>
          </FormControl>
          <Box role="group" aria-labelledby="home-pay-label">
            <Typography id="home-pay-label" sx={{ fontWeight: 700, mb: 1 }}>
              {t("Pays in")}
            </Typography>
            <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1 }}>
              {PAY_FILTERS.map((option) => (
                <Chip
                  key={option.value || ANY}
                  label={option.short}
                  clickable
                  onClick={() => onPay(option.value)}
                  color={pay === option.value ? "primary" : "default"}
                  variant={pay === option.value ? "filled" : "outlined"}
                  aria-pressed={pay === option.value}
                  // Starts with the visible ticker (WCAG 2.5.3): "ARRR, Pirate Chain".
                  aria-label={option.label.endsWith(`(${option.short})`) ? `${option.short}, ${option.label.replace(` (${option.short})`, "")}` : option.label}
                  sx={chip}
                />
              ))}
            </Box>
          </Box>
          <ShipsToChips value={ships} place={place} onChange={onShips} chipSx={chip} headingId="home-ships-label" />
          <FormControlLabel
            control={<Checkbox checked={hideEmpty} onChange={(event) => onHideEmpty(event.target.checked)} />}
            label={tr(HIDE_EMPTY_LABEL)}
            sx={{ minHeight: 44, mr: 0 }}
          />
          {canFilterMine && (
            <FormControlLabel
              control={<Switch checked={mine} onChange={(event) => onMine(event.target.checked)} />}
              label={t("Only my shops")}
              sx={{ minHeight: 44, mr: 0 }}
            />
          )}
        </Box>
      </BottomSheet>
    </Box>
  );
}

/** A filter that is on: tapping it (or its ✕) turns it off. */
function RemovableChip({ label, onRemove }: { label: string; onRemove: () => void }) {
  return (
    <Chip
      label={label}
      onClick={onRemove}
      onDelete={onRemove}
      aria-label={t("Remove {filter}", { filter: label })}
      sx={{ minHeight: 44, fontSize: 14 }}
    />
  );
}
