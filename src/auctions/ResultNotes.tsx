/**
 * What an auction says of its result (auctions/confirm.ts): while it isn't
 * final, and which bids were left out. For product auctions
 * (AuctionPanel.tsx) and name auctions (names/NameDialog.tsx).
 */
import { useState } from "react";
import { Alert, Box, Button, CircularProgress, Typography } from "@mui/material";
import { APP_NAME } from "../constants/plus";

/** How many bids no block had in time, and how many the node never got the amount of; nothing when there are none. */
export function LeftOutNote({ late, unread }: { late: number; unread: number }) {
  return (
    <>
      {late > 0 && (
        <Typography variant="body2" color="text.secondary">
          {late === 1
            ? "1 bid doesn't count: no block had it within ten minutes of the time it claims."
            : `${late} bids don't count: no block had them within ten minutes of the time they claim.`}
        </Typography>
      )}
      {unread > 0 && (
        <Typography variant="body2" color="text.secondary">
          {unread === 1
            ? "1 bid was left out: your node couldn't get its amount within a day of the end."
            : `${unread} bids were left out: your node couldn't get their amounts within a day of the end.`}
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
      <Typography variant="body2">The last bids are still being checked: the result is final about ten minutes after the end.</Typography>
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
          Check again
        </Button>
      }
    >
      Your node can&apos;t tell the result yet: it is behind, or one of the bids hasn&apos;t reached it. {APP_NAME} keeps trying.
    </Alert>
  );
}
