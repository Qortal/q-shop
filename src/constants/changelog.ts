/**
 * The version shown in Settings → About and the changelog dialog. Keep it in
 * step with package.json's "version" (a test checks).
 */
export const APP_VERSION = "2.1.0";

export interface Release {
  version: string;
  date: string;
  title: string;
  notes: string[];
}

/** Newest first. */
export const CHANGELOG: Release[] = [
  {
    version: "2.1.0",
    date: "2026-12-29",
    title: "Q-Shop in twelve languages, and auction winners named once every bid is checked",
    notes: [
      "Q-Shop speaks the twelve languages of Qortal Hub: Arabic, Chinese, English, Estonian, Finnish, French, German, Italian, Japanese, Portuguese, Russian and Spanish. It opens in Hub's language and follows it when you change it there; Settings → Language picks another.",
      "Shops, products and messages stay in the language they were written in, and what Q-Shop publishes or sends is the same in every language. Prices are written the same way everywhere. This list of what's new is in English.",
      "The translations are new. If a word is wrong in your language, tell us and it is put right.",
      "Auctions: a bid counts only if a block had it within ten minutes of the time it claims, and every bid is checked, not only the leading one. So an auction's winner shows about ten minutes after the end, instead of three. Until then, the auction says that its last bids are still being checked.",
      "When your node can't tell an auction's result, Q-Shop says so and keeps trying, and nobody can pay. An auction's result needs Qortal Core 6.1 or later on your node.",
      "Paying for an auction, signing a name over to its winner, listing it for them and ending an auction read the bids again first, and stop if the result has changed. Paying also checks whether the seller has changed the auction since you opened it.",
      "Bids that can't be loaded show a warning with Try again. An auction whose bids couldn't be read used to look like one without bids.",
      "An auction of a name is listed only when the seller it names published it. The Names app checks the bids on a name the same way from its version 1.0.1, so both apps name the same winner.",
      "Checking out several shops at once: when something unexpected goes wrong while paying, Q-Shop no longer says that nothing was paid. It tells you not to pay again if Hub showed the payment as sent, and where to look for the order.",
      "Sellers: texts about changes that wait name the Publish changes button, instead of a \"Ready to publish\" list that is no longer there.",
      "A variant's values can be separated with Arabic, Chinese and Japanese commas too, and screen readers say what a pickup point's day buttons are for.",
    ],
  },
  {
    version: "2.0.1",
    date: "2026-12-19",
    title: "Names handed to auction winners, empty shops hidden, Sign in from Hub 3.1",
    notes: [
      "Sign in works in Qortal Hub 3.1. With Hub on one of its public nodes, it opened a window asking you to download Qortal instead of asking for your account.",
      "Name auctions hand the name to the winner: when an auction ends, the seller signs the sale over to the winner, and the winner buys the name in one press. Before, the seller listed the name at the winning bid, and anyone could buy it until the winner came back. A signed sale lasts 24 hours; after that the seller signs again.",
      "Hide shops without products, on the Shops page and ticked by default, leaves out shops with nothing for sale: no products, or only retired ones. Your own shops always show, and unticking it shows every shop.",
      "Editing a product in variants shows every item's own price, in your shop's currency and in each coin it takes, so changing an item's price changes that item. Items priced like the first one used to show an empty field and follow the price under Price, so changing that price changed only the first item and the ones priced like it.",
      "Use for every item, under Price, gives every item that price, and its prices in your shop's other coins, in one go.",
      "A name's dialog shows a sale, purchase or cancel once it is in a block, without opening the dialog again.",
    ],
  },
  {
    version: "2.0.0",
    date: "2026-11-05",
    title: "Q-Shop 2.0",
    notes: [
      "Same QDN data as earlier versions of Q-Shop: your shops, products, orders and reviews show here, and what you publish here still opens in them. First published as Q-Shop+ (1.0.0, October 2026) and tested with the community.",
      "Find things: search shops by name, title and description; sort by newest, recently active, most products, top rated (weighted by how many reviews) or A–Z; filter by the coins a shop takes; stars on every shop; a New products strip.",
      "Products: every shop's products in one place, newest first, with search, sorts, one or several categories, a price range and in stock only.",
      "One list of categories for every shop (based on eBay's and Amazon's), each with its icon, so the same kind of product is found together. Sellers find a category by typing what the product is (\"glasses\", \"ghee\"), and the title suggests one; products saved before keep theirs until the seller picks one.",
      "Shop pages filter and sort every product (category, price range, in stock, newest, price) and search within the shop, as a grid or a list; they open on Collections, the seller's own order, and say how many orders the shop has received. Product pages have a gallery of up to 10 pictures that zoom in full screen (pinch, wheel, double tap), share links and the collections the product is in.",
      "Descriptions with formatting (headings, bold, lists, quotes, links), kept when you paste formatted text, and Qortal links that open in Hub (a qortal:// address becomes a link by itself). Under a product's pictures in its form, add videos (a Q-Tube link, one of your videos on Qortal, or one you upload) and PDFs (a Q-Share link, or one you upload, published to Q-Share too); they show under the product's pictures, videos in their own shape (with a thumbnail you can add) and PDFs in a preview with full screen and Light, Dim and Smart pages.",
      "A meta description for your shop (up to 70 characters, with a preview): the two lines under it in the Shops list, and what its search finds.",
      "Shop logos show whole, never cut to a square; a logo or product picture with a transparent background shows without a backdrop, and a product cut-out fits whole in its square. Shop pages put where the shop is, where it ships and what it takes beside its rating, and its description in larger text.",
      "Auctions: sell a product to the highest bidder, in QORT, with a starting bid, when it runs, an optional reserve and buy-now price, and late bids that extend it. Bidders bid on its page and see the bids so far; the winner pays the winning bid through the usual checkout, and the seller can void an absurd bid or one whose winner didn't pay. Auctions are marked on their cards with the time left, and an Auctions toggle lists them, ending soonest first.",
      "Check out several shops at once: one review, one delivery address and one confirmation, then each shop paid and its order recorded in turn. A cart with several shops shows a summary with each shop's subtotal and the total.",
      "Shops pick the countries they ship to: tick a region (Europe, North America, Asia…) for all its countries, then untick the ones you don't ship to, or the USA at a tap; within the United States, every state, the lower 48 and DC, or the states you choose. Checkout tells a buyer before paying when a shop doesn't ship to their country or state.",
      "Checkout can remember your delivery address in this browser for next time (never published; Settings shows it and forgets it).",
      "Delivery prices: in the seller page's Delivery tab, sellers price delivery by zone (countries, regions and US states): the first item, each extra item, and free delivery from an amount, in the shop's currency (USD…) with QORT and ARRR from its rates, or in QORT. Shipping profiles give some products their own prices (heavy items, say). Checkout adds the fee for the buyer's address as one more line of the order, paid with it.",
      "Variants: a product can come in variants of your own (Round, Square…), each with its own values (Pale, Orange…, with a colour circle if you like), and each with its own price, stock and picture; drag to put them in order. List them as one product buyers choose from, or each on its own. Each is a product of its own, so earlier versions of Q-Shop list them too. Its page shows every item's picture, and choosing a picture chooses its item. Editing any item edits the whole product: add or take out values, rename and reorder them, and set each item's stock.",
      "A wider product form, in panels: pictures beside what it is and its price. Pictures in Shops and Products come a little closer when you point at them.",
      "Favourites: keep shops and products with the heart on their pages (or a shop card's menu), find them under the heart beside your name, and sort Shops and Products by Most loved. Hide a shop you don't want to see (Settings shows it again).",
      "Collections: sellers group their products into collections, each with a picture and a description, in the order they choose; buyers browse them at the top of a shop, switching between them smoothly, and can share a collection's link.",
      "Arrange: sellers set the order their shop's products show in, and each collection's, from the collection's editor or its line in the Products list. In the Products list a collection's title closes and opens it, with Collapse all and Expand all.",
      "Prices in USD (or another currency, PLN and ISK among them, or a ticker of your own): sellers type their own exchange rates for QORT and ARRR, and every product's QORT and ARRR price follows from them; change a rate and they all change. The QORT rate sits beside Manage Shop, to change in a tap. Nothing is fetched from outside Qortal.",
      "Pay in Qortal assets (Q-Assets) as well as QORT and ARRR, when the shop takes them. Sellers find an asset as they type its name or id; an asset that can't be split is priced and paid in whole units.",
      "A safer checkout: review, delivery and confirm steps with the amount fixed before you pay, and a payment that went through is never lost: if the order can't be recorded, it is kept so you can finish it without paying again.",
      "Sellers get a clear order mail in Q-Mail: who ordered, the items with prices and the total, the payment, and where to ship it.",
      "Your cart survives a reload, keeps every shop's items apart, shows each item on one row where there's room, and the cart button counts them.",
      "Orders: My orders with status filters and counts; once an order has shipped, mark it delivered and review the shop. For sellers, an overview, orders to handle, status updates and payment checks against the chain.",
      "Selling: Create Shop until you have one, then Manage Shop (Manage on phones) opens a seller page with products, collections, orders (opening on the ones to handle), reviews, delivery and shop settings, product prices per coin and asset, new products physical unless you pick digital, and big catalogues published in batches.",
      "Marking an order Shipped asks whether to tell the buyer by Q-Mail, with what shipped, the carrier, the tracking number and your note, ready to change or send.",
      "On your own product's page, Edit product opens its form, and View as customer shows the page as buyers see it (their buttons show, but don't work there).",
      "The product form has Collections: put a product in your collections, or take it out, as you add or edit it. A product with variants goes in with all its items.",
      "A product you've already saved can be given variants. It becomes the first item and keeps its link, reviews and favourites; the others are added as new products.",
      "Drag a product's pictures, variants and values into order, with a mouse, or on a phone by pressing and holding first (a variant by its handle).",
      "A picture added for a variant or item also joins the product's pictures (up to 10), to move or star as the main one. A product listed as one shows its starred picture on its card.",
      "Markdown in descriptions: pasted from a notes app, it comes into a product's description formatted, and a product's or shop's plain description written with it shows formatted.",
      "Recently viewed shows a product with variants once, as the one you looked at last.",
      "Delete products, one or several at once, or close your shop for good: they leave your shop here and in earlier versions of Q-Shop, and orders keep their own copy. A deleted shop's id can be used again.",
      "Trusted reviews: one per reviewer, the shop owner's own left out, and an \"Ordered here\" badge.",
      "Delivery options: sellers add Express, Tracked or their own, each priced in the zones that offer it, and buyers pick one at checkout. Pickup points have their own card, each with its country, address, days and hours (picked from a list or typed); they're free in their country, and checkout asks only who collects it and how to reach them. Product pages show what delivery costs to your country, with each option, before anything goes in the cart; Shops and Products can show only what ships to your country.",
      "Shop policies: how soon an order is dispatched, whether the shop takes returns and within how long, its terms and the languages its seller answers in, shown on the shop, its products, checkout and your order; a seller away for a while says until when. Shipped orders can carry the carrier and tracking number, which the buyer copies from the order.",
      "Each shop's cart says what delivery adds before checkout, shop pages whether they ship to your country, and product pages show more from the same shop; Products keeps what you viewed lately (on this device).",
      "Sale prices: a product's price before the sale, crossed out with what buyers save, and On sale on the Products page.",
      "Discount codes: sellers give a percentage off, free delivery, or both, for chosen products, some days, orders over an amount, or one Qortal name (who needs no code); buyers type a code at checkout and see what it takes off before they pay, and the seller's order checks each discount against the shop's codes.",
      "Prices in every coin a shop takes on its product pages (two or three side by side, more in a list), and stock counts: count a product's stock, or each variant's, and it sells out by itself.",
      "Names: buy and sell Qortal names with everything published under them, at a price or by auction, alongside the Names app's own marketplace (Settings can hide them).",
      "For sellers, the Overview shows recent activity (orders, reviews, favourites, deliveries) and a checkup that brings an older shop up to date: categories from the list, the countries it ships to, delivery prices, and products once used to charge delivery. Duplicate a product from its editor, and change several products' status at once.",
      "A walkthrough of what's new when you first open Q-Shop, and a seller guide the first time you open your shop; both again from Settings, with Help: short answers on paying, delivery, safety, problems and selling.",
      "Unpublished changes stay in view: whenever products, collections, delivery prices or discount codes wait, Manage Shop shows an orange Publish changes button at the bottom right, and leaving asks whether to publish them, keep them as drafts (kept on this device, even after a restart) or discard them.",
      "For sellers: products running low on the Overview, orders that say when they're due to leave, Copy address for shipping labels, and one price everywhere you ship as a first delivery zone.",
      "Built for phones and GO: a bottom bar with Shops, Products, Cart, Orders and Manage, a header that hides as you scroll, and dialogs that fill the screen.",
      "Four themes (Hub 3.0, Q-Shop Classic, Black and White) that follow Hub's light and dark mode, all readable at 4.5:1 contrast.",
      "Settings: a name switcher, your preferred coin, how shops show products (grid or list), blocked names, and Sync to save and restore your settings on QDN.",
      "Lighter on Qortal: nothing is published at start-up, searches are paged and cached, pictures load only on screen, and each page loads only when you open it.",
    ],
  },
];
