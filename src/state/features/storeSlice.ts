import { createSlice } from "@reduxjs/toolkit";
import { CurrentStore, DataContainer } from "./globalSlice";
import { ForeignCoins } from "../../components/modals/CreateStoreModal";
import { readStoredSettings } from "../../utils/settingsStorage";
import { assetIdOf, isCoinTicker } from "../../money/coins";

interface GlobalState {
  myStores: Store[];
  hashMapStores: Record<string, Store>;
  storeId: string | null;
  storeOwner: string | null;
  storeReviews: StoreReview[];
  hashMapStoreReviews: Record<string, StoreReview>;
  currentViewedStore: CurrentStore | null;
  viewedStoreDataContainer: DataContainer | null;
  /** The coin the buyer prefers to see and pay in (QORT, ARRR, or ASSET:<id>). */
  preferredCoin: string
}

const initialState: GlobalState = {
  myStores: [],
  hashMapStores: {},
  storeId: null,
  storeOwner: null,
  storeReviews: [],
  hashMapStoreReviews: {},
  // user is viewing this shop, doesn't own it
  currentViewedStore: null, 
  viewedStoreDataContainer: null,
  preferredCoin: storedPreferredCoin()
};

/**
 * The saved preferred coin, else QORT. A plain "QORT" on purpose: importing
 * the shop page's CoinFilter here pulled the whole lazy shop page (and its
 * imports) into the chunk every screen loads.
 */
function storedPreferredCoin(): string {
  const coin = readStoredSettings().preferredCoin;
  return typeof coin === "string" && (isCoinTicker(coin) || assetIdOf(coin) !== null) ? coin : "QORT";
}

export interface Price {
  currency: string;
  value: number;
}
export interface Product {
  title?: string;
  description?: string;
  created: number;
  user: string;
  id: string;
  category?: string;
  categoryName?: string;
  tags?: string[];
  updated?: number;
  isValid?: boolean;
  price?: Price[];
  images?: string[];
  type?: string;
  catalogueId: string;
  status?: string;
  mainImageIndex?: number;
  isUpdate?: boolean;
}

export interface Store {
  title: string;
  description: string;
  created: number;
  owner: string;
  id: string;
  category?: string;
  categoryName?: string;
  tags?: string[];
  updated?: number;
  isValid?: boolean;
  logo?: string;
  location?: string;
  shipsTo?: string;
  shortStoreId?: string;
  foreignCoins?: ForeignCoins;
  supportedCoins?: string[];
  /** + app, additive: Qortal assets the shop accepts. */
  acceptedAssets?: { id: number; name: string }[];
}

export interface StoreReview {
  id: string;
  name: string;
  title: string;
  description: string;
  created: number;
  rating: number;
  updated?: number;
}

export const storeSlice = createSlice({
  name: "store",
  initialState,
  reducers: {
    setAllMyStores: (state, action) => {
      state.myStores = action.payload;
    },
    addToAllMyStores: (state, action) => {
      state.myStores.push(action.payload);
    },
    setViewedStoreDataContainer: (state, action) => {
      state.viewedStoreDataContainer = action.payload;
    },
    clearViewedStoreDataContainer: (state) => {
      state.viewedStoreDataContainer = null;
    },
    addToHashMapStores: (state, action) => {
      const store = action.payload;
      state.hashMapStores[store?.id] = store;
    },
    removeFromHashMapStores: (state, action) => {
      const storeId = action.payload;
      delete state.hashMapStores[storeId];
    },
    addToHashMapStoreReviews: (state, action) => {
      const review = action.payload;
      state.hashMapStoreReviews[review.id] = review;
    },
    setStoreId: (state, action) => {
      state.storeId = action.payload;
    },
    setStoreOwner: (state, action) => {
      state.storeOwner = action.payload;
    },
    setCurrentViewedStore: (state, action) => {
      state.currentViewedStore = action.payload;
    },
    addToReviews: (state, action) => {
      const newReview = action.payload;
      state.storeReviews.unshift(newReview);
    },
    setPreferredCoin: (state, action) => {
      const coin: string = action.payload;
      state.preferredCoin = coin
    },
  }
});

export const {
  addToAllMyStores,
  setAllMyStores,
  setCurrentViewedStore,
  setViewedStoreDataContainer,
  clearViewedStoreDataContainer,
  addToHashMapStores,
  removeFromHashMapStores,
  setStoreId,
  setStoreOwner,
  addToHashMapStoreReviews,
  addToReviews,
  setPreferredCoin
} = storeSlice.actions;

export default storeSlice.reducer;
