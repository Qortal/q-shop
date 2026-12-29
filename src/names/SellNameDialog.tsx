/**
 * Selling one of the viewer's names: at a price on chain (SELL_NAME, as the
 * Names app sells), or by auction (names/auctions.ts: a listing published
 * under the name). The name's content goes with it, so the dialog says what
 * that is. The Names app's rules about primary names stay: the primary name
 * can't be sold while the account has other names, and selling an account's
 * only name warns about private groups' keys.
 */
import { useEffect, useRef, useState } from "react";
import { Alert, Autocomplete, Box, Button, FormControlLabel, InputAdornment, MenuItem, Radio, RadioGroup, Stack, TextField, ToggleButton, ToggleButtonGroup, Typography } from "@mui/material";
import { autocompletePaperProps } from "../components/common/menuStyle";
import ShortUniqueId from "short-unique-id";
import { ResponsiveDialog } from "../components/common/mobile";
import { NameAvatar } from "../components/common/NameAvatar";
import { selectMenuProps } from "../components/common/menuStyle";
import { auctionFromForm, defaultAuctionValues, parseAmount, sanitizeAmountInput, type AuctionFormValues } from "../seller/productDraft";
import { errorMessage, isHubDecline } from "../qdn/hubErrors";
import { invalidateQdnSearches } from "../qdn/search";
import { formatPrice } from "../money/pricing";
import { buildNameAuctionPublish, NAME_AUCTION_ID } from "./auctions";
import { sellName } from "./actions";
import { DateTimeField, dayKey } from "../components/common/DateTimeFields";
import { num } from "../i18n/format";
import { msg, t, tc, tn, tr } from "../i18n/i18n";

const auctionUid = new ShortUniqueId({ length: 8 });
/** Up to this many names are radio buttons; more are a list to search (an account had 92: Simon, from Hub). */
const RADIO_NAMES = 5;
export type NameSaleStatus = "free" | "forSale" | "auction" | "pending";

const STATUS_TEXT: Record<Exclude<NameSaleStatus, "free">, string> = {
  forSale: msg("already for sale"),
  auction: msg("in an auction"),
  pending: msg("waiting for the next block"),
};

export function SellNameDialog({
  names,
  primary,
  statusOf,
  address,
  initial,
  onClose,
  onSent,
}: {
  names: string[];
  /** The account's primary name. */
  primary: string | null;
  statusOf: (name: string) => NameSaleStatus;
  address: string;
  initial?: string | null;
  onClose: () => void;
  onSent: (message: string) => void;
}) {
  const blockedPrimary = (name: string) => name === primary && names.length > 1;
  const free = (name: string) => statusOf(name) === "free" && !blockedPrimary(name);
  const [chosen, setPicked] = useState<string>(() => (initial && free(initial) ? initial : names.find(free) ?? ""));
  // A name that can't be sold (it became pending, or listed elsewhere meanwhile) gives way to one that can.
  const picked = chosen && free(chosen) ? chosen : names.find(free) ?? "";
  const [how, setHow] = useState<"price" | "auction">("price");
  const [priceText, setPriceText] = useState("");
  const [auction, setAuction] = useState<AuctionFormValues>(() => defaultAuctionValues(Date.now()));
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  // A price that isn't one is said at the field itself, and the field takes the focus.
  const [priceProblem, setPriceProblem] = useState<string | null>(null);
  const priceRef = useRef<HTMLInputElement>(null);
  const problemRef = useRef<HTMLDivElement>(null);
  // Whatever went wrong comes into view, however long the dialog.
  useEffect(() => {
    if (problem) problemRef.current?.scrollIntoView?.({ block: "nearest", behavior: "smooth" });
  }, [problem]);
  const onlyName = picked === primary && names.length === 1;
  const whyNot = (name: string) => (blockedPrimary(name) ? t("your primary name: sell your other names first") : statusOf(name) !== "free" ? tr(STATUS_TEXT[statusOf(name) as Exclude<NameSaleStatus, "free">]) : null);

  const submit = async () => {
    if (busy || !picked) return;
    setProblem(null);
    if (how === "price") {
      const price = parseAmount(priceText);
      if (!(price > 0)) {
        setPriceProblem(t("Type the price in QORT."));
        priceRef.current?.focus();
        return;
      }
      setBusy(true);
      const result = await sellName(picked, price);
      setBusy(false);
      if (result.kind === "sent") onSent(t("Sent. {name} is for sale at {price} once the next block confirms it.", { name: picked, price: `${formatPrice(price)} QORT` }));
      else if (result.kind === "failed") setProblem(result.message);
      return;
    }
    const now = Date.now();
    const built = auctionFromForm(auction, now, null);
    if ("problem" in built) return setProblem(built.problem);
    setBusy(true);
    try {
      await qortalRequest(buildNameAuctionPublish({ name: picked, owner: address, uid: auctionUid(), terms: built.terms, now }) as never);
      invalidateQdnSearches((url) => url.includes(NAME_AUCTION_ID));
      setBusy(false);
      onSent(t("Your auction of {name} is published: it shows once QDN has it.", { name: picked }));
    } catch (error) {
      setBusy(false);
      if (!isHubDecline(error)) setProblem(errorMessage(error, t("Couldn't publish the auction. Try again.")));
    }
  };

  const setField = (key: keyof AuctionFormValues) => (value: string) => setAuction((prev) => ({ ...prev, [key]: value }));

  return (
    <ResponsiveDialog
      open
      onClose={onClose}
      title={t("Sell a name")}
      maxWidth="sm"
      busy={busy}
      actions={
        <>
          <Button color="inherit" onClick={onClose} disabled={busy}>
            {t("Cancel")}
          </Button>
          <Button variant="contained" onClick={() => void submit()} disabled={busy || !picked}>
            {busy ? t("Sending…") : how === "price" ? t("List it for sale") : t("Start the auction")}
          </Button>
        </>
      }
    >
      <Stack spacing={2.5}>
        <Box>
          <Typography id="sell-name-which" sx={{ fontWeight: 700, mb: 1 }}>
            {t("Which name")}
          </Typography>
          {names.length > RADIO_NAMES ? (
            <Autocomplete<string, false, true>
              disablePortal
              disableClearable
              autoHighlight
              options={names}
              value={picked || undefined}
              onChange={(_, value) => value && setPicked(value)}
              getOptionDisabled={(name) => !!whyNot(name)}
              slotProps={{ paper: autocompletePaperProps }}
              renderOption={(props, name) => {
                const { key, ...rest } = props as typeof props & { key: string };
                const why = whyNot(name) ?? (name === primary ? t("your primary name") : null);
                return (
                  <Box component="li" key={key} {...rest} sx={{ display: "flex", alignItems: "center", gap: 1.25 }}>
                    <NameAvatar name={name} size={28} />
                    <Box sx={{ minWidth: 0 }}>
                      <Typography sx={{ fontWeight: 600, overflowWrap: "anywhere" }}>{name}</Typography>
                      {why && (
                        <Typography variant="body2" color="text.secondary">
                          {why}
                        </Typography>
                      )}
                    </Box>
                  </Box>
                );
              }}
              renderInput={(params) => (
                <TextField
                  {...params}
                  label={t("Name ({n})", { n: num(names.length) })}
                  placeholder={t("Type to find it")}
                  slotProps={{ ...params.slotProps, inputLabel: { ...params.slotProps.inputLabel, shrink: true } }}
                />
              )}
            />
          ) : (
            <RadioGroup value={picked} onChange={(e) => setPicked(e.target.value)} aria-labelledby="sell-name-which">
              {names.map((name) => {
                const status = statusOf(name);
                const why = blockedPrimary(name) ? t("your primary name: sell your other names first") : status !== "free" ? tr(STATUS_TEXT[status]) : null;
                return (
                  <FormControlLabel
                    key={name}
                    value={name}
                    disabled={!!why}
                    control={<Radio />}
                    label={
                      <Box sx={{ display: "flex", alignItems: "center", gap: 1.25, minWidth: 0, py: 0.5 }}>
                        <NameAvatar name={name} size={32} />
                        <Box sx={{ minWidth: 0 }}>
                          <Typography sx={{ fontWeight: 600, overflowWrap: "anywhere" }}>{name}</Typography>
                          {(why || name === primary) && (
                            <Typography variant="body2" color="text.secondary">
                              {why ?? t("your primary name")}
                            </Typography>
                          )}
                        </Box>
                      </Box>
                    }
                    sx={{ m: 0, minHeight: 48 }}
                  />
                );
              })}
            </RadioGroup>
          )}
          {!picked && (
            <Typography variant="body2" color="text.secondary">
              {t("None of your names can be sold right now.")}
            </Typography>
          )}
        </Box>

        {picked && (
          <>
            <Box>
              <Typography variant="body2" color="text.secondary">
                {t("Everything published under {name} goes to its buyer with it, and you can't publish as {name} any more.", { name: picked })}
              </Typography>
            </Box>
            {onlyName && (
              <Alert severity="warning">
                {t(
                  "{name} is your only name, and your primary one. If you are an admin of a private group, selling it removes your keys for that group: have another admin re-encrypt the latest keys first.",
                  { name: picked }
                )}
              </Alert>
            )}
            <Box>
              <Typography id="sell-name-how" sx={{ fontWeight: 700, mb: 1 }}>
                {tc("to sell", "How")}
              </Typography>
              <ToggleButtonGroup
                exclusive
                value={how}
                onChange={(_, value: "price" | "auction" | null) => value && setHow(value)}
                aria-labelledby="sell-name-how"
                sx={{ "& .MuiToggleButton-root": { minHeight: 44, px: 2.5, textTransform: "none" } }}
              >
                <ToggleButton value="price">{t("At a price")}</ToggleButton>
                <ToggleButton value="auction">{t("Auction")}</ToggleButton>
              </ToggleButtonGroup>
            </Box>
            {how === "price" ? (
              <TextField
                label={t("Price")}
                value={priceText}
                inputRef={priceRef}
                autoFocus={!!initial}
                onChange={(e) => {
                  setPriceText(sanitizeAmountInput(e.target.value));
                  setPriceProblem(null);
                }}
                error={!!priceProblem}
                helperText={priceProblem ?? t("Listed on chain, as the Names app lists names: anyone can buy it at this price until you take it off sale. Hub shows the fee.")}
                slotProps={{ htmlInput: { inputMode: "decimal", autoComplete: "off" }, input: { endAdornment: <InputAdornment position="end">QORT</InputAdornment> } }}
                fullWidth
              />
            ) : (
              <Stack spacing={2}>
                <TextField
                  label={t("Starting bid")}
                  value={auction.startingBid}
                  onChange={(e) => setField("startingBid")(sanitizeAmountInput(e.target.value))}
                  slotProps={{ htmlInput: { inputMode: "decimal", autoComplete: "off" }, input: { endAdornment: <InputAdornment position="end">QORT</InputAdornment> } }}
                  fullWidth
                />
                <DateTimeField label={tc("date", "Ends")} value={auction.end} onChange={(end) => setField("end")(end)} min={dayKey(new Date())} helperText={t("Bidding opens when it's published.")} required />
                <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { xs: "1fr", sm: "1fr 1fr" } }}>
                  <TextField
                    label={t("Reserve (optional)")}
                    value={auction.reserve}
                    onChange={(e) => setField("reserve")(sanitizeAmountInput(e.target.value))}
                    helperText={t("The least you sell for; bidders only see whether it's met.")}
                    slotProps={{ htmlInput: { inputMode: "decimal", autoComplete: "off" }, input: { endAdornment: <InputAdornment position="end">QORT</InputAdornment> } }}
                  />
                  <TextField
                    label={t("Buy now (optional)")}
                    value={auction.buyNow}
                    onChange={(e) => setField("buyNow")(sanitizeAmountInput(e.target.value))}
                    helperText={t("A bid of this wins at once.")}
                    slotProps={{ htmlInput: { inputMode: "decimal", autoComplete: "off" }, input: { endAdornment: <InputAdornment position="end">QORT</InputAdornment> } }}
                  />
                </Box>
                <TextField
                  select
                  label={t("A late bid adds")}
                  value={auction.extendMinutes}
                  onChange={(e) => setField("extendMinutes")(e.target.value)}
                  slotProps={{ select: { MenuProps: selectMenuProps } }}
                  helperText={t("A bid in the last minutes moves the end, so no one wins by bidding at the last second.")}
                >
                  {["0", "2", "5", "10"].map((m) => (
                    <MenuItem key={m} value={m}>
                      {m === "0" ? t("Nothing (off)") : tn(Number(m), "{n} minute", "{n} minutes")}
                    </MenuItem>
                  ))}
                </TextField>
                <Typography variant="body2" color="text.secondary">
                  {t("The auction is published under {name}, so only its owner can run it. When it ends, you sign the sale over to the winner and they buy it here.", { name: picked })}
                </Typography>
              </Stack>
            )}
          </>
        )}
        {problem && (
          <Alert ref={problemRef} severity="error" role="alert">
            {problem}
          </Alert>
        )}
      </Stack>
    </ResponsiveDialog>
  );
}
