# Q-Shop's texts and languages

Q-Shop speaks the languages of Qortal Hub and follows the one set there (or the one chosen in
Settings). The English text in the code is the key; each file here holds the other language's text
for it. Whatever a file lacks shows in English.

## Writing a text in the code

Everything a person sees, hears from a screen reader or gets in a message goes through
`src/i18n/i18n.ts`:

| | |
|---|---|
| `t("Save")` | a text |
| `t("Hide {name}?", { name })` | with something filled in; the compiler checks the names |
| `tn(n, "{n} order", "{n} orders")` | with a number: each language has its own plurals. `{n}` gets its separators by itself |
| `tc("verb", "Order")` | an English word with two meanings: says which one (with a number: `tn(n, "{n} item", "{n} items ## cart")`) |
| `msg("Save")` … `tr(label)` | a text kept in a constant is only marked there, and translated when it is shown |
| `<T text="By <a>{name}</a>" tags={{ a: (x) => <Link to={to}>{x}</Link> }} vars={{ name }} />` | a sentence with a link, bold words or a component in it (`T.tsx`; with `n` and `one` for plurals) |

- **Whole sentences.** Never `t("Sold by") + name`, never `n + t(" orders")`, never an English `s`
  for the plural: other languages order and bend them differently. Independent facts joined with
  ` · ` may stay apart.
- **Translate when it is shown**, not when the file is loaded: `const LABEL = t("Save")` at the top
  of a file stays in the language the app started in.
- **Never what is published, sent, stored or compared**: metadata, tags, identifiers, order lines,
  Q-Mails, categories, country names in addresses. Those are the same in every language.
  `QSHOP_MARK_TEXTS=1 npm test` checks it: every write that carries a translated text fails.
- Counts, dates, countries and sorting: `num()`, `formatDate()`, `shownCountry()`, `compareText()` of
  `format.ts`; lists: `listed()` of `i18n.ts`. Money keeps `formatPrice()`, the same in every
  language.
- `t` is easily hidden by a variable named `t`: rename the variable.

## The files

    node scripts/texts.mjs check           what each language lacks or has too much (also in the tests)
    node scripts/texts.mjs missing de      the texts German lacks, to be filled in (where there is a "one", it still is English)
    node scripts/texts.mjs add de new.json puts them in, and takes out what the code does not use
    node scripts/texts.mjs loose <file>    texts that look visible and have no translation around them

`{names}` and `<tags>` stay as they are in a translation; their place in the sentence may change. A
text with a number has every plural form of the language (`Intl.PluralRules`). What stands after
` ## ` in a key only explains the English word.
