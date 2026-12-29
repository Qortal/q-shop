/**
 * The product form's auction terms (auctions/rules.ts): starting bid, when it
 * starts and ends (quick picks for the end), an optional reserve and buy-now
 * price, and how much a late bid extends it. All in QORT.
 */
import { useState } from "react";
import { Alert, Box, Button, InputAdornment, MenuItem, TextField, ToggleButton, ToggleButtonGroup, Typography } from "@mui/material";
import { CoinIcon } from "../components/money/CoinIcon";
import { selectMenuProps } from "../components/common/menuStyle";
import { useNow } from "../hooks/useNow";
import type { AuctionTerms } from "../auctions/rules";
import { VoidBids } from "./VoidBids";
import { DateTimeField } from "../components/common/DateTimeFields";
import { sanitizeAmountInput, toLocalInput, type AuctionFormValues } from "./productDraft";
import { t, tc, tn } from "../i18n/i18n";

const DURATIONS = [1, 3, 7, 14];
/** Minutes a late bid adds; 0 is off. */
const EXTENDS = [0, 2, 5, 10];

const qortSlot = {
  htmlInput: { inputMode: "decimal" as const, autoComplete: "off" },
  input: {
    startAdornment: (
      <InputAdornment position="start">
        <CoinIcon coin="QORT" size={20} />
      </InputAdornment>
    ),
    endAdornment: <InputAdornment position="end">QORT</InputAdornment>,
  },
};

/** The end `days` after the start, or after now once that has passed (or it starts on publishing), to the hour. */
function endAfter(startText: string, days: number): string {
  const typed = startText.trim() ? new Date(startText).getTime() : NaN;
  const base = Number.isFinite(typed) ? Math.max(typed, Date.now()) : Date.now();
  return toLocalInput(Math.ceil((base + days * 86_400_000) / 3_600_000) * 3_600_000);
}

export function AuctionFields({
  value,
  onChange,
  saved = null,
  productId = null,
  seller = null,
}: {
  value: AuctionFormValues;
  onChange: (next: AuctionFormValues) => void;
  /** The auction as published, when editing one: once bidding starts its terms are the bidders' (productDraft.ts auctionFromForm). */
  saved?: AuctionTerms | null;
  /** The product and its seller, when editing a published auction: its bids can be voided. */
  productId?: string | null;
  seller?: string | null;
}) {
  const now = useNow(30_000);
  const running = !!saved && now >= saved.start && now < saved.end;
  const ended = !!saved && now >= saved.end;
  const set = <K extends keyof AuctionFormValues>(key: K, next: AuctionFormValues[K]) => onChange({ ...value, [key]: next });
  const endIn = (days: number) => set("end", endAfter(value.start, days));
  // Starts now (an empty start: when it is published) or at a date (Simon, 2026-10-24: "select starts now").
  const [startsLater, setStartsLater] = useState(() => !!value.start.trim());
  const startNow = () => {
    setStartsLater(false);
    set("start", "");
  };
  const startLater = () => {
    setStartsLater(true);
    // The next full hour, to change from.
    if (!value.start.trim()) set("start", toLocalInput(Math.ceil((Date.now() + 1) / 3_600_000) * 3_600_000));
  };
  return (
    <Box sx={{ display: "flex", flexDirection: "column", gap: 2 }}>
      {running && <Alert severity="info">{t("Bidding has started, so its terms stay as bidders saw them: only the end can move, to later.")}</Alert>}
      {ended && (
        <Alert severity="info">
          {t("This auction has ended. Leave its terms as they are to keep its result, or run it again: choose Starts now (or a new date) and set a new end; earlier bids then no longer count.")}
        </Alert>
      )}
      <TextField
        label={t("Starting bid")}
        value={value.startingBid}
        onChange={(e) => set("startingBid", sanitizeAmountInput(e.target.value))}
        required
        fullWidth
        disabled={running}
        helperText={t("The lowest first bid. Each bid after it must beat the last by a small step.")}
        slotProps={qortSlot}
      />
      <Box>
        <Typography id="auction-starts-label" variant="body2" color="text.secondary" sx={{ mb: 0.75 }}>
          {t("Starts")}
        </Typography>
        <ToggleButtonGroup
          exclusive
          value={startsLater ? "later" : "now"}
          onChange={(_, next: "now" | "later" | null) => (next === "now" ? startNow() : next === "later" ? startLater() : undefined)}
          aria-labelledby="auction-starts-label"
          disabled={running}
          sx={{ flexWrap: "wrap", "& .MuiToggleButton-root": { minHeight: 44, px: 2, textTransform: "none" } }}
        >
          <ToggleButton value="now">{t("Now")}</ToggleButton>
          <ToggleButton value="later">{t("At a date")}</ToggleButton>
        </ToggleButtonGroup>
        {!startsLater && (
          <Typography variant="body2" color="text.secondary" sx={{ mt: 0.75 }}>
            {t("Bidding opens as soon as you publish it.")}
          </Typography>
        )}
      </Box>
      {/* A day and a time each: one moment per row, so the day reads whole. */}
      <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: "minmax(0, 1fr)" }}>
        {startsLater && (
          <DateTimeField label={t("Starts at")} value={value.start} onChange={(start) => set("start", start)} min={toLocalInput(now)} required disabled={running} />
        )}
        <DateTimeField label={tc("date", "Ends")} value={value.end} onChange={(end) => set("end", end)} min={toLocalInput(now)} required />
      </Box>
      <Box sx={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 1 }}>
        <Typography variant="body2" color="text.secondary">
          {t("Runs for")}
        </Typography>
        {DURATIONS.map((days) => (
          <Button key={days} variant="outlined" color="inherit" size="small" onClick={() => endIn(days)} sx={{ minHeight: 44 }}>
            {tn(days, "{n} day", "{n} days")}
          </Button>
        ))}
      </Box>
      <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { xs: "minmax(0, 1fr)", sm: "minmax(0, 1fr) minmax(0, 1fr)" } }}>
        <TextField
          label={t("Reserve price")}
          value={value.reserve}
          onChange={(e) => set("reserve", sanitizeAmountInput(e.target.value))}
          fullWidth
          disabled={running}
          helperText={t("Optional. The least you sell for; bidders only see whether it's reached.")}
          slotProps={qortSlot}
        />
        <TextField
          label={t("Buy-now price")}
          value={value.buyNow}
          onChange={(e) => set("buyNow", sanitizeAmountInput(e.target.value))}
          fullWidth
          disabled={running}
          helperText={t("Optional. A bid of this much wins at once.")}
          slotProps={qortSlot}
        />
      </Box>
      <TextField
        select
        label={t("A late bid extends the auction by")}
        value={value.extendMinutes}
        onChange={(e) => set("extendMinutes", e.target.value)}
        fullWidth
        disabled={running}
        helperText={t("A bid in the last minutes moves the end, so no one wins by bidding at the last second.")}
        slotProps={{ select: { MenuProps: selectMenuProps } }}
      >
        {EXTENDS.map((minutes) => (
          <MenuItem key={minutes} value={String(minutes)}>
            {minutes === 0 ? t("Off") : tn(minutes, "{n} minute", "{n} minutes")}
          </MenuItem>
        ))}
      </TextField>
      {saved && productId && seller && now >= saved.start && (
        <VoidBids productId={productId} seller={seller} terms={saved} voided={value.voided ?? []} onChange={(voided) => set("voided", voided)} />
      )}
      <Typography variant="body2" color="text.secondary">
        {t("Bids and the winner's payment are in QORT. Each bid is a small publish on QDN by the bidder. Q-Shop, the original app, shows this product as out of stock, so it can't be bought there at a fixed price.")}
      </Typography>
    </Box>
  );
}
