/**
 * Shop tab → Advanced → Delete shop. Says what goes (the shop and all its
 * products, in both apps), what stays (orders and reviews, which belong to
 * buyers and reviewers), and that the shop's orders won't show on a seller
 * page any more; the seller types the shop's id to confirm. Then
 * useDeleteShop builds the delete and PublishProductsDialog sends it (the
 * shop first, in batches past 20). Once the shop is gone, the seller goes
 * home.
 */
import { useId, useState } from "react";
import { useSelector } from "react-redux";
import { forgetShopDrafts, leaveWithoutAsking } from "./usePendingChanges";
import { useNavigate } from "react-router-dom";
import { Alert, Box, Button, CircularProgress, TextField, Typography } from "@mui/material";
import DeleteOutlineOutlinedIcon from "@mui/icons-material/DeleteOutlineOutlined";
import type { RootState } from "../state/store";
import { ResponsiveDialog } from "../components/common/mobile";
import { shortStoreIdOf } from "../qdn/identifiers";
import { collectionsPointer } from "../qdn/collections";
import { FormError } from "./FormError";
import { PublishProductsDialog } from "./PublishProductsDialog";
import { useDeleteShop } from "./useDeleteShop";
import { t, tn } from "../i18n/i18n";
import { T } from "../i18n/T";

export function DeleteShopDialog({ onClose }: { onClose: () => void }) {
  const navigate = useNavigate();
  const currentStore = useSelector((state: RootState) => state.global.currentStore);
  const dataContainer = useSelector((state: RootState) => state.global.dataContainer);
  const publicKey = useSelector((state: RootState) => state.auth.user?.publicKey);
  const userName = useSelector((state: RootState) => state.auth.user?.name ?? "");
  // The deleted shop's drafts go from this device, and leaving its seller page doesn't ask about them.
  const leaveDeletedShop = () => {
    if (currentStore) forgetShopDrafts(userName, currentStore.owner || userName, currentStore.id);
    leaveWithoutAsking();
    // Back mustn't lead to the deleted shop's seller page.
    navigate("/", { replace: true });
  };
  const del = useDeleteShop();
  const [typed, setTyped] = useState("");
  const [sending, setSending] = useState(false);
  const shortId = currentStore?.id ? shortStoreIdOf(currentStore.id) : "";
  const instructionId = useId();
  const title = currentStore?.title || t("your shop");
  const ownList = dataContainer && currentStore && dataContainer.storeId === currentStore.id ? dataContainer : null;
  const products = ownList ? Object.keys(ownList.products ?? {}).length : null;
  const hasCollections = !!ownList && !!currentStore && !!collectionsPointer(ownList, currentStore.id);
  // What goes, for "This deletes …".
  const what =
    products === null
      ? hasCollections
        ? t("{shop} and all its products and its collections", { shop: title })
        : t("{shop} and all its products", { shop: title })
      : products === 0
        ? hasCollections
          ? t("{shop} and its collections", { shop: title })
          : title
        : hasCollections
          ? tn(products, "{shop} and its product and its collections", "{shop} and its {n} products and its collections", { shop: title })
          : tn(products, "{shop} and its product", "{shop} and its {n} products", { shop: title });
  const confirmed = shortId !== "" && typed.trim() === shortId;

  const run = async () => {
    if (await del.prepare()) setSending(true);
  };

  if (sending && del.job) {
    return (
      <PublishProductsDialog
        open
        resources={del.job.resources}
        labels={del.job.labels}
        publicKey={publicKey}
        order="given"
        verb="delete"
        settledNote={t("Your shop leaves every list as soon as the shop itself is sent.")}
        onDone={() => {
          del.done();
          onClose();
          leaveDeletedShop();
        }}
        onClose={(sent) => {
          const gone = del.closed(sent);
          onClose();
          if (gone) leaveDeletedShop();
        }}
      />
    );
  }

  const working = del.preparing;
  return (
    <ResponsiveDialog
      open
      onClose={working ? () => {} : onClose}
      title={t("Delete shop?")}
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
            disabled={!confirmed || working}
            startIcon={working ? <CircularProgress size={18} color="inherit" /> : <DeleteOutlineOutlinedIcon />}
          >
            {t("Delete shop")}
          </Button>
        </>
      }
    >
      <Box sx={{ display: "flex", flexDirection: "column", gap: 2 }}>
        <Alert severity="warning">
          {t("This deletes {what}: buyers can no longer find, open or order anything from it, here or in Q-Shop. It can't be undone.", { what })}
        </Alert>
        <Typography variant="body2" color="text.secondary">
          {t("Orders and reviews stay: buyers keep their orders in My orders, and you keep the order mails in Q-Mail. This shop's orders no longer show on a seller page, so handle open orders first.")}
        </Typography>
        <Typography variant="body2" color="text.secondary">
          {t("If you open a shop with the same id later, it starts empty, and this shop's orders and reviews show there again.")}
        </Typography>
        <Typography id={instructionId}>
          <T
            text="To go ahead, type your shop id, <id>{id}</id>."
            tags={{
              id: (id) => (
                <Box component="strong" sx={{ fontFamily: "monospace", overflowWrap: "anywhere" }}>
                  {id}
                </Box>
              ),
            }}
            vars={{ id: shortId }}
          />
        </Typography>
        <TextField
          label={t("Shop id")}
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
          fullWidth
          disabled={working}
          helperText={t("Type {id} to confirm.", { id: shortId })}
          slotProps={{
            htmlInput: {
              autoComplete: "off",
              autoCapitalize: "off",
              spellCheck: false,
              "aria-describedby": `${instructionId} ${instructionId}-help`,
            },
            formHelperText: { id: `${instructionId}-help` },
          }}
        />
        <Typography variant="body2" color="text.secondary">
          {hasCollections
            ? t("Hub asks you to confirm: one publish for the shop, its product list, its collections and each catalogue, with a small fee each.")
            : t("Hub asks you to confirm: one publish for the shop, its product list and each catalogue, with a small fee each.")}
        </Typography>
        <FormError message={del.error} />
      </Box>
    </ResponsiveDialog>
  );
}
