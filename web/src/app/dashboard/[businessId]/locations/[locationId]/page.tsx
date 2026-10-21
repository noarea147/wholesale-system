"use client";

import type { LocationDetails } from "@commerce/sdk";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useState } from "react";
import { useBusiness } from "@/components/dashboard/business-context";
import { OpeningHoursEditor, type Hours } from "@/components/dashboard/opening-hours";
import { Button } from "@/components/ui/button";
import { Alert, Loading } from "@/components/ui/feedback";
import { Checkbox, SelectField, TextField } from "@/components/ui/form";
import { Card, PageHeader } from "@/components/ui/layout";
import { PageTitle } from "@/components/ui/page-title";
import { useErrorMessage } from "@/lib/errors";
import { useAction } from "@/lib/use-action";
import { Arrow } from "@/components/ui/arrow";

const MapPicker = dynamic(() => import("@/components/shop/map-picker").then((m) => m.MapPicker), { ssr: false, loading: () => <Loading /> });

function StaffCard({ location }: { location: LocationDetails }) {
  const t = useTranslations("locations");
  const tc = useTranslations("common");
  const { business, manage } = useBusiness();
  const queryClient = useQueryClient();
  const members = useQuery({ queryKey: ["members", business.id], queryFn: () => manage.members.list() });
  const assigned = useQuery({ queryKey: ["location-members", location.id], queryFn: () => manage.locations.members(location.id) });
  const [selected, setSelected] = useState<string[] | null>(null);
  const current = selected ?? (assigned.data ?? []).map((m) => m.id);
  const save = useAction(async () => {
    await manage.locations.setMembers(location.id, current);
    setSelected(null);
    await queryClient.invalidateQueries({ queryKey: ["location-members", location.id] });
  });
  const staff = (members.data ?? []).filter((m) => m.role === "STAFF");
  return (
    <Card title={t("staff")}>
      <p className="mb-4 text-sm text-slate-500">{t("staffHint")}</p>
      {save.error && <Alert tone="error">{save.error}</Alert>}
      {staff.length === 0 ? (
        <p className="text-sm text-slate-500">{t("noStaff")}</p>
      ) : (
        <div className="space-y-2">
          {staff.map((m) => (
            <Checkbox
              key={m.userId}
              label={m.fullName}
              hint={m.email}
              checked={current.includes(m.userId)}
              onChange={(e) => setSelected(e.target.checked ? [...current, m.userId] : current.filter((id) => id !== m.userId))}
            />
          ))}
          <Button className="mt-2" size="sm" disabled={selected === null} loading={save.pending} onClick={() => void save.run()}>{tc("save")}</Button>
        </div>
      )}
    </Card>
  );
}

export default function LocationEditorPage() {
  const t = useTranslations("locations");
  const describe = useErrorMessage();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { locationId } = useParams<{ locationId: string }>();
  const isNew = locationId === "new";
  const { business, manage, base, can } = useBusiness();
  const existing = useQuery({ queryKey: ["location", locationId], queryFn: () => manage.locations.get(locationId), enabled: !isNew });

  if (!isNew && existing.error) return <Alert tone="error">{describe(existing.error)}</Alert>;
  if (!isNew && !existing.data) return <Loading />;
  return (
    <LocationForm
      key={existing.data?.id ?? "new"}
      location={existing.data ?? null}
      readOnly={!can("MANAGER")}
      onSaved={async (saved) => {
        await queryClient.invalidateQueries({ queryKey: ["locations", business.id] });
        queryClient.setQueryData(["location", saved.id], saved);
        if (isNew) router.replace(`${base}/locations/${saved.id}`);
      }}
      title={isNew ? t("new") : existing.data!.name}
      back={<Link href={`${base}/locations`} className="text-sm text-slate-500 hover:text-slate-800"><Arrow back /> {t("title")}</Link>}
      save={(body) => (isNew ? manage.locations.create(body) : manage.locations.update(locationId, body))}
      staff={!isNew && can("MANAGER") ? <StaffCard location={existing.data!} /> : null}
    />
  );
}

type Body = Parameters<ReturnType<typeof useBusiness>["manage"]["locations"]["create"]>[0];

function LocationForm({
  location,
  readOnly,
  onSaved,
  title,
  back,
  save,
  staff,
}: {
  location: LocationDetails | null;
  readOnly: boolean;
  onSaved: (l: LocationDetails) => Promise<void>;
  title: string;
  back: React.ReactNode;
  save: (body: Body & { status?: "ACTIVE" | "INACTIVE" }) => Promise<LocationDetails>;
  staff: React.ReactNode;
}) {
  const t = useTranslations("locations");
  const tc = useTranslations("common");
  const [form, setForm] = useState({
    type: location?.type ?? ("POINT_OF_SALE" as const),
    name: location?.name ?? "",
    code: location?.code ?? "",
    phone: location?.phone ?? "",
    addressLine: location?.address.line ?? "",
    city: location?.address.city ?? "",
    country: location?.address.country ?? "TN",
    sellsOnline: location?.sellsOnline ?? true,
    deliveryRadiusKm: location?.deliveryRadiusKm === null || location?.deliveryRadiusKm === undefined ? "" : String(location.deliveryRadiusKm),
    status: location?.status ?? ("ACTIVE" as const),
  });
  const [point, setPoint] = useState(location?.coordinates ?? null);
  const [hours, setHours] = useState<Hours | null>((location?.openingHours as Hours | null) ?? null);
  const [saved, setSaved] = useState(false);
  const submit = useAction(async () => {
    const result = await save({
      type: form.type,
      name: form.name,
      code: form.code,
      phone: form.phone.trim() || null,
      addressLine: form.addressLine,
      city: form.city,
      country: form.country,
      latitude: point?.latitude ?? null,
      longitude: point?.longitude ?? null,
      sellsOnline: form.sellsOnline,
      deliveryRadiusKm: form.deliveryRadiusKm.trim() ? Number(form.deliveryRadiusKm) : null,
      openingHours: hours,
      ...(location ? { status: form.status } : {}),
    });
    await onSaved(result);
  });
  const set = (key: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    setForm({ ...form, [key]: e.target.type === "checkbox" ? (e.target as HTMLInputElement).checked : e.target.value });

  return (
    <div className="max-w-4xl space-y-6">
      <PageTitle title={title} />
      {back}
      <PageHeader title={title} />
      <form
        className="space-y-6"
        onSubmit={async (e) => {
          e.preventDefault();
          setSaved((await submit.run()).ok);
        }}
      >
        {submit.error && <Alert tone="error">{submit.error}</Alert>}
        {saved && <Alert tone="success">{tc("saved")}</Alert>}
        <fieldset disabled={readOnly} className="space-y-6">
          <Card title={t("details")}>
            <div className="grid gap-4 sm:grid-cols-2">
              {!location && (
                <SelectField label={t("type")} value={form.type} onChange={set("type")} hint={t("typeHint")}>
                  <option value="POINT_OF_SALE">{t("types.POINT_OF_SALE")}</option>
                  <option value="WAREHOUSE">{t("types.WAREHOUSE")}</option>
                </SelectField>
              )}
              <TextField label={t("name")} required value={form.name} onChange={set("name")} error={submit.fields.name} />
              <TextField label={t("code")} required maxLength={12} value={form.code} onChange={set("code")} error={submit.fields.code} hint={t("codeHint")} />
              <TextField label={tc("phone")} type="tel" value={form.phone} onChange={set("phone")} error={submit.fields.phone} />
              <TextField label={t("address")} required value={form.addressLine} onChange={set("addressLine")} error={submit.fields.addressLine} />
              <TextField label={t("city")} required value={form.city} onChange={set("city")} error={submit.fields.city} />
              <TextField label={t("country")} required maxLength={2} value={form.country} onChange={set("country")} error={submit.fields.country} hint={t("countryHint")} />
              {location && (
                <SelectField label={tc("status")} value={form.status} onChange={set("status")}>
                  <option value="ACTIVE">{t("active")}</option>
                  <option value="INACTIVE">{t("inactive")}</option>
                </SelectField>
              )}
            </div>
          </Card>
          {form.type === "POINT_OF_SALE" && (
            <Card title={t("online")}>
              <div className="space-y-4">
                <Checkbox label={t("sellsOnline")} hint={t("sellsOnlineHint")} checked={form.sellsOnline} onChange={set("sellsOnline")} />
                <TextField label={t("radius")} type="number" min={1} max={500} value={form.deliveryRadiusKm} onChange={set("deliveryRadiusKm")} error={submit.fields.deliveryRadiusKm} hint={t("radiusHint")} className="max-w-32" />
                <div>
                  <p className="mb-2 text-sm font-medium text-slate-700">{t("pin")}</p>
                  <MapPicker value={point} onChange={setPoint} center={point ?? { latitude: 36.8065, longitude: 10.1815 }} />
                  <p className="mt-1 text-xs text-slate-500">{t("pinHint")}</p>
                </div>
              </div>
            </Card>
          )}
          <Card title={t("hours")}>
            <OpeningHoursEditor value={hours} onChange={setHours} />
            {submit.fields.openingHours && <p className="mt-2 text-sm text-red-600">{submit.fields.openingHours}</p>}
          </Card>
          {!readOnly && <Button type="submit" loading={submit.pending}>{tc("save")}</Button>}
        </fieldset>
      </form>
      {staff}
    </div>
  );
}
