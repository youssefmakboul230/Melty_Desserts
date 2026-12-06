"use client";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { useEffect, useRef, useState } from "react";

export type PickerLabels = { searchPlaceholder: string; search: string; searching: string; useMyLocation: string; hint: string; notFound: string; geoDenied: string; geoBlocked: string; geoUnavailable: string; geoTimeout: string; mapLabel: string };
export type Point = { lat: number; lng: number };

const CAIRO: Point = { lat: 30.0444, lng: 31.2357 };
const pin = L.divIcon({
  className: "",
  html: '<svg width="34" height="44" viewBox="0 0 34 44" xmlns="http://www.w3.org/2000/svg"><path d="M17 43C17 43 32 27 32 16A15 15 0 0 0 2 16C2 27 17 43 17 43Z" fill="#4b1d3f" stroke="#fff" stroke-width="2"/><circle cx="17" cy="16" r="6" fill="#f7d9e3"/></svg>',
  iconSize: [34, 44], iconAnchor: [17, 43],
});

type Hit = { lat: string; lon: string; display_name: string };

/**
 * Map with a draggable pin (Leaflet + OpenStreetMap, free, no API key).
 * Search / reverse lookups use OpenStreetMap's Nominatim, only when the person presses Search or places a pin.
 */
export default function LocationPicker({ value, onChange, onAddress, labels, lang, center }: {
  value: Point | null; onChange: (p: Point) => void; onAddress?: (text: string) => void; labels: PickerLabels; lang: string; center?: Point | null;
}) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const marker = useRef<L.Marker | null>(null);
  const cb = useRef({ onChange, onAddress, lang });
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [q, setQ] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { cb.current = { onChange, onAddress, lang }; });

  useEffect(() => {
    if (!el.current || map.current) return;
    const start = value ?? center ?? CAIRO;
    const m = L.map(el.current, { zoomControl: true, scrollWheelZoom: false }).setView([start.lat, start.lng], value ? 16 : 11);
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' }).addTo(m);
    const place = (p: Point, lookup: boolean) => {
      if (!marker.current) {
        marker.current = L.marker([p.lat, p.lng], { icon: pin, draggable: true }).addTo(m);
        marker.current.on("dragend", () => { const ll = marker.current!.getLatLng(); place({ lat: ll.lat, lng: ll.lng }, true); });
      } else marker.current.setLatLng([p.lat, p.lng]);
      cb.current.onChange({ lat: Math.round(p.lat * 1e6) / 1e6, lng: Math.round(p.lng * 1e6) / 1e6 });
      if (lookup && cb.current.onAddress) {
        clearTimeout(timer.current);
        timer.current = setTimeout(async () => {
          try {
            const r = await fetch(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${p.lat}&lon=${p.lng}&accept-language=${cb.current.lang}`);
            const j = (await r.json()) as { display_name?: string };
            if (j.display_name) cb.current.onAddress?.(j.display_name.split(",").slice(0, 3).join(",").trim());
          } catch { /* the address field is optional help only */ }
        }, 800);
      }
    };
    m.on("click", (e: L.LeafletMouseEvent) => place({ lat: e.latlng.lat, lng: e.latlng.lng }, true));
    (m as unknown as { _place: typeof place })._place = place;
    if (value) place(value, false);
    map.current = m;
    return () => { clearTimeout(timer.current); m.remove(); map.current = null; marker.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const goTo = (p: Point, zoom = 16) => {
    const m = map.current as (L.Map & { _place?: (p: Point, lookup: boolean) => void }) | null;
    if (!m) return;
    m.setView([p.lat, p.lng], zoom);
    m._place?.(p, true);
  };

  async function search() {
    const text = q.trim();
    if (text.length < 3 || busy) return;
    setBusy(true); setMsg(labels.searching);
    try {
      const r = await fetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&countrycodes=eg&accept-language=${lang}&q=${encodeURIComponent(text)}`);
      const j = (await r.json()) as Hit[];
      if (j[0]) { setMsg(null); goTo({ lat: Number(j[0].lat), lng: Number(j[0].lon) }); } else setMsg(labels.notFound);
    } catch { setMsg(labels.notFound); }
    setBusy(false);
  }
  const watching = useRef<PermissionStatus | null>(null);
  function locate() {
    if (!navigator.geolocation) { setMsg(labels.geoDenied); return; }
    setMsg(labels.searching);
    navigator.geolocation.getCurrentPosition(
      (pos) => { setMsg(null); goTo({ lat: pos.coords.latitude, lng: pos.coords.longitude }, 17); },
      (err) => {
        if (err.code === err.PERMISSION_DENIED) {
          setMsg(labels.geoBlocked);
          // as soon as the person allows location in the browser, continue by itself
          if (!watching.current && navigator.permissions?.query) {
            navigator.permissions.query({ name: "geolocation" }).then((st) => {
              watching.current = st;
              st.onchange = () => { if (st.state === "granted") { st.onchange = null; watching.current = null; locate(); } };
            }).catch(() => {});
          }
        } else if (err.code === err.POSITION_UNAVAILABLE) setMsg(labels.geoUnavailable);
        else setMsg(labels.geoTimeout);
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 });
  }
  useEffect(() => () => { if (watching.current) watching.current.onchange = null; }, []);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        <input value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void search(); } }} placeholder={labels.searchPlaceholder} aria-label={labels.searchPlaceholder}
          className="w-full basis-full rounded-full border border-plum/20 bg-white px-4 py-3 text-base outline-none focus:border-plum focus:ring-2 focus:ring-plum/20" />
        <button type="button" onClick={search} disabled={busy} className="flex-1 rounded-full border-2 border-plum px-5 py-3 text-sm font-semibold transition hover:bg-plum hover:text-blush disabled:opacity-60">{labels.search}</button>
        <button type="button" onClick={locate} className="flex-1 rounded-full border-2 border-plum/25 px-5 py-3 text-sm font-semibold transition hover:border-plum">{labels.useMyLocation}</button>
      </div>
      {msg && <p role="status" className="rounded-2xl bg-blush/50 px-4 py-3 text-sm font-medium text-plum">{msg}</p>}
      <div className="relative overflow-hidden rounded-3xl ring-1 ring-plum/15">
        <div ref={el} dir="ltr" role="application" aria-label={labels.mapLabel} className="z-0 h-72 w-full sm:h-80" />
        {!value && <p className="pointer-events-none absolute inset-x-4 bottom-8 z-[500] rounded-2xl bg-plum/85 px-4 py-3 text-center text-sm font-medium text-blush backdrop-blur">{labels.hint}</p>}
      </div>
    </div>
  );
}
