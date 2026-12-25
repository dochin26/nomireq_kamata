import "leaflet/dist/leaflet.css";
import L from "leaflet";
import { useEffect, useRef } from "react";
import { hasValidPosition, KAMATA_CENTER, roundCoordinate } from "./location";

/**
 * 店舗の位置を確かめ・直す地図（Leaflet + OpenStreetMap）。地図をタップするか、ピンを動かすと onPick を呼ぶ。
 * 地図の画像は OpenStreetMap のタイル（CSP の img-src で管理用ホストにだけ許している）。
 */
export function LocationMap({
  latitude,
  longitude,
  onPick,
  disabled,
}: {
  latitude: number | null;
  longitude: number | null;
  onPick: (position: { latitude: number; longitude: number }) => void;
  disabled?: boolean;
}) {
  const container = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const marker = useRef<L.Marker | null>(null);
  // 地図のイベントからは最新の onPick・disabled を呼ぶ（地図は 1 回だけ作る）
  const latest = useRef({ onPick, disabled });
  latest.current = { onPick, disabled };

  useEffect(() => {
    if (!container.current) return;
    const m = L.map(container.current, { center: [KAMATA_CENTER.latitude, KAMATA_CENTER.longitude], zoom: 16 });
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
      // サイト全体は Referrer を送らない設定だが、OpenStreetMap の利用規約に合わせて地図の画像の取得ではオリジンを送る
      referrerPolicy: "strict-origin-when-cross-origin",
    }).addTo(m);
    const pick = (latlng: L.LatLng) => {
      if (latest.current.disabled) return;
      latest.current.onPick({ latitude: roundCoordinate(latlng.lat), longitude: roundCoordinate(latlng.lng) });
    };
    m.on("click", (e: L.LeafletMouseEvent) => pick(e.latlng));
    map.current = m;
    // 地図を作った後に枠の大きさが変わる（画面の読み込み・幅の変化）と、地図の中の位置がずれるので合わせ直す
    const resize = new ResizeObserver(() => m.invalidateSize());
    resize.observe(container.current);
    return () => {
      resize.disconnect();
      m.remove();
      map.current = null;
      marker.current = null;
    };
  }, []);

  // 入力欄の緯度経度が変わったら、ピンを動かして地図の中心に寄せる
  useEffect(() => {
    const m = map.current;
    if (!m) return;
    if (!hasValidPosition(latitude, longitude)) {
      marker.current?.remove();
      marker.current = null;
      return;
    }
    const position = L.latLng(latitude, longitude!);
    if (!marker.current) {
      // 画像を使わないピン（CSS で描く。CSP の都合で style 属性は使わない）
      const icon = L.divIcon({ className: "shop-pin", iconSize: [24, 24], iconAnchor: [12, 24] });
      marker.current = L.marker(position, { icon, draggable: true, keyboard: false }).addTo(m);
      marker.current.on("dragend", () => {
        const p = marker.current!.getLatLng();
        if (latest.current.disabled) return;
        latest.current.onPick({ latitude: roundCoordinate(p.lat), longitude: roundCoordinate(p.lng) });
      });
    } else {
      marker.current.setLatLng(position);
    }
    if (!m.getBounds().pad(-0.2).contains(position)) m.setView(position, Math.max(m.getZoom(), 16));
  }, [latitude, longitude]);

  return (
    <div
      ref={container}
      className="h-72 w-full overflow-hidden rounded-lg ring-1 ring-stone-300"
      role="application"
      aria-label="店舗の位置を選ぶ地図。地図をタップするか、ピンを動かすと緯度・経度が入ります"
    />
  );
}
