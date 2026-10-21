"use client";

import type { Money, ShopInfo } from "@commerce/sdk";
import { createContext, use, useCallback, useMemo, type ReactNode } from "react";
import { useLocalValue } from "@/lib/local-store";

const ShopContext = createContext<ShopInfo | null>(null);

export function ShopProvider({ shop, children }: { shop: ShopInfo; children: ReactNode }) {
  return <ShopContext value={shop}>{children}</ShopContext>;
}

export function useShop(): ShopInfo {
  const shop = use(ShopContext);
  if (!shop) throw new Error("useShop outside ShopProvider");
  return shop;
}

/** What the cart remembers to show a line before the API prices it again. */
export interface CartLine {
  variantId: string;
  quantity: number;
  productSlug: string;
  productName: string;
  variantName: string;
  unitPrice: Money;
  imageUrl: string | null;
  minOrderQuantity: number;
}

const MAX_QUANTITY = 9_999;

export function useCart() {
  const { slug } = useShop();
  const [lines, setLines] = useLocalValue<CartLine[]>(`cart:${slug}`, []);

  const add = useCallback(
    (line: CartLine) =>
      setLines((current) => {
        const existing = current.find((l) => l.variantId === line.variantId);
        if (!existing) return [...current, { ...line, quantity: Math.min(line.quantity, MAX_QUANTITY) }];
        return current.map((l) => (l.variantId === line.variantId ? { ...line, quantity: Math.min(l.quantity + line.quantity, MAX_QUANTITY) } : l));
      }),
    [setLines],
  );
  const setQuantity = useCallback(
    (variantId: string, quantity: number) =>
      setLines((current) =>
        quantity <= 0
          ? current.filter((l) => l.variantId !== variantId)
          : current.map((l) => (l.variantId === variantId ? { ...l, quantity: Math.min(Math.floor(quantity), MAX_QUANTITY) } : l)),
      ),
    [setLines],
  );
  const clear = useCallback(() => setLines([]), [setLines]);

  return useMemo(() => {
    const count = lines.reduce((sum, l) => sum + l.quantity, 0);
    return { lines, count, add, setQuantity, clear };
  }, [lines, add, setQuantity, clear]);
}

/** A partner's referral code from a `?ref=` link, kept for this shop until an order uses it. */
export function useReferralCode() {
  const { slug } = useShop();
  return useLocalValue<string | null>(`ref:${slug}`, null);
}

/** Orders placed without an account on this device, so guests can find them again. */
export interface GuestOrderRef {
  id: string;
  number: number;
  accessToken: string;
  placedAt: string;
}

export function useGuestOrders() {
  const { slug } = useShop();
  return useLocalValue<GuestOrderRef[]>(`orders:${slug}`, []);
}
