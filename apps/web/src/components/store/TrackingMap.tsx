"use client";

import "leaflet/dist/leaflet.css";
import { useEffect, useRef } from "react";

const pin = (color: string, glyph: string) =>
  `<div style="transform:translate(-50%,-100%);display:grid;place-items:center;width:38px;height:46px"><svg viewBox="0 0 38 46" width="38" height="46"><path d="M19 45C19 45 3 28 3 17a16 16 0 0 1 32 0c0 11-16 28-16 28Z" fill="${color}" stroke="#fff" stroke-width="2.5"/></svg><span style="position:absolute;top:8px;font-size:16px">${glyph}</span></div>`;

/** Live delivery map: warehouse → (driver) → customer address. */
export function TrackingMap({ live, height = 300 }: { live: any; height?: number }) {
  const el = useRef<HTMLDivElement>(null);
  const state = useRef<{ map: any; layers: any[]; L: any }>({ map: null, layers: [], L: null });

  useEffect(() => {
    let dead = false;
    (async () => {
      const L = (await import("leaflet")).default;
      if (dead || !el.current || state.current.map) return;
      const map = L.map(el.current, { zoomControl: false }).setView([33.5138, 36.2765], 13);
      L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: "© OpenStreetMap" }).addTo(map);
      L.control.zoom({ position: "bottomleft" }).addTo(map);
      state.current = { map, layers: [], L };
      render();
    })();
    return () => { dead = true; state.current.map?.remove(); state.current = { map: null, layers: [], L: null }; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  function render() {
    const { map, L } = state.current;
    if (!map || !L || !live?.destination) return;
    state.current.layers.forEach((l) => l.remove());
    const layers: any[] = [];
    const pts: [number, number][] = [];
    const { origin, destination, driver } = live;
    const add = (p: { lat: number; lng: number; label?: string }, html: string, popup: string) => {
      const m = L.marker([p.lat, p.lng], { icon: L.divIcon({ html, className: "", iconSize: [0, 0] }) }).addTo(map).bindPopup(p.label || popup);
      layers.push(m); pts.push([p.lat, p.lng]);
    };
    if (origin?.lat != null) add(origin, pin("#64748b", "🏬"), "مستودع وصلة");
    add(destination, pin("#0b7a8c", "🏠"), "عنوان التوصيل");
    if (driver?.lat != null) {
      add(driver, `<div style="transform:translate(-50%,-50%);width:40px;height:40px;border-radius:50%;background:#fff;border:3px solid #c4681a;display:grid;place-items:center;font-size:20px;box-shadow:0 6px 16px rgba(0,0,0,.3)">🏍️</div>`, "المندوب");
      layers.push(L.polyline([[driver.lat, driver.lng], [destination.lat, destination.lng]], { color: "#0b7a8c", weight: 4, opacity: 0.85, dashArray: "8 6" }).addTo(map));
    } else if (origin?.lat != null) {
      layers.push(L.polyline([[origin.lat, origin.lng], [destination.lat, destination.lng]], { color: "#94a3b8", weight: 3, opacity: 0.6, dashArray: "4 8" }).addTo(map));
    }
    state.current.layers = layers;
    if (pts.length) map.fitBounds(L.latLngBounds(pts), { padding: [40, 40], maxZoom: 15 });
  }
  useEffect(render, [live]); // eslint-disable-line react-hooks/exhaustive-deps

  return <div ref={el} style={{ height }} className="w-full overflow-hidden rounded-2xl border border-line bg-brand-soft" aria-label="خريطة التتبع" />;
}
