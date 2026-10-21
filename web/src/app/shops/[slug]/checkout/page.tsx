"use client";

import { isApiError, type QuoteInput } from "@commerce/sdk";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import type { Point } from "@/components/shop/map-picker";
import { useCart, useGuestOrders, useReferralCode, useShop } from "@/components/shop/shop-context";
import { Button, ButtonLink } from "@/components/ui/button";
import { Alert, EmptyState, Loading } from "@/components/ui/feedback";
import { Checkbox, SelectField, TextArea, TextField } from "@/components/ui/form";
import { Card, PageHeader } from "@/components/ui/layout";
import { Price } from "@/components/ui/money";
import { useApi, useSession } from "@/lib/api/client";
import { useErrorMessage } from "@/lib/errors";
import { useAction } from "@/lib/use-action";
import { PageTitle } from "@/components/ui/page-title";

const MapPicker = dynamic(() => import("@/components/shop/map-picker").then((m) => m.MapPicker), { ssr: false, loading: () => <Loading /> });

const TUNIS: Point = { latitude: 36.8065, longitude: 10.1815 };

/** Waits until the value stops changing, so typing an address does not price the basket on every key. */
function useDebounced<T>(value: T, ms: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return debounced;
}

export default function CheckoutPage() {
  const t = useTranslations("checkout");
  const tc = useTranslations("common");
  const describe = useErrorMessage();
  const shop = useShop();
  const cart = useCart();
  const api = useApi();
  const router = useRouter();
  const { status, user } = useSession();
  const [referral, setReferral] = useReferralCode();
  const [, setGuestOrders] = useGuestOrders();

  const pickup = useQuery({
    queryKey: ["pickup-locations", shop.slug],
    queryFn: () => api.shop(shop.slug).pickupLocations(),
    enabled: shop.checkout.pickupEnabled,
  });

  const [mode, setMode] = useState<"DELIVERY" | "PICKUP">(shop.checkout.deliveryEnabled ? "DELIVERY" : "PICKUP");
  const [locationId, setLocationId] = useState("");
  const [address, setAddress] = useState("");
  const [city, setCity] = useState("");
  const [point, setPoint] = useState<Point | null>(null);
  const [contact, setContact] = useState({ name: "", phone: "", email: "" });
  const [promoInput, setPromoInput] = useState("");
  const [promo, setPromo] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [saveAddress, setSaveAddress] = useState(false);
  const [addressLabel, setAddressLabel] = useState("");

  // Signed-in customers pick from their address book; the default one is filled in.
  const addresses = useQuery({ queryKey: ["my-addresses"], queryFn: () => api.me.addresses.list(), enabled: status === "signedIn" });
  const pickAddress = (id: string) => {
    const saved = addresses.data?.find((a) => a.id === id);
    if (!saved) return;
    setAddress(saved.address);
    setCity(saved.city);
    setPoint(saved.coordinates);
  };
  const defaultAddress = addresses.data?.[0];
  useEffect(() => {
    if (defaultAddress) {
      setAddress((a) => a || defaultAddress.address);
      setCity((c) => c || defaultAddress.city);
      setPoint((p) => p ?? defaultAddress.coordinates);
    }
  }, [defaultAddress]);
  const isSaved = (addresses.data ?? []).some((a) => a.address === address.trim() && a.city === city.trim());

  // Signed-in customers: start from their profile.
  useEffect(() => {
    if (user) setContact((c) => ({ name: c.name || user.fullName, phone: c.phone || user.phone || "", email: c.email || user.email }));
  }, [user]);
  useEffect(() => {
    const first = pickup.data?.[0];
    if (first && !locationId) setLocationId(first.id);
  }, [pickup.data, locationId]);

  const lines = useMemo(() => cart.lines.map(({ variantId, quantity }) => ({ variantId, quantity })), [cart.lines]);
  const fulfilment: QuoteInput["fulfilment"] | null =
    mode === "PICKUP"
      ? locationId
        ? { type: "PICKUP", locationId }
        : null
      : address.trim() && city.trim() && point
        ? { type: "DELIVERY", address: address.trim(), city: city.trim(), latitude: point.latitude, longitude: point.longitude }
        : null;
  const quoteInput: QuoteInput | null =
    fulfilment && lines.length > 0
      ? { lines, fulfilment, ...(promo ? { promoCode: promo } : {}), ...(referral ? { referralCode: referral } : {}) }
      : null;
  const debouncedInput = useDebounced(quoteInput, 400);

  const quote = useQuery({
    queryKey: ["quote", shop.slug, debouncedInput, user?.id ?? "visitor"],
    queryFn: () => api.shop(shop.slug).quote(debouncedInput!),
    enabled: debouncedInput !== null && status !== "loading",
    placeholderData: keepPreviousData,
    retry: false,
    staleTime: 0,
  });

  // A refused code is dropped so the rest of the order can still be priced.
  const quoteError = quote.error;
  useEffect(() => {
    if (isApiError(quoteError) && quoteError.code.startsWith("PROMO_")) setPromo(null);
    if (isApiError(quoteError) && quoteError.code.startsWith("REFERRAL_")) setReferral(null);
  }, [quoteError, setReferral]);

  const outOfStock = new Map<string, number>();
  if (isApiError(quoteError, "OUT_OF_STOCK") && quoteError.details && typeof quoteError.details === "object") {
    for (const line of (quoteError.details as { lines?: { variantId: string; available: number }[] }).lines ?? []) {
      outOfStock.set(line.variantId, line.available);
    }
  }

  // One idempotency key per order content: a retry of the same order reuses it, a changed order gets a new one.
  const keyRef = useRef<{ fingerprint: string; key: string } | null>(null);
  const place = useAction(async () => {
    const input = {
      ...quoteInput!,
      contact: { name: contact.name.trim(), phone: contact.phone.trim(), ...(contact.email.trim() ? { email: contact.email.trim() } : {}) },
      ...(note.trim() ? { note: note.trim() } : {}),
      expectedTotal: quote.data!.total.amount,
    };
    const fingerprint = JSON.stringify(input);
    if (keyRef.current?.fingerprint !== fingerprint) keyRef.current = { fingerprint, key: crypto.randomUUID() };
    return api.shop(shop.slug).checkout(input, keyRef.current.key);
  });

  if (cart.lines.length === 0) {
    return <EmptyState title={t("emptyCart")} action={<ButtonLink href={`/shops/${shop.slug}`}>{t("browse")}</ButtonLink>} />;
  }

  const fresh = quote.data && !quote.isFetching && JSON.stringify(debouncedInput) === JSON.stringify(quoteInput);
  const canPlace = Boolean(fresh && !quote.error && contact.name.trim() && contact.phone.trim());
  const choice = (active: boolean) =>
    `flex-1 rounded-xl border-2 px-4 py-3 text-start text-sm ${active ? "border-brand-600 bg-brand-50" : "border-slate-200 bg-white hover:border-slate-300"}`;

  return (
    <div>
      <PageTitle title={`${t("title")} · ${shop.name}`} />
      <PageHeader title={t("title")} description={t("paymentNote")} />
      <form
        className="grid gap-6 lg:grid-cols-[1fr_22rem]"
        onSubmit={async (event) => {
          event.preventDefault();
          const result = await place.run();
          if (!result.ok) {
            void quote.refetch(); // prices or stock may have moved
            return;
          }
          const { order, accessToken } = result.value;
          if (status === "signedIn" && saveAddress && fulfilment?.type === "DELIVERY" && !isSaved) {
            // Best effort: the order is placed whatever happens here (e.g. a full address book).
            await api.me.addresses
              .add({ label: addressLabel.trim() || t("addressLabelDefault"), address: fulfilment.address, city: fulfilment.city, latitude: fulfilment.latitude, longitude: fulfilment.longitude })
              .catch(() => undefined);
          }
          if (status !== "signedIn") {
            setGuestOrders((orders) => [{ id: order.id, number: order.number, accessToken, placedAt: order.createdAt }, ...orders].slice(0, 20));
          }
          cart.clear();
          setReferral(null);
          router.push(`/shops/${shop.slug}/orders/${order.id}?token=${encodeURIComponent(accessToken)}&placed=1`);
        }}
      >
        <div className="space-y-6">
          <Card title={t("howTitle")}>
            <div className="flex flex-col gap-3 sm:flex-row">
              {shop.checkout.deliveryEnabled && (
                <button type="button" className={choice(mode === "DELIVERY")} aria-pressed={mode === "DELIVERY"} onClick={() => setMode("DELIVERY")}>
                  <span className="font-semibold">{t("delivery")}</span>
                  <span className="block text-slate-500">
                    {shop.checkout.freeDeliveryThreshold ? (
                      t.rich("deliveryFeeFree", {
                        fee: () => <Price money={shop.checkout.deliveryFee} />,
                        threshold: () => <Price money={shop.checkout.freeDeliveryThreshold!} />,
                      })
                    ) : (
                      <Price money={shop.checkout.deliveryFee} />
                    )}
                  </span>
                </button>
              )}
              {shop.checkout.pickupEnabled && (
                <button type="button" className={choice(mode === "PICKUP")} aria-pressed={mode === "PICKUP"} onClick={() => setMode("PICKUP")}>
                  <span className="font-semibold">{t("pickup")}</span>
                  <span className="block text-slate-500">{t("pickupFree")}</span>
                </button>
              )}
            </div>

            <div className="mt-5 space-y-4">
              {mode === "PICKUP" ? (
                pickup.isLoading ? (
                  <Loading />
                ) : (pickup.data ?? []).length === 0 ? (
                  <Alert tone="warning">{t("noPickup")}</Alert>
                ) : (
                  <fieldset className="space-y-2">
                    <legend className="mb-2 text-sm font-medium text-slate-700">{t("pickupWhere")}</legend>
                    {pickup.data!.map((location) => (
                      <label key={location.id} className="flex cursor-pointer gap-3 rounded-lg border border-slate-200 p-3 has-checked:border-brand-500 has-checked:bg-brand-50">
                        <input type="radio" name="pickup" value={location.id} checked={locationId === location.id} onChange={() => setLocationId(location.id)} className="mt-1" />
                        <span className="text-sm">
                          <span className="font-medium">{location.name}</span>
                          <span className="block text-slate-500">
                            {location.address}, {location.city}
                            {location.phone ? ` · ${location.phone}` : ""}
                          </span>
                        </span>
                      </label>
                    ))}
                  </fieldset>
                )
              ) : (
                <>
                  {(addresses.data?.length ?? 0) > 0 && (
                    <SelectField label={t("savedAddresses")} defaultValue="" onChange={(e) => pickAddress(e.target.value)}>
                      <option value="">{t("chooseAddress")}</option>
                      {addresses.data!.map((a) => <option key={a.id} value={a.id}>{a.label} — {a.address}, {a.city}</option>)}
                    </SelectField>
                  )}
                  <TextField label={t("address")} autoComplete="street-address" required value={address} onChange={(e) => setAddress(e.target.value)} error={place.fields["fulfilment.address"]} />
                  <TextField label={t("city")} autoComplete="address-level2" required value={city} onChange={(e) => setCity(e.target.value)} error={place.fields["fulfilment.city"]} />
                  <div>
                    <p className="mb-2 text-sm font-medium text-slate-700">{t("pin")}</p>
                    <MapPicker value={point} onChange={setPoint} center={pickup.data?.[0]?.coordinates ?? TUNIS} />
                  </div>
                  {status === "signedIn" && !isSaved && (
                    <div className="space-y-3">
                      <Checkbox label={t("saveAddress")} checked={saveAddress} onChange={(e) => setSaveAddress(e.target.checked)} />
                      {saveAddress && <TextField label={t("addressLabel")} maxLength={60} placeholder={t("addressLabelDefault")} value={addressLabel} onChange={(e) => setAddressLabel(e.target.value)} />}
                    </div>
                  )}
                </>
              )}
            </div>
          </Card>

          <Card title={t("contactTitle")}>
            <div className="grid gap-4 sm:grid-cols-2">
              <TextField label={tc("name")} autoComplete="name" required value={contact.name} onChange={(e) => setContact({ ...contact, name: e.target.value })} error={place.fields["contact.name"]} />
              <TextField label={tc("phone")} type="tel" autoComplete="tel" required value={contact.phone} onChange={(e) => setContact({ ...contact, phone: e.target.value })} error={place.fields["contact.phone"]} />
              <div className="sm:col-span-2">
                <TextField
                  label={`${tc("email")} (${tc("optional")})`}
                  type="email"
                  autoComplete="email"
                  hint={t("emailHint")}
                  value={contact.email}
                  onChange={(e) => setContact({ ...contact, email: e.target.value })}
                  error={place.fields["contact.email"]}
                />
              </div>
              <div className="sm:col-span-2">
                <TextArea label={`${t("note")} (${tc("optional")})`} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
              </div>
            </div>
          </Card>
        </div>

        <aside className="space-y-4 lg:sticky lg:top-20 lg:self-start">
          <Card title={t("summary")}>
            <ul className="space-y-3 text-sm">
              {cart.lines.map((line) => {
                const priced = quote.data?.lines.find((l) => l.variantId === line.variantId);
                const available = outOfStock.get(line.variantId);
                return (
                  <li key={line.variantId}>
                    <div className="flex justify-between gap-3">
                      <span>
                        {line.quantity} × {line.productName} <span className="text-slate-500">({line.variantName})</span>
                      </span>
                      {priced && <Price money={priced.lineTotal} />}
                    </div>
                    {available !== undefined && (
                      <div className="mt-1 flex items-center justify-between gap-2 text-xs text-red-700">
                        {available > 0 ? t("onlyAvailable", { count: available }) : t("soldOut")}
                        <Button size="sm" variant="secondary" onClick={() => cart.setQuantity(line.variantId, available)}>
                          {available > 0 ? t("useAvailable") : t("removeLine")}
                        </Button>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>

            <div className="mt-4 flex gap-2 border-t border-slate-100 pt-4">
              <input
                value={promoInput}
                onChange={(e) => setPromoInput(e.target.value)}
                placeholder={t("promoPlaceholder")}
                aria-label={t("promo")}
                className="min-w-0 flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm uppercase"
              />
              <Button variant="secondary" size="sm" className="h-auto" disabled={!promoInput.trim()} onClick={() => setPromo(promoInput.trim().toUpperCase())}>
                {t("apply")}
              </Button>
            </div>
            {referral && (
              <p className="mt-2 flex items-center justify-between text-xs text-slate-500">
                {t("referral", { code: referral })}
                <button type="button" className="underline" onClick={() => setReferral(null)}>
                  {t("removeCode")}
                </button>
              </p>
            )}

            {!quoteInput ? (
              <p className="mt-4 text-sm text-slate-500">{mode === "DELIVERY" ? t("needAddress") : t("needPickup")}</p>
            ) : quote.error ? (
              <div className="mt-4">
                <Alert tone="error">{describe(quote.error)}</Alert>
              </div>
            ) : quote.data ? (
              <dl className={`mt-4 space-y-2 border-t border-slate-100 pt-4 text-sm ${fresh ? "" : "opacity-50"}`}>
                <div className="flex justify-between">
                  <dt>{t("subtotal")}</dt>
                  <dd><Price money={quote.data.subtotal} /></dd>
                </div>
                {quote.data.discount.amount > 0 && (
                  <div className="flex justify-between text-emerald-700">
                    <dt>{t("discount")}{quote.data.promoCode ? ` (${quote.data.promoCode})` : ""}</dt>
                    <dd>−<Price money={quote.data.discount} /></dd>
                  </div>
                )}
                <div className="flex justify-between">
                  <dt>{quote.data.fulfilment.type === "DELIVERY" ? t("deliveryFee") : t("pickup")}</dt>
                  <dd>{quote.data.deliveryFee.amount === 0 ? t("free") : <Price money={quote.data.deliveryFee} />}</dd>
                </div>
                <div className="flex justify-between border-t border-slate-100 pt-2 text-base font-semibold">
                  <dt>{tc("total")}</dt>
                  <dd><Price money={quote.data.total} /></dd>
                </div>
                <p className="pt-1 text-xs text-slate-500">
                  {quote.data.fulfilment.type === "DELIVERY"
                    ? t("deliveredFrom", { store: quote.data.fulfilment.location.name })
                    : t("pickupAt", { store: quote.data.fulfilment.location.name, address: quote.data.fulfilment.location.address })}
                </p>
                {quote.data.pricing === "WHOLESALE" && <p className="text-xs text-brand-700">{t("tradePricing")}</p>}
              </dl>
            ) : (
              <Loading />
            )}
          </Card>
          {place.error && <Alert tone="error">{place.error}</Alert>}
          <Button type="submit" size="lg" className="w-full" disabled={!canPlace} loading={place.pending}>
            {quote.data ? t("placeOrder") : t("placeOrderShort")}
          </Button>
          <p className="text-center text-xs text-slate-500">{t("payOnReceipt")}</p>
          <p className="text-center text-xs text-slate-500">
            {t.rich("acceptTerms", { terms: (chunks) => <Link href="/legal/terms" className="underline">{chunks}</Link>, privacy: (chunks) => <Link href="/legal/privacy" className="underline">{chunks}</Link> })}
          </p>
        </aside>
      </form>
    </div>
  );
}
