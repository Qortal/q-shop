/**
 * Asks before deleting products, then sends the delete: useDeleteProducts
 * builds it (the catalogues that held them, then the product list) and
 * PublishProductsDialog sends it, the list last. It names what goes (up to
 * six titles, read from their catalogues when the page hasn't yet; products
 * without a known title are counted, never listed as placeholders), says
 * what stays (orders keep their own copy), and points to Retired for taking
 * a product off sale without deleting it.
 */
import { useEffect, useState } from "react";
import { useSelector } from "react-redux";
import { Alert, Box, Button, CircularProgress, Typography } from "@mui/material";
import DeleteOutlineOutlinedIcon from "@mui/icons-material/DeleteOutlineOutlined";
import type { RootState } from "../state/store";
import { ResponsiveDialog } from "../components/common/mobile";
import { FormError } from "./FormError";
import { PublishProductsDialog } from "./PublishProductsDialog";
import { useDeleteProducts } from "./useDeleteProducts";
import { useCatalogueLoader } from "./useCatalogueLoader";
import { t, tn } from "../i18n/i18n";

/** How many titles the question lists before "and N more". */
export const LISTED_TITLES = 6;

export interface ProductToDelete {
  id: string;
  /** Its catalogue, to read its title from when the page hasn't. */
  catalogueId?: string;
  /** The title the page already knows. */
  title?: string;
}

export interface DeleteProductsDialogProps {
  products: ProductToDelete[];
  onClose: () => void;
  /** Everything was deleted. */
  onDeleted?: () => void;
}

export function DeleteProductsDialog({ products, onClose, onDeleted }: DeleteProductsDialogProps) {
  const publicKey = useSelector((state: RootState) => state.auth.user?.publicKey);
  const owner = useSelector((state: RootState) => state.global.currentStore?.owner || state.auth.user?.name);
  const { request, productOf } = useCatalogueLoader(owner);
  const del = useDeleteProducts();
  const [sending, setSending] = useState(false);
  const n = products.length;

  // Titles the page hasn't loaded yet: read their catalogues (each once).
  const wanted = [...new Set(products.filter((p) => !p.title && p.catalogueId).map((p) => p.catalogueId as string))].join("|");
  useEffect(() => {
    if (wanted) request(wanted.split("|"));
  }, [wanted, request]);
  const titleOf = (p: ProductToDelete): string | null => {
    const details = p.catalogueId ? productOf(p.catalogueId, p.id) : undefined;
    const read = typeof details?.title === "string" ? details.title.trim() : "";
    return read || p.title?.trim() || null;
  };
  const named = products.map((p) => ({ id: p.id, title: titleOf(p) })).filter((p): p is { id: string; title: string } => !!p.title);
  const shown = named.slice(0, LISTED_TITLES);

  const run = async () => {
    if (await del.prepare(products.map((p) => p.id))) setSending(true);
  };

  if (sending && del.job) {
    return (
      <PublishProductsDialog
        open
        resources={del.job.resources}
        labels={del.job.labels}
        publicKey={publicKey}
        order="index-last"
        verb="delete"
        settledNote={t("The products leave your shop once your product list is sent.")}
        onDone={() => {
          del.done();
          onDeleted?.();
          onClose();
        }}
        onClose={(sent) => {
          del.closed(sent);
          onClose();
        }}
      />
    );
  }

  const working = del.preparing;
  return (
    <ResponsiveDialog
      open
      onClose={working ? () => {} : onClose}
      title={tn(n, "Delete this product?", "Delete {n} products?")}
      maxWidth="xs"
      dismissible={!working}
      busy={working}
      actions={
        <>
          <Button color="inherit" onClick={onClose} disabled={working}>
            {t("Cancel")}
          </Button>
          <Button
            variant="contained"
            color="error"
            onClick={() => void run()}
            disabled={working || n === 0}
            startIcon={working ? <CircularProgress size={18} color="inherit" /> : <DeleteOutlineOutlinedIcon />}
          >
            {tn(n, "Delete product", "Delete {n} products")}
          </Button>
        </>
      }
    >
      <Box sx={{ display: "flex", flexDirection: "column", gap: 2 }}>
        <Typography>
          {n === 1
            ? t("It leaves your shop: buyers can no longer find, open or order it, here or in Q-Shop.")
            : t("They leave your shop: buyers can no longer find, open or order them, here or in Q-Shop.")}
        </Typography>
        {shown.length > 0 && (
          <Box component="ul" aria-label={n === 1 ? t("Product to delete") : t("Products to delete")} sx={{ m: 0, pl: 2.5, display: "flex", flexDirection: "column", gap: 0.5 }}>
            {shown.map((p) => (
              <Typography component="li" key={p.id} sx={{ fontWeight: 600, overflowWrap: "anywhere" }}>
                {p.title}
              </Typography>
            ))}
            {n > shown.length && (
              <Typography component="li" color="text.secondary">
                {tn(n - shown.length, "and {n} more", "and {n} more")}
              </Typography>
            )}
          </Box>
        )}
        <Typography variant="body2" color="text.secondary">
          {n === 1
            ? t("Orders that include it keep their own copy. To take a product off sale without deleting it, set it to Retired instead.")
            : t("Orders that include them keep their own copy. To take a product off sale without deleting it, set it to Retired instead.")}
        </Typography>
        <Typography variant="body2" color="text.secondary">
          {n === 1
            ? t("Hub asks you to confirm: one publish for each catalogue that held it and one for your product list, with a small fee each.")
            : t("Hub asks you to confirm: one publish for each catalogue that held them and one for your product list, with a small fee each.")}
        </Typography>
        {del.notice && <Alert severity="info">{del.notice}</Alert>}
        <FormError message={del.error} />
      </Box>
    </ResponsiveDialog>
  );
}
