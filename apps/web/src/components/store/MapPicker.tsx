"use client";

import "leaflet/dist/leaflet.css";
import { useEffect, useRef, useState } from "react";
import { Crosshair, Loader2 } from "lucide-react";

const PIN = (color = "#0b7a8c") =>
  `<div style="width:34px;height:42px;transform:translate(-50%,-100%)"><svg viewBox="0 0 34 42" width="34" height="42"><path d="M17 41C17 41 2 26 2 15a15 15 0 0 1 30 0c0 11-15 26-15 26Z" fill="${color}" stroke="#fff" stroke-width="2.5"/><circle cx="17" cy="15" r="6" fill="#fff"/></svg></div>`;

/** Draggable-pin map used for delivery addresses (defaults to Damascus). */
export function MapPicker({ latitude, longitude, onChange, height = 280 }: { latitude: number | null; longitude: number | null; onChange: (lat: number, lng: number) => void; height?: number }) {
  const el = useRef<HTMLDivElement>(null);
  const mapRef = useRef<any>(null);
  const markerRef = useRef<any>(null);
  const Lref = useRef<any>(null);
  const [locating, setLocating] = useState(false);
  const [error, setError] = useState("");
  const cb = useRef(onChange);
  cb.current = onChange;

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const L = (await import("leaflet")).default;
      if (cancelled || !el.current || mapRef.current) return;
      Lref.current = L;
      const lat = latitude ?? 33.5138, lng = longitude ?? 36.2765;
      const map = L.map(el.current, { zoomControl: true }).setView([lat, lng], 14);
      L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: "&copy; OpenStreetMap" }).addTo(map);
      const marker = L.marker([lat, lng], { draggable: true, icon: L.divIcon({ html: PIN(), className: "", iconSize: [0, 0] }) }).addTo(map);
      marker.on("dragend", () => { const p = marker.getLatLng(); cb.current(p.lat, p.lng); });
      map.on("click", (e: any) => { marker.setLatLng(e.latlng); cb.current(e.latlng.lat, e.latlng.lng); });
      mapRef.current = map; markerRef.current = marker;
      if (latitude == null) cb.current(lat, lng);
      setTimeout(() => map.invalidateSize(), 120);
    })();
    return () => { cancelled = true; mapRef.current?.remove(); mapRef.current = null; markerRef.current = null; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (latitude == null || longitude == null || !markerRef.current) return;
    const p = markerRef.current.getLatLng();
    if (Math.abs(p.lat - latitude) > 1e-7 || Math.abs(p.lng - longitude) > 1e-7) {
      markerRef.current.setLatLng([latitude, longitude]);
      mapRef.current?.setView([latitude, longitude], Math.max(mapRef.current.getZoom(), 14));
    }
  }, [latitude, longitude]);

  function gps() {
    setError("");
    if (!navigator.geolocation) return setError("المتصفح لا يدعم GPS.");
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => { setLocating(false); cb.current(pos.coords.latitude, pos.coords.longitude); },
      (err) => { setLocating(false); setError(err.code === 1 ? "اسمحي بالوصول للموقع من إعدادات المتصفح." : "تعذّر الحصول على موقعك. حدّدي النقطة يدوياً على الخريطة."); },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 10000 },
    );
  }

  return (
    <div>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-muted">حرّكي الدبوس أو اضغطي على الخريطة لتحديد نقطة التوصيل بدقة.</p>
        <button type="button" onClick={gps} disabled={locating} className="btn btn-soft btn-sm">{locating ? <Loader2 size={14} className="animate-spin" /> : <Crosshair size={14} />} {locating ? "جاري التحديد…" : "استخدم موقعي"}</button>
      </div>
      <div ref={el} style={{ height }} className="w-full overflow-hidden rounded-2xl border border-line bg-brand-soft" />
      {error ? <p className="mt-1.5 text-xs font-bold text-danger">{error}</p> : latitude != null && longitude != null && <p className="ltr mt-1.5 text-start text-xs text-muted">{latitude.toFixed(5)}, {longitude.toFixed(5)}</p>}
    </div>
  );
}
