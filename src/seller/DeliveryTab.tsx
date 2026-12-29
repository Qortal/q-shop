/**
 * The seller's Delivery tab (delivery/model.ts): what delivery costs where,
 * in shipping profiles. General covers every product not in another
 * profile; each profile has its zones (countries and regions, US states) with
 * a price for the first item, what each extra item adds, and an amount from
 * which it's free, and its own products. Prices are in the shop's currency when it
 * prices in one (USD…), and QORT and ARRR follow from its rates; else in QORT.
 * Changes stay here until Publish sends the one document.
 */
import { useEffect, useMemo, useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import ShortUniqueId from "short-unique-id";
import { Alert, Box, Button, CircularProgress, IconButton, Paper, Skeleton, TextField, Typography } from "@mui/material";
import AddIcon from "@mui/icons-material/Add";
import EditOutlinedIcon from "@mui/icons-material/EditOutlined";
import DeleteOutlineOutlinedIcon from "@mui/icons-material/DeleteOutlineOutlined";
import LocalShippingOutlinedIcon from "@mui/icons-material/LocalShippingOutlined";
import type { RootState } from "../state/store";
import { setNotification } from "../state/features/notificationsSlice";
import { fiatPricingOf } from "../money/fiatPricing";
import { assetCoinId, shopAssets, type ShopAsset } from "../money/coins";
import { CoinIcon } from "../components/money/CoinIcon";
import { formatPrice } from "../money/pricing";
import { US, shippingCountriesOf, shippingStatesOf } from "../constants/shipping";
import { BASE_OPTION_NAME, MAX_OPTIONS, MAX_PROFILES, MAX_ZONES, OPTION_IDEAS, PICKUP_OPTION_NAME, deliveryMoney as money, shownOptionName, type DeliveryDoc, type DeliveryOption, type DeliveryProfile, type DeliveryRate, type DeliveryZone } from "../delivery/model";
import { fetchDeliveryDoc } from "../delivery/deliveryDoc";
import { deliveryDraftProblem, deliveryDrafts, publishDeliveryDraft } from "./sellerDrafts";
import { usePublishAsk, type PublishAsk } from "./usePendingChanges";
import { draftKey } from "./deviceDrafts";
import { DeliveryZoneDialog } from "./DeliveryZoneDialog";
import { DeliveryProductsDialog } from "./DeliveryProductsDialog";
import { ResponsiveDialog } from "../components/common/mobile";
import type { SellerRow } from "./productList";
import { NEW_PICKUP_PLACE, PickupPlaceFields } from "./PickupPlaceFields";
import { sameDelivery } from "./sameContent";
import StorefrontOutlinedIcon from "@mui/icons-material/StorefrontOutlined";
import { locale, t, tc, tn } from "../i18n/i18n";
import { shownShippingSummaryWithStates } from "../i18n/shipping";
import { T } from "../i18n/T";

const uid = new ShortUniqueId({ length: 8 });
const clock = () => Date.now();
const newId = () => uid();

/** "$5.00 · $1.00 each extra item · free from $100.00 · 30 BHC Coin + 5 each extra" */
export function zonePrice(zone: DeliveryRate, currency: string, assets: readonly ShopAsset[] = []): string {
  const parts = [zone.first > 0 ? money(zone.first, currency) : tc("price", "Free")];
  if (zone.extra) parts.push(t("{amount} each extra item", { amount: money(zone.extra, currency) }));
  if (zone.freeOver) parts.push(t("free from {amount}", { amount: money(zone.freeOver, currency) }));
  for (const asset of assets) {
    const fee = zone.assets?.[String(asset.id)];
    if (!fee) continue;
    const first = `${formatPrice(fee.first)} ${asset.name}`;
    parts.push(fee.extra ? t("{amount} + {extra} each extra", { amount: first, extra: formatPrice(fee.extra) }) : first);
  }
  return parts.join(" · ");
}

/** A pickup point (collected by the buyer) rather than a way of sending. */
const isPickup = (o: DeliveryOption) => !!o.pickup || !!o.place;

/** Edits the shop's options (shipping options and pickup points share the list, up to MAX_OPTIONS). */
function useOptionEdits(doc: DeliveryDoc, onChange: (doc: DeliveryDoc) => void) {
  const options = doc.options ?? [];
  const setOption = (id: string, patch: Partial<DeliveryOption>) =>
    onChange({
      ...doc,
      options: options.map((o) =>
        o.id === id ? { ...o, ...patch, name: (patch.name ?? o.name).slice(0, 40), ...(patch.note !== undefined && { note: patch.note.slice(0, 80) }) } : o
      ),
    });
  const addOption = (option: Omit<DeliveryOption, "id">) => onChange({ ...doc, options: [...options, { id: newId(), ...option }].slice(0, MAX_OPTIONS) });
  const removeOption = (id: string) => {
    // Its prices go from every zone too.
    const strip = (zones: DeliveryZone[]) =>
      zones.map((z) => {
        if (!z.rates?.[id]) return z;
        const rates = { ...z.rates };
        delete rates[id];
        const next: DeliveryZone = { ...z, rates };
        if (Object.keys(rates).length === 0) delete next.rates;
        return next;
      });
    const rest = options.filter((o) => o.id !== id);
    const next: DeliveryDoc = { ...doc, general: { zones: strip(doc.general.zones) }, profiles: doc.profiles.map((p) => ({ ...p, zones: strip(p.zones) })) };
    if (rest.length > 0) next.options = rest;
    else delete next.options;
    onChange(next);
  };
  return { options, full: options.length >= MAX_OPTIONS, setOption, addOption, removeOption };
}

/**
 * The ways of sending buyers pick from at checkout (delivery/model.ts): the
 * zones' own prices are the first (renamed here, "Standard" by default), and
 * others, each priced in the zones that offer it. Pickup points have their
 * own card (PickupPointsCard).
 */
function OptionsCard({ doc, onChange, disabled }: { doc: DeliveryDoc; onChange: (doc: DeliveryDoc) => void; disabled: boolean }) {
  const { options, full, setOption, addOption, removeOption } = useOptionEdits(doc, onChange);
  const sending = options.filter((o) => !isPickup(o));
  const setBase = (patch: Partial<{ name: string; note: string }>) => {
    const name = (patch.name ?? doc.base?.name ?? "").slice(0, 40);
    const note = (patch.note ?? doc.base?.note ?? "").slice(0, 80);
    const pickup = !!doc.base?.pickup;
    const rest = { ...doc };
    delete rest.base;
    onChange(
      name.trim() || note.trim() || pickup
        ? { ...rest, base: { name: name || BASE_OPTION_NAME, ...(note && { note }), ...(pickup && { pickup: true as const }) } }
        : rest
    );
  };
  const ideas = OPTION_IDEAS.filter((idea) => !options.some((o) => o.name.toLowerCase() === idea.toLowerCase()));
  return (
    <Paper component="section" aria-labelledby="delivery-options-title" variant="outlined" sx={{ p: { xs: 1.5, sm: 2 }, borderRadius: 2, display: "flex", flexDirection: "column", gap: 1.5 }}>
      <Box>
        <Typography id="delivery-options-title" component="h3" sx={{ fontWeight: 700, fontSize: 17 }}>
          {t("Delivery options")}
        </Typography>
        <Typography variant="body2" color="text.secondary">
          {t(
            "Buyers pick one at checkout. Your zones' prices below are the first option: buyers see it by your shipping profile's name (Posturin, say), or by this name for the General prices. Add others, like Express or Tracked, and price them in each zone that offers them."
          )}
        </Typography>
      </Box>
      <Box sx={{ display: "grid", gap: 1.5, gridTemplateColumns: { xs: "minmax(0, 1fr)", sm: "minmax(0, 1fr) minmax(0, 1.4fr) 44px" }, alignItems: "start" }}>
        <TextField
          label={t("First option")}
          value={doc.base?.name ?? ""}
          placeholder={shownOptionName(BASE_OPTION_NAME)}
          onChange={(e) => setBase({ name: e.target.value })}
          disabled={disabled}
          slotProps={{ htmlInput: { maxLength: 40 }, inputLabel: { shrink: true } }}
        />
        <TextField
          label={t("Note (optional)")}
          value={doc.base?.note ?? ""}
          placeholder={t("5–10 days")}
          onChange={(e) => setBase({ note: e.target.value })}
          disabled={disabled}
          slotProps={{ htmlInput: { maxLength: 80 }, inputLabel: { shrink: true } }}
        />
        <Box />
        {sending.map((o, i) => (
          <Box key={o.id} sx={{ display: "contents" }}>
            <TextField
              label={t("Option {number}", { number: i + 2 })}
              value={o.name}
              onChange={(e) => setOption(o.id, { name: e.target.value })}
              disabled={disabled}
              error={!o.name.trim()}
              helperText={!o.name.trim() ? t("Name it, or remove it") : undefined}
              slotProps={{ htmlInput: { maxLength: 40 }, inputLabel: { shrink: true } }}
            />
            <TextField
              label={t("Note (optional)")}
              value={o.note ?? ""}
              placeholder={t("1–3 days")}
              onChange={(e) => setOption(o.id, { note: e.target.value })}
              disabled={disabled}
              slotProps={{ htmlInput: { maxLength: 80 }, inputLabel: { shrink: true } }}
            />
            <IconButton aria-label={t("Remove the option {name}", { name: shownOptionName(o.name) || i + 2 })} onClick={() => removeOption(o.id)} disabled={disabled} sx={{ width: 44, height: 44, mt: 0.5 }}>
              <DeleteOutlineOutlinedIcon />
            </IconButton>
          </Box>
        ))}
      </Box>
      {!full && (
        <Box sx={{ display: "flex", alignItems: "center", gap: 1, flexWrap: "wrap" }}>
          <Button startIcon={<AddIcon />} onClick={() => addOption({ name: ideas[0] ?? `Option ${sending.length + 2}` /* published: in English, as its ideas are */ })} disabled={disabled} sx={{ minHeight: 44 }}>
            {t("Add an option")}
          </Button>
          {ideas.slice(0, 3).map((idea) => (
            <Button key={idea} variant="outlined" color="inherit" size="small" onClick={() => addOption({ name: idea })} disabled={disabled} sx={{ minHeight: 36 }}>
              {shownOptionName(idea)}
            </Button>
          ))}
        </Box>
      )}
      {sending.length > 0 && (
        <Typography variant="body2" color="text.secondary">
          {t("Open a zone to price each option there. An option a zone doesn't price isn't offered for it.")}
        </Typography>
      )}
    </Paper>
  );
}

/**
 * Pickup points (Simon: "just add the pickup without having to add the extra
 * shipping option"): places buyers collect their order, each with its
 * country, address, days and hours. Free for buyers in that country, not
 * priced by zone; checkout asks who collects it and how to reach them, no
 * address. Stored as options with `pickup` and `place` (delivery/model.ts).
 */
function PickupPointsCard({ doc, onChange, disabled }: { doc: DeliveryDoc; onChange: (doc: DeliveryDoc) => void; disabled: boolean }) {
  const { options, full, setOption, addOption, removeOption } = useOptionEdits(doc, onChange);
  const points = options.filter(isPickup);
  return (
    <Paper component="section" aria-labelledby="pickup-points-title" variant="outlined" sx={{ p: { xs: 1.5, sm: 2 }, borderRadius: 2, display: "flex", flexDirection: "column", gap: 1.5 }}>
      <Box>
        <Typography id="pickup-points-title" component="h3" sx={{ fontWeight: 700, fontSize: 17 }}>
          {t("Pickup points")}
        </Typography>
        <Typography variant="body2" color="text.secondary">
          {t("Places buyers collect their order themselves. They're free for buyers in their country, and checkout asks who collects it and how to reach them instead of an address.")}
        </Typography>
      </Box>
      {points.map((o, i) => (
        <Box key={o.id} sx={{ display: "grid", gap: 1.5, gridTemplateColumns: { xs: "minmax(0, 1fr) 44px", sm: "minmax(0, 1fr) minmax(0, 1.4fr) 44px" }, alignItems: "start" }}>
          <TextField
            label={points.length > 1 ? t("Pickup point {number}", { number: i + 1 }) : t("Pickup point")}
            value={o.name}
            onChange={(e) => setOption(o.id, { name: e.target.value })}
            disabled={disabled}
            error={!o.name.trim()}
            helperText={!o.name.trim() ? t("Name it, or remove it") : undefined}
            placeholder={t("Pick up at the market")}
            slotProps={{ htmlInput: { maxLength: 40 }, inputLabel: { shrink: true } }}
            sx={{ gridColumn: { xs: "1", sm: "auto" } }}
          />
          <TextField
            label={t("Note (optional)")}
            value={o.note ?? ""}
            placeholder={t("Ring at the side door")}
            onChange={(e) => setOption(o.id, { note: e.target.value })}
            disabled={disabled}
            slotProps={{ htmlInput: { maxLength: 80 }, inputLabel: { shrink: true } }}
            sx={{ gridColumn: { xs: "1", sm: "auto" }, gridRow: { xs: 2, sm: "auto" } }}
          />
          <IconButton
            aria-label={t("Remove the pickup point {name}", { name: shownOptionName(o.name) || i + 1 })}
            onClick={() => removeOption(o.id)}
            disabled={disabled}
            sx={{ width: 44, height: 44, mt: 0.5, gridColumn: { xs: 2, sm: "auto" }, gridRow: { xs: 1, sm: "auto" } }}
          >
            <DeleteOutlineOutlinedIcon />
          </IconButton>
          {o.place ? (
            <PickupPlaceFields place={o.place} onChange={(place) => setOption(o.id, { place })} disabled={disabled} name={shownOptionName(o.name)} />
          ) : (
            <Box sx={{ gridColumn: "1 / -1", mt: -1 }}>
              <Button size="small" onClick={() => setOption(o.id, { place: { ...NEW_PICKUP_PLACE } })} disabled={disabled} sx={{ minHeight: 44 }}>
                {t("Add the pickup address, days and hours")}
              </Button>
            </Box>
          )}
        </Box>
      ))}
      {full ? (
        <Typography variant="body2" color="text.secondary">
          {tn(MAX_OPTIONS + 1, "A shop has up to {n} delivery option or pickup point in all.", "A shop has up to {n} delivery options and pickup points in all.")}
        </Typography>
      ) : (
        <Button
          startIcon={<StorefrontOutlinedIcon />}
          onClick={() => addOption({ name: points.length ? `${PICKUP_OPTION_NAME} ${points.length + 1}` : PICKUP_OPTION_NAME, pickup: true, place: { ...NEW_PICKUP_PLACE } })}
          disabled={disabled}
          sx={{ alignSelf: "flex-start", minHeight: 44 }}
        >
          {t("Add a pickup point")}
        </Button>
      )}
    </Paper>
  );
}

/** The zone being edited (null: a new one), and a new one's starting places. */
type Editing = { profile: string | null; zone: DeliveryZone | null; start?: Pick<DeliveryZone, "name" | "countries" | "states"> } | null;

function ProfileNameDialog({ name: initial, onSave, onClose }: { name: string; onSave: (name: string) => void; onClose: () => void }) {
  const [name, setName] = useState(initial);
  const clean = name.trim().slice(0, 60);
  return (
    <ResponsiveDialog
      open
      onClose={onClose}
      title={t("Name the shipping profile")}
      maxWidth="xs"
      actions={
        <>
          <Button color="inherit" onClick={onClose}>
            {t("Cancel")}
          </Button>
          <Button variant="contained" disabled={!clean} onClick={() => onSave(clean)}>
            {t("Save name")}
          </Button>
        </>
      }
    >
      {/* Simon: "explain that it is what the customer will see". */}
      <Typography variant="body2" color="text.secondary" sx={{ pt: 1 }}>
        {t("Buyers see this name at checkout when they choose how it's delivered, with its price, and on their order. Call it what it is to them: the service, or the kind of delivery.")}
      </Typography>
      <TextField
        label={t("Name buyers see")}
        value={name}
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && clean) onSave(clean);
        }}
        autoFocus
        fullWidth
        helperText={t("Postbox, Tracked post, DHL Express, Courier…")}
        slotProps={{ htmlInput: { maxLength: 60 } }}
        sx={{ mt: 2 }}
      />
    </ResponsiveDialog>
  );
}

function ZoneRows({
  zones,
  currency,
  onEdit,
  onRemove,
  disabled,
  options = [],
  baseName,
}: {
  zones: DeliveryZone[];
  currency: string;
  onEdit: (zone: DeliveryZone) => void;
  onRemove: (zone: DeliveryZone) => void;
  disabled: boolean;
  /** The shop's other delivery options: each zone shows its price for those it offers. */
  options?: DeliveryOption[];
  baseName?: string;
}) {
  const assets = shopAssets(useSelector((state: RootState) => state.global.currentStore));
  if (zones.length === 0) {
    return (
      <Typography variant="body2" color="text.secondary">
        {t("No zones yet: delivery is free wherever the shop ships. Add a zone to charge for it.")}
      </Typography>
    );
  }
  return (
    <Box component="ul" sx={{ m: 0, p: 0, listStyle: "none" }}>
      {zones.map((zone, i) => {
        const where = shownShippingSummaryWithStates(zone.countries, zone.states ?? null);
        // A zone is called by where it goes ("The United States: Oregon"): zones have no names of their own (Simon, 2026-10-25).
        const title = where.charAt(0).toLocaleUpperCase(locale()) + where.slice(1);
        return (
          <Box component="li" key={zone.id} sx={{ display: "flex", alignItems: "center", gap: 1, py: 1, borderTop: i === 0 ? 0 : 1, borderColor: "divider" }}>
            <Box sx={{ flex: 1, minWidth: 0 }}>
              <Typography sx={{ fontWeight: 600, overflowWrap: "anywhere" }}>{title}</Typography>
              <Typography variant="body2">
                {options.length > 0 ? `${shownOptionName(baseName || BASE_OPTION_NAME)}: ` : ""}
                {zonePrice(zone, currency, assets)}
              </Typography>
              {options
                .filter((o) => zone.rates?.[o.id])
                .map((o) => (
                  <Typography key={o.id} variant="body2">
                    {shownOptionName(o.name)}: {zonePrice(zone.rates![o.id], currency, assets)}
                  </Typography>
                ))}
            </Box>
            <IconButton aria-label={t("Edit zone: {zone}", { zone: title })} onClick={() => onEdit(zone)} disabled={disabled} sx={{ width: 44, height: 44 }}>
              <EditOutlinedIcon />
            </IconButton>
            <IconButton aria-label={t("Remove zone: {zone}", { zone: title })} onClick={() => onRemove(zone)} disabled={disabled} sx={{ width: 44, height: 44 }}>
              <DeleteOutlineOutlinedIcon />
            </IconButton>
          </Box>
        );
      })}
    </Box>
  );
}

/**
 * How delivery is paid in each Q-Asset the shop takes: a zone's own price in
 * it (Edit zone → In Q-Assets), else the asset's setting in Edit shop
 * (money/assetRates.ts), which is changed there.
 */
function AssetsCard({ assets, onEditShop }: { assets: readonly ShopAsset[]; onEditShop?: () => void }) {
  if (assets.length === 0) return null;
  return (
    <Paper component="section" aria-label={t("Delivery in Q-Assets")} variant="outlined" sx={{ p: 2, borderRadius: 2, display: "flex", flexDirection: "column", gap: 1 }}>
      <Typography component="h3" sx={{ fontWeight: 700 }}>
        {t("Delivery in Q-Assets")}
      </Typography>
      <Typography variant="body2" color="text.secondary">
        {t("Give a zone its own price in a Q-Asset (Edit zone → In Q-Assets), or fill it from the trade portal. Delivery without one:")}
      </Typography>
      <Box component="ul" sx={{ m: 0, pl: 0, listStyle: "none", display: "flex", flexDirection: "column", gap: 0.75 }}>
        {assets.map((asset) => (
          <Box component="li" key={asset.id} sx={{ display: "flex", alignItems: "center", gap: 1 }}>
            <CoinIcon coin={assetCoinId(asset.id)} size={20} label={asset.name} />
            <Typography variant="body2">
              <T
                text={
                  asset.price?.from === "market"
                    ? "<b>{asset}</b>: converts at the Q-Assets trade portal price."
                    : asset.price?.from === "seller"
                      ? "<b>{asset}</b>: converts at your rate, 1 {asset} = {qort} QORT."
                      : "<b>{asset}</b>: can't be paid in {asset}."
                }
                tags={{ b: (x) => <strong>{x}</strong> }}
                vars={{ asset: asset.name, qort: asset.price?.from === "seller" ? formatPrice(asset.price.qort) : "" }}
              />
            </Typography>
          </Box>
        ))}
      </Box>
      {onEditShop && (
        <Button onClick={onEditShop} sx={{ alignSelf: "flex-start", minHeight: 44 }}>
          {t("Change in Edit shop")}
        </Button>
      )}
    </Paper>
  );
}

export function DeliveryTab({
  ready,
  publishAsk = null,
  onOpenTab,
}: {
  ready: boolean;
  publishAsk?: PublishAsk | null;
  /** Opens another seller tab (Edit shop for the Q-Assets' setting). */
  onOpenTab?: (tab: string, extra?: Record<string, string>) => void;
}) {
  const dispatch = useDispatch();
  const store = useSelector((state: RootState) => state.global.currentStore);
  const name = useSelector((state: RootState) => state.auth.user?.name);
  const dataContainer = useSelector((state: RootState) => state.global.dataContainer);
  const rows = useSelector((state: RootState) => state.global.listProducts.products) as SellerRow[];
  const pricing = useMemo(() => fiatPricingOf(dataContainer as object | null), [dataContainer]);
  const shopCurrency = pricing?.currency ?? "QORT";
  const owner = store?.owner || name || "";
  const storeId = store?.id ?? "";
  const [load, setLoad] = useState<{ key: string; status: "loading" | "ready" | "failed"; doc: DeliveryDoc | null }>({ key: "", status: "loading", doc: null });
  const [editing, setEditing] = useState<Editing>(null);
  const [choosing, setChoosing] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);
  const [publishing, setPublishing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  const key = `${owner}\n${storeId}\n${retry}`;

  useEffect(() => {
    if (!owner || !storeId) return;
    let alive = true;
    fetchDeliveryDoc(owner, storeId, { fresh: true }).then(
      (doc) => alive && setLoad({ key, status: "ready", doc }),
      () => alive && setLoad({ key, status: "failed", doc: null })
    );
    return () => {
      alive = false;
    };
  }, [owner, storeId, key]);

  const current = load.key === key ? load : { key, status: "loading" as const, doc: null };
  const saved = current.doc;
  const empty: DeliveryDoc = { v: 1, storeId, currency: shopCurrency, general: { zones: [] }, profiles: [], updated: 0 };
  // The draft is kept on this device until published or undone (seller/sellerDrafts.ts), whatever tab or page comes between.
  const dKey = draftKey(owner, storeId);
  const draft = deliveryDrafts.useDraft(dKey);
  const doc = draft ?? saved ?? empty;
  // Back to what's published: no draft left.
  const change = (next: DeliveryDoc) => deliveryDrafts.set(dKey, sameDelivery(next, saved ?? empty) ? null : next);
  /** The products in the other profiles than this one, with those profiles' names. */
  const elsewhere = (profileId: string) => {
    const map = new Map<string, string>();
    for (const p of doc.profiles) if (p.id !== profileId) for (const id of p.products) map.set(id, map.has(id) ? `${map.get(id)}, ${p.name}` : p.name);
    return map;
  };
  const choosingProfile = doc.profiles.find((p) => p.id === choosing);
  // The shop's products: a profile counts those still in it (one deleted since stays listed, harmlessly).
  const known = useMemo(() => new Set(rows.map((r) => r.productId)), [rows]);
  const productCount = (profile: DeliveryProfile) => {
    const n = rows.length ? profile.products.filter((id) => known.has(id)).length : profile.products.length;
    return tn(n, "{n} product", "{n} products");
  };

  const saveZone = (profileId: string | null, zone: DeliveryZone) => {
    const put = (zones: DeliveryZone[]) => (zones.some((z) => z.id === zone.id) ? zones.map((z) => (z.id === zone.id ? zone : z)) : [...zones, zone].slice(0, MAX_ZONES));
    change(
      profileId === null
        ? { ...doc, general: { zones: put(doc.general.zones) } }
        : { ...doc, profiles: doc.profiles.map((p) => (p.id === profileId ? { ...p, zones: put(p.zones) } : p)) }
    );
    setEditing(null);
  };
  const removeZone = (profileId: string | null, zone: DeliveryZone) =>
    change(
      profileId === null
        ? { ...doc, general: { zones: doc.general.zones.filter((z) => z.id !== zone.id) } }
        : { ...doc, profiles: doc.profiles.map((p) => (p.id === profileId ? { ...p, zones: p.zones.filter((z) => z.id !== zone.id) } : p)) }
    );
  const setProducts = (profileId: string, products: string[]) => {
    // A product can be in several profiles (each for its own countries): picking it here leaves it in the others.
    change({ ...doc, profiles: doc.profiles.map((p) => (p.id === profileId ? { ...p, products } : p)) });
    setChoosing(null);
  };
  const addProfile = () => {
    const profile: DeliveryProfile = { id: newId(), name: `Profile ${doc.profiles.length + 1}` /* published: in English */, products: [], zones: [] };
    change({ ...doc, profiles: [...doc.profiles, profile] });
    setRenaming({ id: profile.id, name: profile.name });
  };

  const publish = async () => {
    if (!name || publishing) return;
    setError(null);
    const problem = deliveryDraftProblem(doc);
    if (problem) return setError(problem);
    setPublishing(true);
    const outcome = await publishDeliveryDraft({ name, key: dKey, doc, now: clock() });
    setPublishing(false);
    if (outcome.kind === "done" && outcome.doc) {
      setLoad({ key, status: "ready", doc: outcome.doc });
      deliveryDrafts.set(dKey, null);
      dispatch(setNotification({ alertType: "success", msg: t("Delivery prices published") }));
    } else if (outcome.kind === "failed") setError(outcome.message);
  };
  // The page's Publish changes bar asked for it.
  usePublishAsk(publishAsk, ready && current.status === "ready" && !!draft, () => void publish());

  if (!ready || current.status === "loading") {
    return (
      <Box sx={{ display: "flex", flexDirection: "column", gap: 2 }} aria-busy="true" aria-label={t("Loading delivery prices")}>
        <Skeleton variant="rounded" height={120} />
        <Skeleton variant="rounded" height={120} />
      </Box>
    );
  }
  if (current.status === "failed") {
    return (
      <Alert
        severity="warning"
        action={
          <Button color="inherit" onClick={() => setRetry((n) => n + 1)} sx={{ minHeight: 44 }}>
            {t("Try again")}
          </Button>
        }
      >
        {t("Your delivery prices couldn't be read from your node right now.")}
      </Alert>
    );
  }

  const busy = publishing;
  const currencyNote =
    doc.currency === "QORT"
      ? t("Prices are in QORT (buyers paying in ARRR pay them at the node's rate).")
      : t("Prices are in {currency}, your shop's currency (QORT and ARRR follow from your rates).", { currency: doc.currency });

  // Where the shop ships (Edit shop), for a first zone in one step.
  const everywhere = shippingCountriesOf(store);
  const everywhereStates = everywhere?.includes(US) ? shippingStatesOf(store) : null;
  const profileCard = (profile: DeliveryProfile | null) => {
    const zones = profile ? profile.zones : doc.general.zones;
    const id = profile?.id ?? null;
    const title = profile ? profile.name : t("General");
    return (
      <Paper key={profile?.id ?? "general"} component="section" aria-label={t("Shipping profile: {name}", { name: title })} variant="outlined" sx={{ p: { xs: 1.5, sm: 2 }, borderRadius: 2, display: "flex", flexDirection: "column", gap: 1 }}>
        <Box sx={{ display: "flex", alignItems: "flex-start", gap: 1, flexWrap: "wrap" }}>
          <Box sx={{ flex: "1 1 220px", minWidth: 0 }}>
            <Typography component="h3" sx={{ fontWeight: 700, fontSize: 17, overflowWrap: "anywhere" }}>
              {title}
            </Typography>
            <Typography variant="body2" color="text.secondary">
              {profile ? productCount(profile) : t("Every product not in another profile")}
            </Typography>
          </Box>
          {profile && (
            <Box sx={{ display: "flex", gap: 1, flexWrap: "wrap" }}>
              <Button variant="outlined" color="inherit" onClick={() => setChoosing(profile.id)} disabled={busy} sx={{ minHeight: 44 }}>
                {t("Choose products")}
              </Button>
              <Button color="inherit" onClick={() => setRenaming({ id: profile.id, name: profile.name })} disabled={busy} sx={{ minHeight: 44 }}>
                {t("Rename")}
              </Button>
              <Button color="error" onClick={() => change({ ...doc, profiles: doc.profiles.filter((p) => p.id !== profile.id) })} disabled={busy} sx={{ minHeight: 44 }}>
                {t("Delete")}
              </Button>
            </Box>
          )}
        </Box>
        <ZoneRows
          zones={zones}
          currency={doc.currency}
          disabled={busy}
          options={doc.options?.filter((o) => !o.place)}
          // What buyers see for these prices: the profile's name, or the first option's for the General ones.
          baseName={profile ? profile.name : doc.base?.name}
          onEdit={(zone) => setEditing({ profile: id, zone })}
          onRemove={(zone) => removeZone(id, zone)}
        />
        <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1 }}>
          {/* A first zone in one step: everywhere the shop ships (Edit shop's countries), at one price. */}
          {zones.length === 0 && everywhere && (
            <Button
              variant="contained"
              onClick={() => setEditing({ profile: id, zone: null, start: { countries: everywhere, ...(everywhereStates && { states: everywhereStates }) } })}
              disabled={busy}
              sx={{ minHeight: 44 }}
            >
              {t("One price everywhere you ship")}
            </Button>
          )}
          <Button startIcon={<AddIcon />} onClick={() => setEditing({ profile: id, zone: null })} disabled={busy || zones.length >= MAX_ZONES} sx={{ minHeight: 44 }}>
            {t("Add a zone")}
          </Button>
        </Box>
      </Paper>
    );
  };

  return (
    <Box sx={{ display: "flex", flexDirection: "column", gap: 2 }}>
      <Box sx={{ display: "flex", alignItems: "flex-start", gap: 1.5 }}>
        <LocalShippingOutlinedIcon sx={{ mt: 0.25, color: "text.secondary" }} aria-hidden />
        <Box>
          <Typography component="h2" sx={{ fontSize: 18, fontWeight: 700 }}>
            {t("Delivery")}
          </Typography>
          <Typography variant="body2" color="text.secondary">
            {t("Buyers pay delivery at checkout, as one more line of their order.")} {currencyNote}{" "}
            {t("Which countries you ship to at all is set under Shop Settings → Edit shop.")}
          </Typography>
        </Box>
      </Box>
      {doc.currency !== shopCurrency && (
        <Alert
          severity="warning"
          action={
            <Button color="inherit" onClick={() => change({ ...doc, currency: shopCurrency })} sx={{ minHeight: 44 }}>
              {t("Use {currency}", { currency: shopCurrency })}
            </Button>
          }
        >
          {t("These prices are in {old}, but the shop now prices in {currency}, so buyers can't be charged for delivery until you check them in {currency} and publish.", {
            old: doc.currency,
            currency: shopCurrency,
          })}
        </Alert>
      )}
      <OptionsCard doc={doc} onChange={change} disabled={busy} />
      <AssetsCard assets={shopAssets(store)} onEditShop={onOpenTab && (() => onOpenTab("shop", { edit: "1" }))} />
      <PickupPointsCard doc={doc} onChange={change} disabled={busy} />
      {profileCard(null)}
      {doc.profiles.map((p) => profileCard(p))}
      <Button variant="outlined" startIcon={<AddIcon />} onClick={addProfile} disabled={busy || doc.profiles.length >= MAX_PROFILES} sx={{ alignSelf: "flex-start", minHeight: 44 }}>
        {t("Add a shipping profile")}
      </Button>
      <Typography variant="body2" color="text.secondary">
        {t("A shipping profile gives some products their own prices, under the name buyers choose at checkout: Postbox or DHL Express, say.")}
      </Typography>
      {error && <Alert severity="error">{error}</Alert>}
      {/* Publishing and discarding are the Publish changes button's (seller/PublishBar.tsx). */}
      {busy && (
        <Box role="status" sx={{ display: "flex", alignItems: "center", gap: 1 }}>
          <CircularProgress size={18} />
          <Typography variant="body2">{t("Publishing your delivery prices: Hub asks you to confirm.")}</Typography>
        </Box>
      )}

      {editing && (
        <DeliveryZoneDialog
          zone={editing.zone}
          start={editing.start}
          // A pickup point isn't priced by zone: it's free in its own country.
          options={(doc.options ?? []).filter((o) => !o.place)}
          baseName={(editing.profile && doc.profiles.find((p) => p.id === editing.profile)?.name) || doc.base?.name}
          currency={doc.currency}
          assets={shopAssets(store)}
          // QORT for one unit of the prices' currency (the shop's rate), to fill asset prices from the trade portal.
          qortPerUnit={doc.currency === "QORT" ? 1 : pricing?.currency === doc.currency && pricing.rates.QORT ? 1 / pricing.rates.QORT : null}
          newId={newId}
          onSave={(zone) => saveZone(editing.profile, zone)}
          onClose={() => setEditing(null)}
        />
      )}
      {choosingProfile && (
        <DeliveryProductsDialog
          profileName={choosingProfile.name}
          picked={choosingProfile.products}
          elsewhere={elsewhere(choosingProfile.id)}
          onSave={(products) => setProducts(choosingProfile.id, products)}
          onClose={() => setChoosing(null)}
        />
      )}
      {renaming && (
        <ProfileNameDialog
          name={renaming.name}
          onSave={(clean) => {
            change({ ...doc, profiles: doc.profiles.map((p) => (p.id === renaming.id ? { ...p, name: clean } : p)) });
            setRenaming(null);
          }}
          onClose={() => setRenaming(null)}
        />
      )}
    </Box>
  );
}
