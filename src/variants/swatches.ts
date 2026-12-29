/**
 * Colours a seller can give a variant's value (a lens, a glaze, a fabric):
 * data the product carries and shows as a circle, not the app's theme. A
 * colour of the seller's own can be picked too.
 */
import { msg } from "../i18n/i18n";

/** `name` is for the screen only (tr); the product carries the colour. */
export const SWATCHES: { name: string; color: string }[] = [
  { name: msg("Clear ## colour"), color: "#f1f5f9" },
  { name: msg("White ## colour"), color: "#ffffff" },
  { name: msg("Grey ## colour"), color: "#9ca3af" },
  { name: msg("Black ## colour"), color: "#111827" },
  { name: msg("Brown ## colour"), color: "#8b5a2b" },
  { name: msg("Amber ## colour"), color: "#f59e0b" },
  { name: msg("Orange ## colour"), color: "#f97316" },
  { name: msg("Yellow ## colour"), color: "#facc15" },
  { name: msg("Red ## colour"), color: "#dc2626" },
  { name: msg("Pink ## colour"), color: "#ec4899" },
  { name: msg("Purple ## colour"), color: "#8b5cf6" },
  { name: msg("Blue ## colour"), color: "#2563eb" },
  { name: msg("Green ## colour"), color: "#16a34a" },
  { name: msg("Gold ## colour"), color: "#d4af37" },
];
