/**
 * What the walkthrough says (Simon, 2026-10-25: "when people open it for the
 * first time to give them a walk through of what is new, how to do things,
 * and especially walk them through how to sell at our new shop with all new
 * features"). Two tours: Welcome, for everyone on their first visit, and the
 * seller guide, from Manage Shop and Settings. The texts are only marked
 * here (msg): the walkthrough shows them in the app's language.
 */
import type { ReactNode } from "react";
import StorefrontOutlinedIcon from "@mui/icons-material/StorefrontOutlined";
import SearchIcon from "@mui/icons-material/Search";
import ShoppingCartOutlinedIcon from "@mui/icons-material/ShoppingCartOutlined";
import GavelOutlinedIcon from "@mui/icons-material/GavelOutlined";
import SellOutlinedIcon from "@mui/icons-material/SellOutlined";
import AutoFixHighOutlinedIcon from "@mui/icons-material/AutoFixHighOutlined";
import AddPhotoAlternateOutlinedIcon from "@mui/icons-material/AddPhotoAlternateOutlined";
import PublishOutlinedIcon from "@mui/icons-material/PublishOutlined";
import LocalShippingOutlinedIcon from "@mui/icons-material/LocalShippingOutlined";
import AccountBalanceWalletOutlinedIcon from "@mui/icons-material/AccountBalanceWalletOutlined";
import ReceiptLongOutlinedIcon from "@mui/icons-material/ReceiptLongOutlined";
import TrendingUpOutlinedIcon from "@mui/icons-material/TrendingUpOutlined";
import { msg } from "../i18n/i18n";

export type TourId = "welcome" | "seller";

export interface TourStep {
  id: string;
  icon: ReactNode;
  title: string;
  intro: string;
  /** Short points, each with a few words in bold first (the walkthrough makes <b> bold). */
  points: string[];
}

export const TOURS: Record<TourId, { title: string; steps: TourStep[] }> = {
  welcome: {
    title: msg("Welcome to Q-Shop"),
    steps: [
      {
        id: "welcome",
        icon: <StorefrontOutlinedIcon />,
        title: msg("Every Qortal shop in one place"),
        intro: msg("Q-Shop is the marketplace of Qortal: buy straight from sellers, with nothing in between."),
        points: [
          msg("<b>Pay the seller directly</b>: in QORT, Pirate Chain (ARRR) or Qortal assets (Q-Assets). Q-Shop never holds your money."),
          msg("<b>Same shops as Q-Shop</b>: everything lives on Qortal, so every shop, order and review from Q-Shop is here too."),
          msg("<b>New</b>: delivery prices and options, shop policies, tracking numbers, sales and discount codes, stock counts, auctions, names for sale, favourites, and more."),
        ],
      },
      {
        id: "find",
        icon: <SearchIcon />,
        title: msg("Find what you want"),
        intro: msg("Look across every shop at once, or browse one."),
        points: [
          msg("<b>Products</b>: every shop's products together: search, categories, a price range, In stock only, On sale and Auctions."),
          msg("<b>Shops</b>: sort by newest, top rated or most loved; filter by the coin they take and the country they ship to."),
          msg("<b>Favourites</b>: tap the heart to keep a shop or a product; they wait for you behind the heart at the top."),
          msg("<b>Product pages</b>: up to 10 pictures, videos and PDFs, and the price in every coin the shop takes."),
        ],
      },
      {
        id: "buy",
        icon: <ShoppingCartOutlinedIcon />,
        title: msg("Buy with confidence"),
        intro: msg("From cart to doorstep, you see where things stand."),
        points: [
          msg("<b>One cart</b>: for every shop: check out one shop, or all of them at once."),
          msg("<b>Delivery</b>: priced for your country on product pages and in your cart, with how much more for free delivery; right after your country, checkout lists every way it can come, a pickup point too."),
          msg("<b>Before you pay</b>: the shop's dispatch time and returns. Your order is encrypted to you and the seller."),
          msg("<b>My orders</b>: the seller's status, notes and tracking number. Mark it delivered when it arrives, then review the shop."),
        ],
      },
      {
        id: "more",
        icon: <GavelOutlinedIcon />,
        title: msg("Auctions and names"),
        intro: msg("Some things sell to the highest bidder."),
        points: [
          msg("<b>Auctions</b>: bid on a product's page and your bid shows at once, with every bidder's name; a late bid extends the auction, and the winner pays through the usual checkout."),
          msg("<b>Names</b>: buy and sell Qortal names with everything published under them, at a price or by auction."),
        ],
      },
      {
        id: "sell",
        icon: <SellOutlinedIcon />,
        title: msg("Sell on Q-Shop"),
        intro: msg("Open a shop in minutes, and reach every Qortal user."),
        points: [
          msg("<b>Products</b>: a category from one shared list, 10 pictures, videos and PDFs, variants, stock counts, sale prices, or an auction."),
          msg("<b>Delivery</b>: prices by country under names buyers see (Postbox, DHL Express…), options like Express, pickup points; your dispatch time and returns."),
          msg("<b>Prices</b>: in QORT, or in your currency (USD…) with QORT that follows your rates; take ARRR and Q-Assets too."),
          msg("<b>Orders</b>: arrive by Q-Mail and in Manage Shop, where you update their status for the buyer."),
        ],
      },
      {
        id: "existing",
        icon: <AutoFixHighOutlinedIcon />,
        title: msg("Already have a shop?"),
        intro: msg("It works as before, and a checkup brings it up to date."),
        points: [
          msg("<b>Manage Shop</b>: opens with a checkup of what to update, each in a few taps."),
          msg("<b>Categories</b>: pick them from the shared list: each product's is suggested from its title."),
          msg("<b>Shipping</b>: turn your Ships to text into countries, set delivery prices, and retire products you used to charge delivery."),
          msg("<b>Policies</b>: in Edit shop, say how soon you dispatch, whether you take returns, and the languages you answer in."),
        ],
      },
    ],
  },
  seller: {
    title: msg("How selling works"),
    steps: [
      {
        id: "products",
        icon: <AddPhotoAlternateOutlinedIcon />,
        title: msg("1. Add your products"),
        intro: msg("Manage Shop → Products → Add product."),
        points: [
          msg("<b>Title and category</b>: type what it is and a category is suggested from the shared list."),
          msg("<b>Pictures and description</b>: up to 10 pictures; add a video or a PDF to the description."),
          msg("<b>Price</b>: in QORT, or in your shop's currency (USD…) once you set rates under Shop Settings → Prices."),
          msg("<b>Options</b>: variants (sizes, colours), Count stock so it sells out by itself, a price before a sale, or an auction."),
        ],
      },
      {
        id: "publish",
        icon: <PublishOutlinedIcon />,
        title: msg("2. Publish"),
        intro: msg("What you add or change waits on this device, and an orange Publish changes button shows at the bottom."),
        points: [
          msg("<b>Publish changes</b>: sends what waits; Hub asks you to confirm and shows the small fee."),
          msg("<b>View changes</b>: says what changed, kind by kind, before it goes out; Discard drops it all."),
          msg("<b>Leaving Manage Shop</b>: with changes asks: publish them, keep them as drafts, or discard them."),
        ],
      },
      {
        id: "delivery",
        icon: <LocalShippingOutlinedIcon />,
        title: msg("3. Set up delivery"),
        intro: msg("Buyers see what delivery costs before they pay."),
        points: [
          msg("<b>Where you ship</b>: Shop Settings → Edit shop: tick regions and countries (and US states)."),
          msg("<b>Delivery prices</b>: the Delivery tab: zones by country, a price for the first item and each extra one, free from an amount (buyers see how much more they need)."),
          msg("<b>Shipping profiles</b>: give products their own prices under the name buyers choose at checkout (Postbox, DHL Express…); a product can be in several, one for each region."),
          msg("<b>Options and pickup</b>: add Express or Tracked, priced in the zones that offer it, and pickup points with their address, days and hours."),
          msg("<b>Policies</b>: your dispatch time, returns, terms and the languages you answer in, in Edit shop: buyers see them before they pay. Away for a while? Say until when."),
        ],
      },
      {
        id: "paid",
        icon: <AccountBalanceWalletOutlinedIcon />,
        title: msg("4. Get paid"),
        intro: msg("Buyers pay you directly."),
        points: [
          msg("<b>Coins</b>: QORT always; switch on Pirate Chain (ARRR) with your address, and Q-Assets, in Edit shop."),
          msg("<b>The order</b>: arrives by Q-Mail and in Orders, encrypted so only you and the buyer can read it."),
        ],
      },
      {
        id: "orders",
        icon: <ReceiptLongOutlinedIcon />,
        title: msg("5. Handle orders"),
        intro: msg("Keep the buyer posted."),
        points: [
          msg("<b>Status</b>: Received, then Shipped with the carrier and tracking number (the buyer copies it), or Refunded."),
          msg("<b>Delivered</b>: the buyer marks it when it arrives, and can then review your shop."),
          msg("<b>Overview</b>: orders to handle, products running low, and recent activity: reviews, favourites, deliveries."),
        ],
      },
      {
        id: "grow",
        icon: <TrendingUpOutlinedIcon />,
        title: msg("6. Grow your shop"),
        intro: msg("Help buyers find more."),
        points: [
          msg("<b>Collections</b>: group products (Gifts, Kitchen…); they show first on your shop page."),
          msg("<b>Arrange</b>: set the order buyers see under Collections; each collection's own from its line in Products, where collections also fold away."),
          msg("<b>Sales and codes</b>: a price before the sale shows crossed out; discount codes (Shop Settings) take a percentage or delivery off, for some products, some days, some Qortal names or a Q-Chat group's members."),
          msg("<b>Share</b>: copy your shop's or a product's link anywhere on Qortal."),
        ],
      },
    ],
  },
};
