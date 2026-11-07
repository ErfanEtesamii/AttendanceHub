"use client";

import { useEffect, useRef } from "react";
import type * as Leaflet from "leaflet";
import "leaflet/dist/leaflet.css";

type Props = { latitude: number | null; longitude: number | null; radiusMeters: number; onPick: (latitude: number, longitude: number) => void; label: string };

export default function LocationPickerMap({ latitude, longitude, radiusMeters, onPick, label }: Props) {
  const container = useRef<HTMLDivElement>(null);
  const map = useRef<Leaflet.Map | null>(null);
  const circle = useRef<Leaflet.Circle | null>(null);
  const leaflet = useRef<typeof Leaflet | null>(null);
  const pick = useRef(onPick);
  const initial = useRef({ latitude, longitude, radiusMeters });
  useEffect(() => { pick.current = onPick; }, [onPick]);

  useEffect(() => {
    let disposed = false;
    import("leaflet").then((L) => {
      if (disposed || !container.current || map.current) return;
      leaflet.current = L;
      const first = initial.current;
      const center: [number, number] = first.latitude !== null && first.longitude !== null ? [first.latitude, first.longitude] : [35.6892, 51.389];
      const instance = L.map(container.current).setView(center, 12);
      map.current = instance;
      L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
        maxZoom: 19,
      }).addTo(instance);
      instance.on("click", (event: Leaflet.LeafletMouseEvent) => pick.current(Number(event.latlng.lat.toFixed(6)), Number(event.latlng.lng.toFixed(6))));
      if (first.latitude !== null && first.longitude !== null) circle.current = L.circle([first.latitude, first.longitude], { radius: first.radiusMeters, color: "#006b55", fillOpacity: 0.15 }).addTo(instance);
    });
    return () => { disposed = true; map.current?.remove(); map.current = null; circle.current = null; leaflet.current = null; };
  }, []);

  useEffect(() => {
    const L = leaflet.current;
    const instance = map.current;
    if (!L || !instance || latitude === null || longitude === null) return;
    const coordinates: [number, number] = [latitude, longitude];
    if (circle.current) circle.current.setLatLng(coordinates).setRadius(radiusMeters);
    else circle.current = L.circle(coordinates, { radius: radiusMeters, color: "#006b55", fillOpacity: 0.15 }).addTo(instance);
    instance.panTo(coordinates);
  }, [latitude, longitude, radiusMeters]);

  return <div ref={container} role="application" aria-label={label} className="z-0 h-80 w-full rounded border" />;
}
