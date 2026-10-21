"use client";

import "leaflet/dist/leaflet.css";
import type { Map as LeafletMap, CircleMarker } from "leaflet";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";
import { Button } from "../ui/button";

export interface Point {
  latitude: number;
  longitude: number;
}

/**
 * Where to deliver: tap the map or use the phone's location. Orders are routed to the nearest
 * store from this point, so it matters more than the typed address.
 */
export function MapPicker({ value, onChange, center }: { value: Point | null; onChange: (point: Point) => void; center: Point }) {
  const t = useTranslations("checkout");
  const container = useRef<HTMLDivElement>(null);
  const map = useRef<LeafletMap | null>(null);
  const marker = useRef<CircleMarker | null>(null);
  const [locating, setLocating] = useState(false);
  const [geoError, setGeoError] = useState(false);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  useEffect(() => {
    let cancelled = false;
    void import("leaflet").then((L) => {
      if (cancelled || !container.current || map.current) return;
      const start = value ?? center;
      const m = L.map(container.current, { scrollWheelZoom: false }).setView([start.latitude, start.longitude], value ? 16 : 12);
      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 19,
        // OpenStreetMap refuses tile requests without a Referer, and the site sends none by default
        // (tokens live in some URLs). "strict-origin" sends only https://our-site/, never a path.
        referrerPolicy: "strict-origin",
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
      }).addTo(m);
      m.on("click", (event) => onChangeRef.current({ latitude: event.latlng.lat, longitude: event.latlng.lng }));
      map.current = m;
    });
    return () => {
      cancelled = true;
      map.current?.remove();
      map.current = null;
      marker.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!value || !map.current) return;
    void import("leaflet").then((L) => {
      if (!map.current) return;
      const at: [number, number] = [value.latitude, value.longitude];
      if (marker.current) marker.current.setLatLng(at);
      else marker.current = L.circleMarker(at, { radius: 10, color: "#1f57c7", fillColor: "#2f6fe4", fillOpacity: 0.8 }).addTo(map.current);
    });
  }, [value]);

  return (
    <div className="space-y-2">
      <div ref={container} dir="ltr" className="h-64 w-full overflow-hidden rounded-xl border border-slate-300" role="application" aria-label={t("mapLabel")} />
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <Button
          variant="secondary"
          size="sm"
          loading={locating}
          onClick={() => {
            if (!navigator.geolocation) return setGeoError(true);
            setLocating(true);
            setGeoError(false);
            navigator.geolocation.getCurrentPosition(
              (position) => {
                setLocating(false);
                const point = { latitude: position.coords.latitude, longitude: position.coords.longitude };
                onChangeRef.current(point);
                map.current?.setView([point.latitude, point.longitude], 16);
              },
              () => {
                setLocating(false);
                setGeoError(true);
              },
              { enableHighAccuracy: true, timeout: 10_000 },
            );
          }}
        >
          {t("useMyLocation")}
        </Button>
        <span className={value ? "text-emerald-700" : "text-slate-500"}>{value ? t("pinSet") : t("tapMap")}</span>
        {geoError && <span className="text-red-600">{t("locationDenied")}</span>}
      </div>
    </div>
  );
}
