/**
 * The delivery address of a physical order, in the original's fields: name,
 * street, city, country, state (United States) or region (elsewhere), zip
 * code and an optional note. The country comes first: it decides delivery
 * prices, and whether the shop offers a pickup there (`pickupSlot`). A buyer
 * who collects gives their name, place and how the seller can reach them,
 * no address (Simon, 2026-10-25). Checked with money/order.ts
 * missingDeliveryFields (pickup: delivery.ts missingPickupFields); errors
 * show per field once the buyer tries to go on. The form loads only for physical orders (React.lazy in its callers),
 * and the country and state lists on first use, so they stay out of every
 * other chunk. On phones a focused field scrolls into view above the
 * keyboard (the dialog around it follows the visual viewport).
 */
import { useEffect, useState, type FocusEvent, type ReactNode } from "react";
import { Autocomplete, Box, TextField } from "@mui/material";
import { US, missingDeliveryFields, type DeliveryInput } from "../../money/order";
import { deliveryFieldId, missingPickupFields, type DeliveryField } from "./delivery";
import { autocompletePaperProps } from "../../components/common/menuStyle";
import { countryCode } from "../../constants/shipping";
import { matchCountries } from "../../constants/countrySearch";
import { countryLabel } from "../../delivery/buyerPlace";
import { locale, msg, t, tc, tr } from "../../i18n/i18n";
import { compareText } from "../../i18n/format";

interface PlaceOption {
  text: string;
  value: string;
}

/** The country names orders carry (English), in the order of the names on screen. */
const loadCountries = () =>
  import("../../constants/countries.json").then((m) => {
    const names = (m.default as PlaceOption[]).map((o) => o.text);
    return locale() === "en" ? names : names.sort((a, b) => compareText(countryLabel(a), countryLabel(b)));
  });
const loadStates = () => import("../../constants/states.json").then((m) => (m.default as PlaceOption[]).map((o) => o.text));

const MESSAGES: Partial<Record<DeliveryField, string>> = {
  contact: msg("Say how the seller can reach you"),
  customerName: msg("Enter the name to deliver to"),
  streetAddress: msg("Enter the street address"),
  city: msg("Enter the city"),
  country: msg("Choose a country"),
  state: msg("Choose a state"),
  region: msg("Enter the region"),
  zipCode: msg("Enter the zip code"),
};
const messageOf = (field: DeliveryField) => tr(MESSAGES[field] ?? "");

function keepInView(event: FocusEvent<HTMLElement>) {
  const el = event.target;
  // After the keyboard has opened and the viewport has shrunk.
  window.setTimeout(() => el.scrollIntoView?.({ block: "nearest" }), 300);
}

function usePlaces(load: () => Promise<string[]>, enabled: boolean): string[] | null {
  const [places, setPlaces] = useState<string[] | null>(null);
  useEffect(() => {
    if (!enabled || places) return;
    let alive = true;
    load().then(
      (list) => {
        if (alive) setPlaces(list);
      },
      () => {
        if (alive) setPlaces([]);
      }
    );
    return () => {
      alive = false;
    };
  }, [enabled, places, load]);
  return places;
}

export function DeliveryForm({
  value,
  onChange,
  showErrors,
  idPrefix,
  collect = false,
  contact = "",
  onContactChange,
  pickupSlot,
}: {
  value: DeliveryInput;
  onChange: (next: DeliveryInput) => void;
  /** Show what's missing (after the buyer pressed Continue once). */
  showErrors: boolean;
  idPrefix: string;
  /** The buyer collects it (a pickup option): who, the place and how to reach them; no address. */
  collect?: boolean;
  contact?: string;
  onContactChange?: (contact: string) => void;
  /** Under the country: delivered or collected, when the shop offers a pickup there. */
  pickupSlot?: ReactNode;
}) {
  const isUS = value.country === US;
  const countries = usePlaces(loadCountries, true);
  const states = usePlaces(loadStates, isUS);
  const missing = new Set<DeliveryField>(showErrors ? (collect ? missingPickupFields(value, contact) : missingDeliveryFields(value)) : []);

  const text = (field: keyof DeliveryInput, label: string, autoComplete: string, extra: { required?: boolean; multiline?: boolean } = {}) => (
    <TextField
      id={deliveryFieldId(idPrefix, field)}
      label={label}
      value={value[field]}
      onChange={(e) => onChange({ ...value, [field]: e.target.value })}
      onFocus={keepInView}
      required={extra.required ?? true}
      multiline={extra.multiline}
      minRows={extra.multiline ? 2 : undefined}
      error={missing.has(field)}
      helperText={missing.has(field) ? messageOf(field) : undefined}
      fullWidth
      slotProps={{ htmlInput: { autoComplete } }}
    />
  );

  const place = (
    field: "country" | "state",
    label: string,
    options: string[] | null
  ) => (
    <Autocomplete
      id={deliveryFieldId(idPrefix, field)}
      options={options ?? []}
      loading={!options}
      value={value[field] || null}
      onChange={(_, next) => onChange({ ...value, [field]: next ?? "" })}
      // The order carries the English name; the list shows the country's in the app's language.
      getOptionLabel={field === "country" ? countryLabel : undefined}
      // Countries by any name they go by ("USA", "Polska"); states by their own.
      filterOptions={(names, { inputValue }) => matchCountries(names, inputValue, field === "country" ? countryLabel : (n) => n, field === "country" ? countryCode : () => null)}
      autoHighlight
      fullWidth
      slotProps={{ paper: autocompletePaperProps }}
      renderInput={(params) => (
        <TextField
          {...params}
          label={label}
          required
          onFocus={keepInView}
          error={missing.has(field)}
          helperText={missing.has(field) ? messageOf(field) : undefined}
        />
      )}
    />
  );

  return (
    <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { xs: "1fr", sm: "1fr 1fr" } }}>
      <Box sx={{ gridColumn: isUS ? "auto" : "1 / -1" }}>{place("country", t("Country"), countries)}</Box>
      {isUS && place("state", tc("place", "State"), states)}
      {pickupSlot && <Box sx={{ gridColumn: "1 / -1" }}>{pickupSlot}</Box>}
      <Box sx={{ gridColumn: "1 / -1" }}>{text("customerName", collect ? t("Who collects it") : t("Customer name"), "name")}</Box>
      {collect ? (
        <Box sx={{ gridColumn: "1 / -1" }}>
          <TextField
            id={deliveryFieldId(idPrefix, "contact")}
            label={t("How the seller can reach you")}
            value={contact}
            onChange={(e) => onContactChange?.(e.target.value)}
            onFocus={keepInView}
            required
            error={missing.has("contact")}
            helperText={missing.has("contact") ? messageOf("contact") : t("Your Q-Mail name, a phone number or an email, to arrange the pickup.")}
            fullWidth
            slotProps={{ htmlInput: { autoComplete: "off", maxLength: 120 } }}
          />
        </Box>
      ) : (
        <>
          <Box sx={{ gridColumn: "1 / -1" }}>{text("streetAddress", t("Street address"), "street-address")}</Box>
          {text("city", t("City"), "address-level2")}
          {text("zipCode", t("Zip code"), "postal-code")}
          {!isUS && text("region", t("Region"), "address-level1")}
        </>
      )}
      <Box sx={{ gridColumn: "1 / -1" }}>
        {text("deliveryNote", collect ? t("Note for the seller (optional)") : t("Delivery note (optional)"), "off", { required: false, multiline: true })}
      </Box>
    </Box>
  );
}
