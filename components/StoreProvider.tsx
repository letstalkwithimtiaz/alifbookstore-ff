"use client";

import React, {
  createContext,
  useContext,
  useEffect,
  useState,
  useCallback,
  useMemo,
  useSyncExternalStore,
} from "react";
import { BOOKS, Book } from "@/lib/books";
import { bookDocumentToBook } from "@/lib/store-helpers";
import { BookDocument } from "@/lib/types";

export interface CartItem {
  bookId: string;
  qty: number;
}

export interface OrderRecord {
  orderId: string;
  createdAt: string;
  customer: {
    name: string;
    mobile: string;
    email: string;
    city: string;
    address: string;
    paymentMethod: "UPI" | "Card" | "COD";
  };
  items: Array<{
    book: Book;
    qty: number;
  }>;
  mrpTotal: number;
  subtotal: number;
  mrpSavings: number;
  couponCode: string | null;
  couponDiscount: number;
  shippingFee: number;
  codFee: number;
  grandTotal: number;
}

interface ToastState {
  id: number;
  message: string;
  tone: "default" | "success" | "error";
}

interface PersistedSnapshot {
  hydrated: boolean;
  cart: CartItem[];
  wishlist: string[];
  lastOrder: OrderRecord | null;
}

interface StoreContextValue {
  hydrated: boolean;
  cart: CartItem[];
  wishlist: string[];
  lastOrder: OrderRecord | null;
  toast: ToastState | null;
  cartCount: number;
  cartSummary: {
    items: Array<{ book: Book; qty: number }>;
    mrpTotal: number;
    subtotal: number;
    mrpSavings: number;
    shippingFee: number;
    freeShippingThreshold: number;
    amountToFreeShipping: number;
    totalBeforeCod: number;
  };
  addToCart: (bookId: string, qty?: number, silent?: boolean) => void;
  updateCartQty: (bookId: string, qty: number) => void;
  removeFromCart: (bookId: string) => void;
  clearCart: () => void;
  toggleWishlist: (bookId: string) => void;
  isWishlisted: (bookId: string) => boolean;
  placeOrder: (
    customer: OrderRecord["customer"],
    directBookId?: string
  ) => OrderRecord | null;
  registerBooks: (books: Book[]) => void;
  findBook: (bookId: string) => Book | undefined;
  showToast: (message: string, tone?: ToastState["tone"]) => void;
  dismissToast: () => void;
}

const StoreContext = createContext<StoreContextValue | null>(null);

const STORAGE_KEYS = {
  cart: "alm_next_cart_v1",
  wishlist: "alm_next_wishlist_v1",
  lastOrder: "alm_next_last_order_v1",
};

const FREE_SHIPPING_THRESHOLD = 500;
const BASE_SHIPPING_FEE = 49;

const SERVER_SNAPSHOT: PersistedSnapshot = {
  hydrated: false,
  cart: [],
  wishlist: [],
  lastOrder: null,
};

let clientSnapshot: PersistedSnapshot = { ...SERVER_SNAPSHOT };
const listeners = new Set<() => void>();

function emitSnapshot(next: Partial<PersistedSnapshot>) {
  clientSnapshot = { ...clientSnapshot, ...next };
  listeners.forEach((l) => l());
}

function saveToLocalStorage(snap: PersistedSnapshot) {
  try {
    localStorage.setItem(STORAGE_KEYS.cart, JSON.stringify(snap.cart));
    localStorage.setItem(STORAGE_KEYS.wishlist, JSON.stringify(snap.wishlist));
    if (snap.lastOrder) {
      localStorage.setItem(STORAGE_KEYS.lastOrder, JSON.stringify(snap.lastOrder));
    }
  } catch {
    // ignore storage errors
  }
}

let storageHydratedOnce = false;

function subscribeStore(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getClientSnapshot(): PersistedSnapshot {
  return clientSnapshot;
}

function getServerSnapshot(): PersistedSnapshot {
  return SERVER_SNAPSHOT;
}

export function StoreProvider({ children }: { children: React.ReactNode }) {
  const snapshot = useSyncExternalStore(
    subscribeStore,
    getClientSnapshot,
    getServerSnapshot
  );

  const [toast, setToast] = useState<ToastState | null>(null);
  const [catalogMap, setCatalogMap] = useState<Record<string, Book>>(() => {
    const map: Record<string, Book> = {};
    for (const b of BOOKS) map[b.id] = b;
    return map;
  });

  const registerBooks = useCallback((books: Book[]) => {
    setCatalogMap((prev) => {
      const next = { ...prev };
      let changed = false;
      for (const b of books) {
        if (!next[b.id] || next[b.id].price !== b.price || next[b.id].stock !== b.stock) {
          next[b.id] = b;
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, []);

  const findBook = useCallback(
    (bookId: string) => catalogMap[bookId],
    [catalogMap]
  );

  useEffect(() => {
    fetch("/api/books?limit=50")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.items?.length) {
          registerBooks((d.items as BookDocument[]).map(bookDocumentToBook));
        }
      })
      .catch(() => {});
  }, [registerBooks]);

  useEffect(() => {
    if (storageHydratedOnce) return;
    storageHydratedOnce = true;

    let cart = SERVER_SNAPSHOT.cart;
    let wishlist = SERVER_SNAPSHOT.wishlist;
    let lastOrder: OrderRecord | null = null;

    try {
      const savedCart = localStorage.getItem(STORAGE_KEYS.cart);
      if (savedCart) {
        const parsed = JSON.parse(savedCart);
        if (Array.isArray(parsed)) {
          cart = parsed.filter(
            (item) => item && typeof item.bookId === "string" && item.qty > 0
          );
        }
      }
      const savedWish = localStorage.getItem(STORAGE_KEYS.wishlist);
      if (savedWish) {
        const parsedWish = JSON.parse(savedWish);
        if (Array.isArray(parsedWish)) {
          wishlist = parsedWish.filter((id) => typeof id === "string");
        }
      }
      const savedOrder = localStorage.getItem(STORAGE_KEYS.lastOrder);
      if (savedOrder) {
        lastOrder = JSON.parse(savedOrder);
      }
    } catch {
      // ignore storage errors
    }

    emitSnapshot({
      hydrated: true,
      cart,
      wishlist,
      lastOrder,
    });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 3200);
    return () => clearTimeout(timer);
  }, [toast]);

  const showToast = useCallback((message: string, tone: ToastState["tone"] = "default") => {
    setToast({ id: Date.now(), message, tone });
  }, []);

  const dismissToast = useCallback(() => {
    setToast(null);
  }, []);

  const addToCart = useCallback(
    (bookId: string, qty = 1, silent = false) => {
      const book = catalogMap[bookId];
      if (!book || book.stock <= 0) {
        if (!silent && book && book.stock <= 0) {
          showToast("This book is currently out of stock.", "error");
        }
        return;
      }
      const existing = clientSnapshot.cart.find((item) => item.bookId === bookId);
      const nextCart = existing
        ? clientSnapshot.cart.map((item) =>
            item.bookId === bookId
              ? { ...item, qty: Math.min(item.qty + qty, book.stock) }
              : item
          )
        : [...clientSnapshot.cart, { bookId, qty: Math.min(qty, book.stock) }];

      emitSnapshot({ cart: nextCart });
      saveToLocalStorage(clientSnapshot);

      if (!silent) {
        showToast(
          `Added "${book.title.slice(0, 34)}${book.title.length > 34 ? "..." : ""}" to cart`,
          "success"
        );
      }
    },
    [catalogMap, showToast]
  );

  const updateCartQty = useCallback(
    (bookId: string, qty: number) => {
      const book = catalogMap[bookId];
      const maxStock = book ? book.stock : 20;
    const nextCart =
      qty <= 0
        ? clientSnapshot.cart.filter((item) => item.bookId !== bookId)
        : clientSnapshot.cart.map((item) =>
            item.bookId === bookId ? { ...item, qty: Math.min(qty, maxStock) } : item
          );
    emitSnapshot({ cart: nextCart });
    saveToLocalStorage(clientSnapshot);
  }, [catalogMap]);

  const removeFromCart = useCallback(
    (bookId: string) => {
      const nextCart = clientSnapshot.cart.filter((item) => item.bookId !== bookId);
      emitSnapshot({ cart: nextCart });
      saveToLocalStorage(clientSnapshot);
      showToast("Removed item from cart");
    },
    [showToast]
  );

  const clearCart = useCallback(() => {
    emitSnapshot({ cart: [] });
    saveToLocalStorage(clientSnapshot);
  }, []);

  const toggleWishlist = useCallback(
    (bookId: string) => {
      const book = catalogMap[bookId];
      const exists = clientSnapshot.wishlist.includes(bookId);
      const nextWishlist = exists
        ? clientSnapshot.wishlist.filter((id) => id !== bookId)
        : [bookId, ...clientSnapshot.wishlist];

      emitSnapshot({ wishlist: nextWishlist });
      saveToLocalStorage(clientSnapshot);

      if (book) {
        showToast(
          exists ? "Removed from saved wishlist" : "Saved to wishlist",
          exists ? "default" : "success"
        );
      }
    },
    [catalogMap, showToast]
  );

  const isWishlisted = useCallback(
    (bookId: string) => snapshot.wishlist.includes(bookId),
    [snapshot.wishlist]
  );

  const cartSummary = useMemo(() => {
    const items = snapshot.cart
      .map((item) => {
        const book = catalogMap[item.bookId];
        return book ? { book, qty: item.qty } : null;
      })
      .filter((x): x is { book: Book; qty: number } => Boolean(x));

    const mrpTotal = items.reduce((acc, item) => acc + item.book.mrp * item.qty, 0);
    const subtotal = items.reduce((acc, item) => acc + item.book.price * item.qty, 0);
    const mrpSavings = Math.max(0, mrpTotal - subtotal);

    const qualifiesFreeShip = items.length === 0 || subtotal >= FREE_SHIPPING_THRESHOLD;
    const shippingFee = qualifiesFreeShip ? 0 : BASE_SHIPPING_FEE;

    return {
      items,
      mrpTotal,
      subtotal,
      mrpSavings,
      shippingFee,
      freeShippingThreshold: FREE_SHIPPING_THRESHOLD,
      amountToFreeShipping: Math.max(0, FREE_SHIPPING_THRESHOLD - subtotal),
      totalBeforeCod: subtotal + shippingFee,
    };
  }, [snapshot.cart, catalogMap]);

  const placeOrder = useCallback(
    (customer: OrderRecord["customer"], directBookId?: string): OrderRecord | null => {
      const directBook = directBookId ? catalogMap[directBookId] : null;
      const sourceItems =
        cartSummary.items.length > 0
          ? cartSummary.items
          : directBook
          ? [{ book: directBook, qty: 1 }]
          : [];

      if (sourceItems.length === 0) return null;

      const mrpTotal = sourceItems.reduce((acc, item) => acc + item.book.mrp * item.qty, 0);
      const subtotal = sourceItems.reduce((acc, item) => acc + item.book.price * item.qty, 0);
      const mrpSavings = Math.max(0, mrpTotal - subtotal);
      const shippingFee = subtotal >= FREE_SHIPPING_THRESHOLD ? 0 : BASE_SHIPPING_FEE;
      const codFee = customer.paymentMethod === "COD" ? 30 : 0;
      const grandTotal = subtotal + shippingFee + codFee;

      const orderId = `ALM-${Math.floor(100000 + Math.random() * 900000)}`;
      const record: OrderRecord = {
        orderId,
        createdAt: new Date().toLocaleString("en-IN", {
          dateStyle: "medium",
          timeStyle: "short",
        }),
        customer,
        items: sourceItems,
        mrpTotal,
        subtotal,
        mrpSavings,
        couponCode: null,
        couponDiscount: 0,
        shippingFee,
        codFee,
        grandTotal,
      };

      emitSnapshot({
        lastOrder: record,
        cart: [],
      });
      saveToLocalStorage(clientSnapshot);
      showToast(`Order ${orderId} confirmed!`, "success");
      return record;
    },
    [cartSummary.items, showToast, catalogMap]
  );

  const cartCount = useMemo(
    () => cartSummary.items.reduce((sum, item) => sum + item.qty, 0),
    [cartSummary.items]
  );

  const value: StoreContextValue = {
    hydrated: snapshot.hydrated,
    cart: snapshot.cart,
    wishlist: snapshot.wishlist,
    lastOrder: snapshot.lastOrder,
    toast,
    cartCount,
    cartSummary,
    addToCart,
    updateCartQty,
    removeFromCart,
    clearCart,
    toggleWishlist,
    isWishlisted,
    placeOrder,
    registerBooks,
    findBook,
    showToast,
    dismissToast,
  };

  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>;
}

export function useStore() {
  const ctx = useContext(StoreContext);
  if (!ctx) {
    throw new Error("useStore must be used inside StoreProvider");
  }
  return ctx;
}
