/**
 * What an auction says of its result (auctions/confirm.ts): while it isn't
 * final, and which bids were left out. For product auctions
 * (AuctionPanel.tsx) and name auctions (names/NameDialog.tsx).
 */
import { useState } from "react";
import { Alert, Box, Button, CircularProgress, Typography } from "@mui/material";
import { APP_NAME } from "../constants/plus";
import { t, tn } from "../i18n/i18n";

/** How many bids no block had in time, and how many the node never got the amount of; nothing when there are none. */
export function LeftOutNote({ late, unread }: { late: number; unread: number }) {
  return (
    <>
      {late > 0 && (
        <Typography variant="body2" color="text.secondary">
          {tn(
            late,
            "{n} bid doesn't count: no block had it within ten minutes of the time it claims.",
            "{n} bids don't count: no block had them within ten minutes of the time they claim."
          )}
        </Typography>
      )}
      {unread > 0 && (
        <Typography variant="body2" color="text.secondary">
          {tn(
            unread,
            "{n} bid was left out: your node couldn't get its amount within a day of the end.",
            "{n} bids were left out: your node couldn't get their amounts within a day of the end."
          )}
        </Typography>
      )}
    </>
  );
}

/** It ended just now. */
export function SettlingNote() {
  return (
    <Box role="status" sx={{ display: "flex", alignItems: "center", gap: 1 }}>
      <CircularProgress size={16} aria-hidden />
      <Typography variant="body2">{t("The last bids are still being checked: the result is final about ten minutes after the end.")}</Typography>
    </Box>
  );
}

/** It ended a while ago, and the node still can't tell. */
export function UntoldNote({ onCheck }: { onCheck: () => Promise<unknown> }) {
  const [busy, setBusy] = useState(false);
  const check = async () => {
    setBusy(true);
    await onCheck();
    setBusy(false);
  };
  return (
    <Alert
      severity="warning"
      action={
        <Button color="inherit" onClick={() => void check()} disabled={busy} sx={{ minHeight: 44 }}>
          {t("Check again")}
        </Button>
      }
    >
      {t("Your node can't tell the result yet: it is behind, or one of the bids hasn't reached it. {app} keeps trying.", { app: APP_NAME })}
    </Alert>
  );
}
