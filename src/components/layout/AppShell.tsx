/**
 * The app's frame (https://github.com/SJQortal/Q-Apps-Plus/blob/main/docs/DESIGN.md → Layout and Mobile): the sticky header,
 * the page in a <main> landmark, and on phones the bottom bar with a spacer
 * that keeps the page's end clear of it. It also keeps the Hub/GO frame
 * height fresh (utils/hubFrame.ts), which pages and dialogs use instead of
 * 100vh.
 */
import { useEffect, useMemo, type ReactNode } from "react";
import { Box } from "@mui/material";
import { watchEmbeddedFrame } from "../../utils/hubFrame";
import NavBar from "./Navbar/Navbar";
import { BottomNav, BottomNavSpacer } from "./BottomNav/BottomNav";
import { ShellContext } from "./shellState";

export function AppShell({
  children,
  authenticate,
  authenticating = false,
  reloadOwnShops = () => {},
}: {
  children: ReactNode;
  /**
   * Ask for the account (the Sign in button). Hub or GO answers; on a web
   * gateway Core's own gateway script does, through the Qortal browser
   * extension if there is one, else with its notice that the page is read
   * only and Hub is needed. So Sign in never needs to know where the app runs.
   */
  authenticate: () => void;
  /** The account request is out. */
  authenticating?: boolean;
  /** Load the signed-in name's shops again. */
  reloadOwnShops?: () => void;
}) {
  useEffect(() => watchEmbeddedFrame(), []);

  const actions = useMemo(
    () => ({
      signIn: authenticate,
      reloadOwnShops,
      authenticating,
    }),
    [authenticate, reloadOwnShops, authenticating]
  );

  return (
    <ShellContext.Provider value={actions}>
      <NavBar />
      <Box component="main" id="main" sx={{ display: "block", minWidth: 0 }}>
        {children}
      </Box>
      <BottomNavSpacer />
      <BottomNav />
    </ShellContext.Provider>
  );
}
