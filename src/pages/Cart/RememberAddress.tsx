import { Checkbox, FormControlLabel, FormHelperText, Box } from "@mui/material";
import { t } from "../../i18n/i18n";

/** "Remember this address on this device" under a checkout's delivery form (delivery.ts saveDelivery). */
export function RememberAddress({ checked, onChange }: { checked: boolean; onChange: (checked: boolean) => void }) {
  return (
    <Box>
      <FormControlLabel
        control={<Checkbox checked={checked} onChange={(event) => onChange(event.target.checked)} />}
        label={t("Remember this address on this device")}
        sx={{ minHeight: 44, mr: 0 }}
      />
      <FormHelperText sx={{ mt: -0.5, ml: 4 }}>
        {t("Kept in this browser for your next checkout and never published, but other Q-Apps opened in this Hub can read it: leave it unticked on a shared computer. Untick it to forget it.")}
      </FormHelperText>
    </Box>
  );
}
