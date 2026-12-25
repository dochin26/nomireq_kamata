import { useEffect, useRef, useState } from "react";
import { loadGoogleMaps, MAPS_BROWSER_KEY, MAPS_MAP_ID } from "./google-maps";
import { hasValidPosition, KAMATA_CENTER, roundCoordinate } from "./location";

export type ReferencePosition = { latitude: number; longitude: number; label: string };

/**
 * 店舗の位置を確かめ・置く地図（Google の Maps JavaScript API）。
 * - 地図をタップするか、ピンを動かすと onPick を呼ぶ（店舗に保存するのはこの位置）
 * - reference は Google の情報（候補・住所から求めた位置）の参考の印。Google の利用規約により保存しないので、
 *   これを見ながら管理者がタップしてピンを置く
 */
export function GoogleLocationMap({
  latitude,
  longitude,
  reference,
  onPick,
  disabled,
}: {
  latitude: number | null;
  longitude: number | null;
  reference: ReferencePosition | null;
  onPick: (position: { latitude: number; longitude: number }) => void;
  disabled?: boolean;
}) {
  const container = useRef<HTMLDivElement>(null);
  const [map, setMap] = useState<google.maps.Map | null>(null);
  const [error, setError] = useState<string | null>(null);
  const pin = useRef<google.maps.marker.AdvancedMarkerElement | null>(null);
  const refMarker = useRef<google.maps.marker.AdvancedMarkerElement | null>(null);
  // 地図のイベントからは最新の onPick・disabled を呼ぶ（地図は 1 回だけ作る）
  const latest = useRef({ onPick, disabled });
  latest.current = { onPick, disabled };

  useEffect(() => {
    if (!MAPS_BROWSER_KEY || !container.current) return;
    let cancelled = false;
    (async () => {
      try {
        await loadGoogleMaps(MAPS_BROWSER_KEY);
        const [{ Map }] = await Promise.all([
          google.maps.importLibrary("maps") as Promise<google.maps.MapsLibrary>,
          google.maps.importLibrary("marker"),
        ]);
        if (cancelled || !container.current) return;
        const m = new Map(container.current, {
          center: { lat: KAMATA_CENTER.latitude, lng: KAMATA_CENTER.longitude },
          zoom: 17,
          mapId: MAPS_MAP_ID,
          clickableIcons: false, // お店の印を押しても、情報の吹き出しではなく位置の選択にする
          streetViewControl: false,
          mapTypeControl: false,
          gestureHandling: "cooperative",
        });
        m.addListener("click", (e: google.maps.MapMouseEvent) => {
          if (!e.latLng || latest.current.disabled) return;
          latest.current.onPick({ latitude: roundCoordinate(e.latLng.lat()), longitude: roundCoordinate(e.latLng.lng()) });
        });
        setMap(m);
      } catch (e) {
        if (!cancelled) setError((e as Error).message);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // 店舗の位置のピン（入力欄の緯度経度が変わったら動かす）
  useEffect(() => {
    if (!map) return;
    if (!hasValidPosition(latitude, longitude)) {
      if (pin.current) pin.current.map = null;
      pin.current = null;
      return;
    }
    const position = { lat: latitude, lng: longitude! };
    if (!pin.current) {
      pin.current = new google.maps.marker.AdvancedMarkerElement({ map, position, gmpDraggable: true, title: "店舗の位置" });
      pin.current.addListener("dragend", () => {
        const p = pin.current?.position;
        if (!p || latest.current.disabled) return;
        const lat = typeof p.lat === "function" ? p.lat() : p.lat;
        const lng = typeof p.lng === "function" ? p.lng() : p.lng;
        latest.current.onPick({ latitude: roundCoordinate(lat), longitude: roundCoordinate(lng) });
      });
    } else {
      pin.current.position = position;
    }
    if (!map.getBounds()?.contains(position)) map.panTo(position);
  }, [map, latitude, longitude]);

  // Google の情報の参考の印（灰色。保存しない）。出したら、その位置へ寄せる
  useEffect(() => {
    if (!map) return;
    if (refMarker.current) refMarker.current.map = null;
    refMarker.current = null;
    if (!reference) return;
    const glyph = new google.maps.marker.PinElement({ background: "#a8a29e", borderColor: "#78716c", glyphColor: "#fff" });
    refMarker.current = new google.maps.marker.AdvancedMarkerElement({
      map,
      position: { lat: reference.latitude, lng: reference.longitude },
      content: glyph.element,
      title: `参考: ${reference.label}`,
    });
    map.panTo({ lat: reference.latitude, lng: reference.longitude });
    map.setZoom(Math.max(map.getZoom() ?? 17, 18));
  }, [map, reference]);

  if (!MAPS_BROWSER_KEY) {
    return (
      <p className="rounded-lg bg-stone-100 px-3 py-2 text-xs text-stone-600">
        地図の API キー（VITE_GOOGLE_MAPS_BROWSER_KEY）が設定されていないため、地図は出せません。緯度・経度は「現在地を使う」か、数値で入力してください。
      </p>
    );
  }
  return (
    <div className="space-y-1">
      <div
        ref={container}
        className="h-72 w-full overflow-hidden rounded-lg bg-stone-100 ring-1 ring-stone-300"
        role="application"
        aria-label="店舗の位置を選ぶ地図。地図をタップするか、ピンを動かすと緯度・経度が入ります"
      />
      {error && <p className="text-xs text-amber-700">{error}</p>}
    </div>
  );
}
