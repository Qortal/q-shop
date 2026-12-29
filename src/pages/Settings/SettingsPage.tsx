/**
 * Settings (https://github.com/SJQortal/Q-Apps-Plus/blob/main/docs/DESIGN.md → Settings page): Account, Appearance, Shopping,
 * Sync and About, in that order. Every choice applies at once and is kept on
 * this device; Sync saves the theme and preferred coin to QDN only when asked.
 */
import { Suspense, useId, useState, type ReactNode } from "react";
import { useDispatch, useSelector } from "react-redux";
import { Box, Button, Dialog, DialogTitle, IconButton, Switch, TextField, Tooltip, Typography, MenuItem } from "@mui/material";
import { setShowNames, useShowNames } from "../../utils/namesSetting";
import { setShowBalance, useShowBalance } from "../../wallet/balances";
import { setShowSellBanner, useShowSellBanner } from "../../utils/sellBannerSetting";
import { styled } from "@mui/material/styles";
import CloudDownloadOutlinedIcon from "@mui/icons-material/CloudDownloadOutlined";
import CloudUploadOutlinedIcon from "@mui/icons-material/CloudUploadOutlined";
import ContentCopyOutlinedIcon from "@mui/icons-material/ContentCopyOutlined";
import HistoryOutlinedIcon from "@mui/icons-material/HistoryOutlined";
import OpenInNewOutlinedIcon from "@mui/icons-material/OpenInNewOutlined";
import PersonOffOutlinedIcon from "@mui/icons-material/PersonOffOutlined";
import { ThemePicker, useHubTheme } from "../../hub-theme";
import type { RootState } from "../../state/store";
import { setPreferredCoin } from "../../state/features/storeSlice";
import { setNotification } from "../../state/features/notificationsSlice";
import { BlockedNamesModal } from "../../components/common/BlockedNamesModal/BlockedNamesModal";
import { ChangelogDialog } from "../../components/common/ChangelogDialog";
import { BottomSheet } from "../../components/common/mobile/BottomSheet";
import { NameAvatar } from "../../components/common/NameAvatar";
import { Page, PageHeader } from "../../components/layout/Page";
import { NameSwitcher } from "../../components/layout/NameSwitcher";
import { useShellActions } from "../../components/layout/shellState";
import { APP_VERSION } from "../../constants/changelog";
import { openWalkthrough } from "../../onboarding/Walkthrough";

// Opened now and then: loaded the first time (onboarding/HelpDialog.tsx, delivery/PlacePickerDialog.tsx).
const HelpDialog = lazyWithRetry(() => import("../../onboarding/HelpDialog").then((m) => ({ default: m.HelpDialog })));
const PlacePickerDialog = lazyWithRetry(() => import("../../delivery/PlacePickerDialog").then((m) => ({ default: m.PlacePickerDialog })));
import {
  APP_NAME,
  ORIGINAL_APP_LINK,
  ORIGINAL_APP_NAME,
  REPO_URL,
  PLUS_REPO_URL,
} from "../../constants/plus";
import { COINS, coinLabel, type CoinTicker } from "../../money/coins";
import { isHubDecline, isHubTimeout } from "../../qdn/hubErrors";
import { PHONE_MEDIA, usePhoneLayout } from "../../hooks/usePhoneLayout";
import { useSwitchActiveName } from "../../hooks/useUserAccount";
import { copyText } from "../../utils/clipboard";
import { collectSettingsSnapshot, fetchSettingsFromQdn, publishSettingsToQdn } from "../../utils/settingsQdn";
import { isProductView, setProductView, useProductView } from "../../utils/productView";
import { selectMenuProps } from "../../components/common/menuStyle";
import { saveDelivery, savedDelivery } from "../Cart/delivery";
import { pickedBuyerPlace, placeLabel, setBuyerPlace, useBuyerPlace } from "../../delivery/buyerPlace";
import { showShop, useHiddenShops } from "../../discovery/hiddenShops";
import { lazyWithRetry } from "../../utils/lazyWithRetry";
import { namedAfterOwner } from "../../shop/owner";
import { chooseLanguage, hostLanguage, useChosenLanguage, useLanguageMissing } from "../../i18n/language";
import { APP_LANGUAGES } from "../../i18n/languages";
import { t, tc, tn } from "../../i18n/i18n";
import { T } from "../../i18n/T";

/** The coins a buyer can prefer, in the order the shops offer them. */
export const PREFERRED_COINS: CoinTicker[] = ["QORT", "ARRR"];

const SectionTitle = styled("h2")(({ theme }) => ({
  margin: theme.spacing(0, 0, 1),
  fontSize: 12,
  fontWeight: 700,
  letterSpacing: "0.08em",
  textTransform: "uppercase",
  color: theme.palette.text.secondary,
}));

const Card = styled("div")(({ theme }) => ({
  backgroundColor: theme.palette.background.paper,
  border: `1px solid ${theme.palette.divider}`,
  borderRadius: theme.shape.borderRadius,
  padding: theme.spacing(0.5, 2),
}));

/** A setting: what it is on the left, its control on the right (below it on narrow screens). */
const Row = styled("div")(({ theme }) => ({
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  gap: theme.spacing(1, 2),
  flexWrap: "wrap",
  padding: theme.spacing(1.5, 0),
  "& + &": { borderTop: `1px solid ${theme.palette.divider}` },
}));

const RowText = styled("div")({ flex: "1 1 240px", minWidth: 0 });

const Buttons = styled("div")(({ theme }) => ({
  display: "flex",
  gap: theme.spacing(1),
  flexWrap: "wrap",
  [`@media ${PHONE_MEDIA}`]: { "& .MuiButton-root": { minHeight: 44 } },
}));

function Section({ title, children }: { title: string; children: ReactNode }) {
  const id = useId();
  return (
    <Box component="section" aria-labelledby={id} sx={{ mb: 3 }}>
      <SectionTitle id={id}>{title}</SectionTitle>
      <Card>{children}</Card>
    </Box>
  );
}

function RowLabel({ title, children, id }: { title: string; children?: ReactNode; id?: string }) {
  return (
    <RowText>
      <Typography id={id} sx={{ fontWeight: 600, fontSize: 16 }}>
        {title}
      </Typography>
      {children && (
        <Typography variant="body2" color="text.secondary" sx={{ fontSize: 14, mt: 0.25 }}>
          {children}
        </Typography>
      )}
    </RowText>
  );
}

/** "QBuyeR…7b1d0e": enough to recognise an address at a glance. */
export function shortAddress(address: string): string {
  return address.length > 14 ? `${address.slice(0, 6)}…${address.slice(-6)}` : address;
}

/** What Restore brought back, as a whole sentence. */
function restoredText(theme: boolean, coin: boolean, view: boolean): string {
  if (theme && coin && view) return t("Restored your theme, preferred coin and product view from QDN.");
  if (theme && coin) return t("Restored your theme and preferred coin from QDN.");
  if (theme && view) return t("Restored your theme and product view from QDN.");
  if (coin && view) return t("Restored your preferred coin and product view from QDN.");
  if (theme) return t("Restored your theme from QDN.");
  return coin ? t("Restored your preferred coin from QDN.") : t("Restored your product view from QDN.");
}

export function SettingsPage() {
  const dispatch = useDispatch();
  const phone = usePhoneLayout();
  const { signIn, authenticating } = useShellActions();
  const user = useSelector((state: RootState) => state.auth.user);
  const preferredCoin = useSelector((state: RootState) => state.store.preferredCoin);
  // The address checkout kept for this name, if the buyer ticked it (pages/Cart/delivery.ts).
  const [forgotFor, setForgotFor] = useState<string | null>(null);
  const savedAddress = user?.name && forgotFor !== user.name ? savedDelivery(user.name) : null;
  const productView = useProductView();
  const { uiTheme, setUiTheme } = useHubTheme();
  const switchName = useSwitchActiveName();
  const [blockedOpen, setBlockedOpen] = useState(false);
  const { list: hiddenShops } = useHiddenShops();
  const [changelogOpen, setChangelogOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  // The buyer's country for delivery prices before checkout (delivery/buyerPlace.ts).
  const buyerPlace = useBuyerPlace(user?.name || undefined);
  const pickedPlace = buyerPlace ? pickedBuyerPlace() : null;
  const [pickingPlace, setPickingPlace] = useState(false);
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const [syncBusy, setSyncBusy] = useState<"save" | "restore" | null>(null);
  const [syncNote, setSyncNote] = useState<string | null>(null);
  const [copyFailed, setCopyFailed] = useState<string | null>(null);
  const coinFieldId = useId();
  const viewFieldId = useId();
  const languageFieldId = useId();
  const chosenLanguage = useChosenLanguage();
  const languageMissing = useLanguageMissing();
  const namesFieldId = useId();
  const showNames = useShowNames();
  const balanceFieldId = useId();
  const showSellBanner = useShowSellBanner();
  const sellBannerFieldId = useId();
  const showBalance = useShowBalance();

  const name = user?.name || "";
  const names = (user?.names ?? []).map((n) => n.name).filter(Boolean);
  const closeSwitcher = () => setSwitcherOpen(false);

  const copy = async (text: string, copied: string) => {
    if (await copyText(text)) {
      setCopyFailed(null);
      dispatch(setNotification({ msg: copied, alertType: "success" }));
    } else {
      // Show the whole text, selectable, for a manual copy (the links are shown whole already).
      setCopyFailed(text);
      dispatch(setNotification({ msg: t("Couldn't copy here. Select the text and copy it yourself."), alertType: "info" }));
    }
  };

  const saveToQdn = async () => {
    if (!name) return;
    setSyncBusy("save");
    try {
      await publishSettingsToQdn(name, collectSettingsSnapshot(uiTheme, preferredCoin, productView, showNames));
      setSyncNote(t("Saved to QDN under {name}.", { name }));
      dispatch(setNotification({ msg: t("Settings saved to QDN"), alertType: "success" }));
    } catch (error) {
      if (isHubDecline(error)) setSyncNote(t("Save cancelled in Hub."));
      else if (isHubTimeout(error))
        setSyncNote(t("Hub didn't answer in time. If you confirmed the save, it will show up on QDN in a few minutes."));
      else {
        setSyncNote(t("The save failed; try again in a moment."));
        dispatch(setNotification({ msg: t("Could not save settings to QDN"), alertType: "error" }));
      }
    } finally {
      setSyncBusy(null);
    }
  };

  const restoreFromQdn = async () => {
    if (!name) return;
    setSyncBusy("restore");
    try {
      const result = await fetchSettingsFromQdn(name);
      if (result.kind === "none") {
        setSyncNote(t("No settings saved on QDN for {name} yet.", { name }));
        return;
      }
      if (result.kind === "not-local") {
        setSyncNote(t("Your saved settings haven't reached this node yet. Try Restore again in a minute."));
        return;
      }
      if (result.kind === "error") {
        setSyncNote(t("Couldn't reach your node. Try again in a moment."));
        return;
      }
      const { theme, preferredCoin: coin, productView: view, showNames: names } = result.snapshot;
      if (!theme && !coin && !view) {
        setSyncNote(t("The saved settings are from a newer version; nothing here changed."));
        return;
      }
      if (theme) setUiTheme(theme);
      if (coin) dispatch(setPreferredCoin(coin));
      if (view) setProductView(view);
      if (typeof names === "boolean") setShowNames(names);
      setSyncNote(restoredText(!!theme, !!coin, !!view));
      dispatch(setNotification({ msg: t("Settings restored from QDN"), alertType: "success" }));
    } finally {
      setSyncBusy(null);
    }
  };

  const coinOptions: string[] = PREFERRED_COINS.includes(preferredCoin as CoinTicker)
    ? PREFERRED_COINS
    : [...PREFERRED_COINS, preferredCoin];

  const switcher = (
    <NameSwitcher
      names={names}
      activeName={name || null}
      onPick={(picked) => {
        switchName(picked);
        closeSwitcher();
      }}
      autoFocusSearch={!phone}
      onEscape={closeSwitcher}
      // Phones: room in the 85dvh sheet for its title and the field. Desktop: two rows at least.
      maxListHeight={
        phone
          ? "min(55dvh, 440px, max(88px, calc(85dvh - 127px)))"
          : "max(88px, min(420px, calc(var(--qshare-app-height, 100dvh) - 200px)))"
      }
    />
  );

  return (
    <Page width="form">
      <PageHeader title={t("Settings")} />

      <Section title={t("Account")}>
        {name ? (
          <Row>
            <Box sx={{ display: "flex", alignItems: "center", gap: 1.5, minWidth: 0, flex: "1 1 240px" }}>
              <NameAvatar name={name} size={40} eager />
              <Box sx={{ minWidth: 0 }}>
                <Typography sx={{ fontWeight: 700, overflowWrap: "anywhere" }}>{name}</Typography>
                <Typography variant="body2" color="text.secondary" sx={{ fontSize: 14 }}>
                  {t("The name you shop and sell as")}
                </Typography>
              </Box>
            </Box>
            {names.length > 1 && (
              <Buttons>
                <Button variant="outlined" aria-haspopup="dialog" onClick={() => setSwitcherOpen(true)}>
                  {t("Switch name")}
                </Button>
              </Buttons>
            )}
          </Row>
        ) : (
          <Row>
            <RowLabel title={user ? t("No Qortal name") : t("Not signed in")}>
              {user
                ? t("You are signed in without a Qortal name. Register one in Hub to buy or sell.")
                : t("Sign in with Qortal to buy, sell and see your orders. You can browse shops without signing in.")}
            </RowLabel>
            {!user && (
              <Buttons>
                <Button variant="contained" onClick={signIn} disabled={authenticating}>
                  {authenticating ? t("Signing in…") : t("Sign in")}
                </Button>
              </Buttons>
            )}
          </Row>
        )}
        {user?.address && (
          <Row>
            <RowLabel title={t("Address")} />
            <Box sx={{ display: "flex", alignItems: "center", gap: 0.5, minWidth: 0 }}>
              <Typography
                component="span"
                title={user.address}
                sx={{ fontFamily: "monospace", fontSize: 14, overflowWrap: "anywhere" }}
              >
                {copyFailed === user.address ? user.address : shortAddress(user.address)}
              </Typography>
              <Tooltip title={t("Copy address")}>
                <IconButton
                  aria-label={t("Copy address")}
                  onClick={() => copy(user.address, t("Address copied"))}
                  sx={{ minWidth: 44, minHeight: 44 }}
                >
                  <ContentCopyOutlinedIcon fontSize="small" />
                </IconButton>
              </Tooltip>
            </Box>
          </Row>
        )}
      </Section>
      {phone ? (
        <BottomSheet open={switcherOpen} onClose={closeSwitcher} title={t("Switch name")}>
          {switcher}
        </BottomSheet>
      ) : (
        <Dialog open={switcherOpen} onClose={closeSwitcher} maxWidth="xs" fullWidth aria-labelledby="switch-name-title">
          <DialogTitle id="switch-name-title">{t("Switch name")}</DialogTitle>
          <Box sx={{ pb: 1 }}>{switcher}</Box>
        </Dialog>
      )}

      <Section title={t("Appearance")}>
        <Box sx={{ py: 1.5 }}>
          <RowLabel title={t("Theme")}>
            {t("Hub 3.0 and Q-Shop Classic follow Hub's light or dark mode; Black and White keep their own. Saved on this device.")}
          </RowLabel>
          <ThemePicker />
        </Box>
        <Row>
          <RowLabel title={t("Language")} id={`${languageFieldId}-title`}>
            {t("Shops, products and messages stay in the language their author wrote. Saved on this device.")}
          </RowLabel>
          <TextField
            select
            size="small"
            id={languageFieldId}
            label={t("Language")}
            value={chosenLanguage || "hub"}
            onChange={(event) => chooseLanguage(event.target.value === "hub" ? "" : event.target.value)}
            error={languageMissing}
            helperText={languageMissing ? t("This language didn't load. Your node may be busy; trying again.") : undefined}
            slotProps={{ select: { MenuProps: selectMenuProps }, root: { "data-language-field": "" } as object }}
            sx={{ minWidth: 200 }}
          >
            <MenuItem value="hub">{t("As in Hub ({language})", { language: APP_LANGUAGES[hostLanguage()] })}</MenuItem>
            {Object.entries(APP_LANGUAGES).map(([code, name]) => (
              <MenuItem key={code} value={code} lang={code}>
                {name}
              </MenuItem>
            ))}
          </TextField>
        </Row>
        <Row>
          <RowLabel title={t("Product lists")} id={`${viewFieldId}-title`}>
            {t("Shop pages and Products as a grid of pictures, or a list with more of each product. Automatic shows a list on phones and a grid elsewhere.")}
          </RowLabel>
          <TextField
            select
            size="small"
            id={viewFieldId}
            label={t("Show as")}
            value={productView}
            onChange={(event) => isProductView(event.target.value) && setProductView(event.target.value)}
            slotProps={{ select: { MenuProps: selectMenuProps } }}
            sx={{ minWidth: 200 }}
          >
            <MenuItem value="auto">{t("Automatic")}</MenuItem>
            <MenuItem value="grid">{t("Grid")}</MenuItem>
            <MenuItem value="list">{tc("noun", "List")}</MenuItem>
          </TextField>
        </Row>
      </Section>

      <Section title={t("Shopping")}>
        <Row>
          <RowLabel title={t("Preferred coin")} id={`${coinFieldId}-title`}>
            {t("Prices on shop pages show, and you pay, in this coin when the shop accepts it; otherwise in QORT.")}
          </RowLabel>
          <TextField
            select
            size="small"
            id={coinFieldId}
            label={t("Coin")}
            value={preferredCoin}
            onChange={(event) => dispatch(setPreferredCoin(event.target.value))}
            slotProps={{ select: { MenuProps: selectMenuProps } }}
            sx={{ minWidth: 200 }}
          >
            {coinOptions.map((coin) => (
              <MenuItem key={coin} value={coin}>
                {COINS[coin as CoinTicker]?.label ?? coinLabel(coin)}
              </MenuItem>
            ))}
          </TextField>
        </Row>
        <Row>
          <RowLabel title={t("Names for sale")} id={`${namesFieldId}-title`}>
            {t("The Names tab, where Qortal names are bought, sold and auctioned. Off hides it.")}
          </RowLabel>
          <Switch
            checked={showNames}
            onChange={(_, on) => setShowNames(on)}
            slotProps={{ input: { "aria-labelledby": `${namesFieldId}-title` } }}
          />
        </Row>
        <Row>
          <RowLabel title={t("Balance in the header")} id={`${balanceFieldId}-title`}>
            {t("Your QORT beside the cart, with ARRR and the Q-Assets shops take a tap away. Off hides it (on this device), say while sharing your screen.")}
          </RowLabel>
          <Switch
            checked={showBalance}
            onChange={(_, on) => setShowBalance(on)}
            slotProps={{ input: { "aria-labelledby": `${balanceFieldId}-title` } }}
          />
        </Row>
        <Row>
          <RowLabel title={t("Open your own shop")} id={`${sellBannerFieldId}-title`}>
            {t("“Have something to sell?” at the top of Shops, while your name has no shop. Its X turns it off (on this device).")}
          </RowLabel>
          <Switch
            checked={showSellBanner}
            onChange={(_, on) => setShowSellBanner(on)}
            slotProps={{ input: { "aria-labelledby": `${sellBannerFieldId}-title` } }}
          />
        </Row>
        <Row>
          <RowLabel title={t("Country for delivery prices")}>
            {!buyerPlace
              ? t("Choose it to see what delivery costs on product pages and in your cart, before checkout.")
              : pickedPlace
                ? t("{place}: product pages and your cart show what delivery costs there. Kept in this browser only.", { place: placeLabel(buyerPlace) })
                : t("{place} (your saved address's): product pages and your cart show what delivery costs there. Kept in this browser only.", { place: placeLabel(buyerPlace) })}
          </RowLabel>
          <Buttons>
            <Button variant="outlined" onClick={() => setPickingPlace(true)}>
              {buyerPlace ? t("Change") : t("Choose country")}
            </Button>
            {pickedPlace && (
              <Button variant="outlined" onClick={() => setBuyerPlace(null)}>
                {t("Forget it")}
              </Button>
            )}
          </Buttons>
        </Row>
        {pickingPlace && (
          <Suspense fallback={null}>
            <PlacePickerDialog place={buyerPlace} onClose={() => setPickingPlace(false)} />
          </Suspense>
        )}
        {savedAddress && (
          <Row>
            <RowLabel title={t("Saved delivery address")}>
              {t("{address}: kept in this browser for {name}'s next checkout (other Q-Apps in this Hub can read it).", {
                address: [savedAddress.streetAddress, savedAddress.city, savedAddress.country].filter(Boolean).join(", "),
                name,
              })}
            </RowLabel>
            <Buttons>
              <Button
                variant="outlined"
                onClick={() => {
                  if (!user?.name) return;
                  saveDelivery(user.name, null);
                  setForgotFor(user.name);
                }}
              >
                {t("Forget it")}
              </Button>
            </Buttons>
          </Row>
        )}
        <Row>
          <RowLabel title={t("Blocked names")}>{t("The block list Q-Shop shares with Q-Blog.")}</RowLabel>
          <Buttons>
            <Button
              variant="outlined"
              startIcon={<PersonOffOutlinedIcon />}
              onClick={() => setBlockedOpen(true)}
              disabled={!user}
            >
              {t("Manage")}
            </Button>
          </Buttons>
        </Row>
        {hiddenShops.length > 0 && (
          // Shops hidden from the lists on this device (discovery/hiddenShops.ts).
          <Row>
            <RowLabel title={t("Hidden shops")}>
              {tn(hiddenShops.length, "{n} shop isn't listed in Shops or Products on this device.", "{n} shops aren't listed in Shops or Products on this device.")}
            </RowLabel>
            <Box component="ul" aria-label={t("Hidden shops")} sx={{ listStyle: "none", m: 0, p: 0, display: "flex", flexDirection: "column", gap: 1, width: "100%" }}>
              {hiddenShops.map((shop) => (
                <Box component="li" key={`${shop.owner}\n${shop.shortStoreId}`} sx={{ display: "flex", alignItems: "center", gap: 1, flexWrap: "wrap" }}>
                  <Typography sx={{ flex: "1 1 160px", minWidth: 0, overflowWrap: "anywhere" }}>
                    {namedAfterOwner(shop.title, shop.owner) ? (
                      shop.title || shop.shortStoreId
                    ) : (
                      <T
                        text="{shop} <by>by {owner}</by>"
                        tags={{ by: (x) => <Box component="span" sx={{ color: "text.secondary" }}>{x}</Box> }}
                        vars={{ shop: shop.title || shop.shortStoreId, owner: shop.owner }}
                      />
                    )}
                  </Typography>
                  <Button variant="outlined" onClick={() => showShop(shop.owner, shop.shortStoreId)} aria-label={t("Show again: {shop}", { shop: shop.title || shop.shortStoreId })} sx={{ minHeight: 44 }}>
                    {t("Show again")}
                  </Button>
                </Box>
              ))}
            </Box>
          </Row>
        )}
      </Section>

      <Section title={t("Sync")}>
        <Row>
          <RowLabel title={t("Settings on QDN")}>
            {t("Save your theme, preferred coin and product view under your name, so another device can restore them. Saving publishes a small document: Hub asks you to confirm, and the usual fee applies.")}
          </RowLabel>
          <Buttons>
            <Button
              variant="outlined"
              startIcon={<CloudDownloadOutlinedIcon />}
              onClick={restoreFromQdn}
              disabled={!name || syncBusy !== null}
            >
              {syncBusy === "restore" ? t("Restoring…") : t("Restore")}
            </Button>
            <Button
              variant="contained"
              startIcon={<CloudUploadOutlinedIcon />}
              onClick={saveToQdn}
              disabled={!name || syncBusy !== null}
            >
              {syncBusy === "save" ? t("Saving…") : t("Save to QDN")}
            </Button>
          </Buttons>
        </Row>
        {/* Always in the page, so screen readers hear each new line. */}
        <Typography variant="body2" role="status" sx={{ fontSize: 14, pb: syncNote ? 1.5 : 0 }}>
          {syncNote ?? ""}
        </Typography>
      </Section>

      <Section title={t("About")}>
        <Row>
          <RowLabel title={`${APP_NAME} ${APP_VERSION}`}>
            {t("Qortal's marketplace Q-App. Version 2 was built as Q-Shop+ by Simon James; it reads and writes the same shops, products, orders and reviews as earlier versions.")}
          </RowLabel>
          <Buttons>
            <Button variant="outlined" startIcon={<HistoryOutlinedIcon />} onClick={() => setChangelogOpen(true)}>
              {t("What's new")}
            </Button>
          </Buttons>
        </Row>
        <Row>
          <RowLabel title={t("Walkthrough")}>{t("A few steps through what {app} does, and how selling works.", { app: APP_NAME })}</RowLabel>
          <Buttons>
            <Button variant="outlined" onClick={() => openWalkthrough("welcome")}>
              {t("Show the walkthrough")}
            </Button>
            <Button variant="outlined" onClick={() => openWalkthrough("seller")}>
              {t("Seller guide")}
            </Button>
          </Buttons>
        </Row>
        <Row>
          <RowLabel title={t("Help")}>{t("Paying, delivery, what to do when something goes wrong, and selling, in short answers.")}</RowLabel>
          <Buttons>
            <Button variant="outlined" onClick={() => setHelpOpen(true)}>
              {t("Help")}
            </Button>
          </Buttons>
        </Row>
        {ORIGINAL_APP_LINK && (
          <Row>
            <RowLabel title={t("The original {app}", { app: ORIGINAL_APP_NAME })}>{t("Opens in a new Hub tab.")}</RowLabel>
            <Buttons>
              <Button variant="outlined" component="a" href={ORIGINAL_APP_LINK} startIcon={<OpenInNewOutlinedIcon />}>
                {t("Open {app}", { app: ORIGINAL_APP_NAME })}
              </Button>
            </Buttons>
          </Row>
        )}
        {[
          { label: t("Source"), url: REPO_URL, copyLabel: t("Copy the source link"), copied: t("The source link copied") },
          { label: t("Built as Q-Shop+ in"), url: PLUS_REPO_URL, copyLabel: t("Copy the Q-Shop+ link"), copied: t("The Q-Shop+ link copied") },
        ].map(({ label, url, copyLabel, copied }) => (
          <Row key={label}>
            <RowLabel title={label}>
              <Box component="span" sx={{ overflowWrap: "anywhere", userSelect: "all" }}>
                {url}
              </Box>
            </RowLabel>
            <Tooltip title={copyLabel}>
              <IconButton
                aria-label={copyLabel}
                onClick={() => copy(url, copied)}
                sx={{ minWidth: 44, minHeight: 44 }}
              >
                <ContentCopyOutlinedIcon fontSize="small" />
              </IconButton>
            </Tooltip>
          </Row>
        ))}
        <Typography variant="body2" color="text.secondary" sx={{ fontSize: 13, pb: 1.5 }}>
          {t("Hub doesn't open web links from apps; copy them into your browser.")}
        </Typography>
      </Section>

      {blockedOpen && <BlockedNamesModal open={blockedOpen} onClose={() => setBlockedOpen(false)} />}
      <ChangelogDialog open={changelogOpen} onClose={() => setChangelogOpen(false)} />
      {helpOpen && (
        <Suspense fallback={null}>
          <HelpDialog onClose={() => setHelpOpen(false)} />
        </Suspense>
      )}
    </Page>
  );
}

export default SettingsPage;
