/**
 * A pickup point's details in the Delivery tab (delivery/model.ts
 * PickupPlace): its country, address, the days it's open and its hours.
 * Buyers in that country see "Collect at …" with them, and pick it free.
 */
import { useId, useMemo } from "react";
import { Autocomplete, Box, TextField, ToggleButton, ToggleButtonGroup, Typography } from "@mui/material";
import { autocompletePaperProps } from "../components/common/menuStyle";
import { ALL_COUNTRY_CODES } from "../constants/shipping";
import { matchCountries } from "../constants/countrySearch";
import { WEEK_ORDER, dayName, type PickupPlace } from "../delivery/model";
import { TimeField } from "../components/common/DateTimeFields";
import { t, tc } from "../i18n/i18n";
import { compareText, shownCountry } from "../i18n/format";

export const NEW_PICKUP_PLACE: PickupPlace = { country: "", address: "", days: [1, 2, 3, 4, 5], from: "10:00", to: "18:00" };

export function PickupPlaceFields({ place, onChange, disabled, name }: { place: PickupPlace; onChange: (place: PickupPlace) => void; disabled: boolean; name: string }) {
  const daysId = useId();
  const countries = useMemo(() => [...ALL_COUNTRY_CODES].sort((a, b) => compareText(shownCountry(a), shownCountry(b))), []);
  return (
    <Box
      role="group"
      aria-label={name ? t("Pickup point: {name}", { name }) : t("Pickup point: this option")}
      sx={{ gridColumn: "1 / -1", display: "grid", gap: 1.5, gridTemplateColumns: { xs: "minmax(0, 1fr)", sm: "minmax(0, 1fr) minmax(0, 2fr)" }, p: 1.5, mt: -0.5, borderRadius: 1.5, border: 1, borderColor: "divider" }}
    >
      <Autocomplete
        options={countries}
        value={place.country || null}
        onChange={(_, value) => onChange({ ...place, country: value ?? "" })}
        getOptionLabel={(code) => shownCountry(code)}
        filterOptions={(codes, { inputValue }) => matchCountries(codes, inputValue, shownCountry, (code) => code)}
        disabled={disabled}
        disablePortal
        autoHighlight
        slotProps={{ paper: autocompletePaperProps }}
        renderInput={(params) => <TextField {...params} label={t("Country")} required error={!place.country} />}
      />
      <TextField
        label={t("Pickup address")}
        value={place.address}
        onChange={(e) => onChange({ ...place, address: e.target.value.slice(0, 160) })}
        placeholder={t("Rua Augusta 10, Lisbon")}
        required
        error={!place.address.trim()}
        disabled={disabled}
      />
      <Box sx={{ gridColumn: "1 / -1", minWidth: 0 }}>
        <Typography variant="body2" sx={{ fontWeight: 600, mb: 0.5 }} id={daysId}>
          {t("Open on")}
        </Typography>
        <ToggleButtonGroup
          value={place.days}
          onChange={(_, days: number[]) => onChange({ ...place, days: WEEK_ORDER.filter((d) => days.includes(d)) })}
          aria-labelledby={daysId}
          disabled={disabled}
          size="small"
          // Even rows (four, then three, on a phone; all seven wider), each day its own button: wrapped, a joined group
          // left Sat and Sun alone on a second row with no left border (screenshots at 360 px).
          sx={{
            display: "grid",
            gridTemplateColumns: { xs: "repeat(4, minmax(0, 1fr))", sm: "repeat(7, minmax(0, 1fr))" },
            gap: 0.5,
            maxWidth: { sm: 448 },
            "& .MuiToggleButton-root": { minWidth: 44, minHeight: 44, textTransform: "none" },
            "& .MuiToggleButtonGroup-grouped": { m: 0, border: 1, borderColor: "divider", borderRadius: 1 },
            "& .MuiToggleButtonGroup-grouped.Mui-selected": { borderColor: "primary.main" },
          }}
        >
          {WEEK_ORDER.map((d) => (
            <ToggleButton key={d} value={d}>
              {dayName(d)}
            </ToggleButton>
          ))}
        </ToggleButtonGroup>
        {place.days.length === 0 && (
          <Typography variant="body2" color="error" sx={{ mt: 0.5 }}>
            {t("Pick the days it's open.")}
          </Typography>
        )}
      </Box>
      <Box sx={{ gridColumn: "1 / -1", display: "flex", gap: 1.5, flexWrap: "wrap" }}>
        <TimeField label={tc("time", "From")} value={place.from ?? ""} onChange={(from) => onChange({ ...place, from })} disabled={disabled} sx={{ flex: "1 1 140px" }} />
        <TimeField label={tc("time", "To")} value={place.to ?? ""} onChange={(to) => onChange({ ...place, to })} disabled={disabled} sx={{ flex: "1 1 140px" }} />
      </Box>
    </Box>
  );
}
