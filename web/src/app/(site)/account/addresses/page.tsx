"use client";

import type { SavedAddress } from "@commerce/sdk";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import dynamic from "next/dynamic";
import { useState } from "react";
import type { Point } from "@/components/shop/map-picker";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Alert, Badge, EmptyState, Loading } from "@/components/ui/feedback";
import { Checkbox, TextField } from "@/components/ui/form";
import { PageHeader } from "@/components/ui/layout";
import { PageTitle } from "@/components/ui/page-title";
import { useApi } from "@/lib/api/client";
import { useErrorMessage } from "@/lib/errors";
import { useAction } from "@/lib/use-action";

const MapPicker = dynamic(() => import("@/components/shop/map-picker").then((m) => m.MapPicker), { ssr: false, loading: () => <Loading /> });
const TUNIS: Point = { latitude: 36.8065, longitude: 10.1815 };

/** The customer's address book, offered at checkout. */
export default function AddressesPage() {
  const t = useTranslations("addresses");
  const tc = useTranslations("common");
  const describe = useErrorMessage();
  const api = useApi();
  const queryClient = useQueryClient();
  const addresses = useQuery({ queryKey: ["my-addresses"], queryFn: () => api.me.addresses.list() });
  const refresh = () => queryClient.invalidateQueries({ queryKey: ["my-addresses"] });

  const [editing, setEditing] = useState<SavedAddress | "new" | null>(null);
  const [form, setForm] = useState({ label: "", address: "", city: "", isDefault: false });
  const [point, setPoint] = useState<Point | null>(null);
  const open = (target: SavedAddress | "new") => {
    const existing = target === "new" ? null : target;
    setForm({ label: existing?.label ?? "", address: existing?.address ?? "", city: existing?.city ?? "", isDefault: existing?.isDefault ?? false });
    setPoint(existing?.coordinates ?? null);
    setEditing(target);
  };
  const save = useAction(async () => {
    const body = { label: form.label.trim(), address: form.address.trim(), city: form.city.trim(), latitude: point!.latitude, longitude: point!.longitude, ...(form.isDefault ? { isDefault: true } : {}) };
    if (editing === "new") await api.me.addresses.add(body);
    else if (editing) await api.me.addresses.update(editing.id, body);
    setEditing(null);
    await refresh();
  });
  const makeDefault = useAction(async (id: string) => {
    await api.me.addresses.update(id, { isDefault: true });
    await refresh();
  });
  const remove = useAction(async (id: string) => {
    await api.me.addresses.remove(id);
    await refresh();
  });

  const error = makeDefault.error ?? remove.error;
  return (
    <div className="max-w-3xl">
      <PageTitle title={t("title")} />
      <PageHeader title={t("title")} description={t("subtitle")} actions={<Button onClick={() => open("new")}>{t("add")}</Button>} />
      {error && <div className="mb-4"><Alert tone="error">{error}</Alert></div>}
      {addresses.error ? (
        <Alert tone="error">{describe(addresses.error)}</Alert>
      ) : !addresses.data ? (
        <Loading />
      ) : addresses.data.length === 0 ? (
        <EmptyState title={t("empty")}>{t("emptyHint")}</EmptyState>
      ) : (
        <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white">
          {addresses.data.map((a) => (
            <li key={a.id} className="flex flex-wrap items-center justify-between gap-3 p-4 text-sm">
              <span>
                <span className="font-medium">{a.label}</span> {a.isDefault && <Badge tone="success">{t("default")}</Badge>}
                <span className="block text-slate-500">{a.address}, {a.city}</span>
              </span>
              <span className="flex flex-wrap gap-1">
                {!a.isDefault && <Button size="sm" variant="ghost" onClick={() => void makeDefault.run(a.id)}>{t("makeDefault")}</Button>}
                <Button size="sm" variant="ghost" onClick={() => open(a)}>{tc("edit")}</Button>
                <Button size="sm" variant="ghost" onClick={() => void remove.run(a.id)}>{tc("delete")}</Button>
              </span>
            </li>
          ))}
        </ul>
      )}

      <Dialog
        open={editing !== null}
        onClose={() => setEditing(null)}
        title={editing === "new" ? t("add") : t("edit")}
        footer={
          <>
            <Button variant="ghost" onClick={() => setEditing(null)}>{tc("cancel")}</Button>
            <Button disabled={!form.label.trim() || form.address.trim().length < 3 || !form.city.trim() || !point} loading={save.pending} onClick={() => void save.run()}>
              {tc("save")}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          {save.error && <Alert tone="error">{save.error}</Alert>}
          <TextField label={t("label")} required maxLength={60} placeholder={t("labelPlaceholder")} value={form.label} onChange={(e) => setForm({ ...form, label: e.target.value })} error={save.fields.label} />
          <TextField label={t("address")} required autoComplete="street-address" value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} error={save.fields.address} />
          <TextField label={t("city")} required autoComplete="address-level2" value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} error={save.fields.city} />
          <div>
            <p className="mb-2 text-sm font-medium text-slate-700">{t("pin")}</p>
            {editing !== null && <MapPicker value={point} onChange={setPoint} center={point ?? TUNIS} />}
          </div>
          {!(editing !== "new" && editing?.isDefault) && <Checkbox label={t("makeDefault")} checked={form.isDefault} onChange={(e) => setForm({ ...form, isDefault: e.target.checked })} />}
        </div>
      </Dialog>
    </div>
  );
}
