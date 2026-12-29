/**
 * The product form's category: one of the list (constants/categories.ts),
 * each with its icon, found by typing either its name or a thing it holds
 * ("glasses" → Health & Beauty, utils/categoryMatch.ts), with the word that
 * matched beside it. A product's category from before the list stays
 * offered while it is edited, last, marked "its category now".
 */
import { useMemo } from "react";
import { Autocomplete, Box, InputAdornment, TextField, Typography } from "@mui/material";
import { SHOP_CATEGORIES } from "../constants/categories";
import { CategoryIcon } from "../components/CategoryIcon";
import { searchCategories } from "../utils/categoryMatch";
import { autocompletePaperProps } from "../components/common/menuStyle";
import { t, tr } from "../i18n/i18n";

export function CategoryField({
  value,
  inputValue,
  onInputChange,
  onPick,
  oldCategory,
  helperText,
}: {
  value: string;
  inputValue: string;
  onInputChange: (text: string) => void;
  onPick: (category: string) => void;
  /** The product's category from before the list, kept while it is edited. */
  oldCategory?: string | null;
  helperText: string;
}) {
  const options = useMemo(() => [...SHOP_CATEGORIES, ...(oldCategory ? [oldCategory] : [])], [oldCategory]);
  // The form holds the category's stored name; the field shows it in the app's language.
  const shownValue = value ? tr(value) : "";
  const text = inputValue === value ? shownValue : inputValue;
  // What the seller typed (not the picked category's own name): search it.
  const typed = text.trim() && text !== shownValue ? text : "";
  const hits = useMemo(() => (typed ? searchCategories(typed) : []), [typed]);
  const via = useMemo(() => new Map(hits.map((h) => [h.category as string, h.via])), [hits]);

  return (
    <Autocomplete<string, false, true, false>
      // The list stays inside the dialog (its landmark).
      disablePortal
      slotProps={{ paper: autocompletePaperProps }}
      options={options}
      value={value || null!}
      disableClearable
      autoHighlight
      openOnFocus
      getOptionLabel={(category) => tr(category)}
      inputValue={text}
      onInputChange={(_e, next) => onInputChange(next === shownValue ? value : next)}
      onChange={(_e, picked) => picked && onPick(picked)}
      filterOptions={(all) => {
        if (!typed) return all;
        const needle = typed.trim().toLowerCase();
        const found = hits.map((h) => h.category as string);
        // The search knows the English names and words; the names as shown count too.
        const byName = SHOP_CATEGORIES.filter((c) => !found.includes(c) && tr(c) !== c && tr(c).toLowerCase().includes(needle));
        const old = oldCategory && oldCategory.toLowerCase().includes(needle) ? [oldCategory] : [];
        return [...found, ...byName, ...old];
      }}
      noOptionsText={t("No category for “{text}”: pick the closest, or {other}", { text: typed.trim(), other: tr("Everything Else") })}
      renderOption={({ key, ...props }, option) => {
        const word = via.get(option);
        return (
          <li key={key} {...props} style={{ ...props.style, minHeight: 48 }}>
            <Box sx={{ display: "flex", alignItems: "center", gap: 1.5, width: "100%", minWidth: 0 }}>
              <CategoryIcon category={option} size={30} />
              <Typography sx={{ flex: 1, minWidth: 0, overflowWrap: "anywhere" }}>{tr(option)}</Typography>
              {word ? (
                <Typography variant="body2" color="text.secondary" sx={{ flexShrink: 0 }}>
                  {`“${word}”`}
                </Typography>
              ) : option === oldCategory ? (
                <Typography variant="body2" color="text.secondary" sx={{ flexShrink: 0 }}>
                  {t("its category now")}
                </Typography>
              ) : null}
            </Box>
          </li>
        );
      }}
      renderInput={(params) => (
        <TextField
          {...params}
          label={t("Category")}
          required
          placeholder={t("Type what it is, e.g. glasses")}
          helperText={helperText}
          slotProps={{
            ...params.slotProps,
            input: {
              ...params.slotProps.input,
              startAdornment: value ? (
                <InputAdornment position="start" sx={{ ml: 0.5 }}>
                  <CategoryIcon category={value} size={26} />
                </InputAdornment>
              ) : undefined,
            },
            htmlInput: { ...params.slotProps.htmlInput, autoComplete: "off" },
          }}
          sx={{ "& .MuiInputBase-root": { minHeight: 56 } }}
        />
      )}
    />
  );
}
