export interface StreetMap { canvas: HTMLCanvasElement; scale: number; ox: number; oz: number }
export interface Blip { x: number; z: number; color: string; square?: boolean; area?: number }

/** GTA-style radar: the map turns with the camera, far blips stick to the edge. */
export function drawRadar(cv: HTMLCanvasElement, map: StreetMap, me: { x: number; z: number; heading: number }, yaw: number, blips: Blip[], zoom: number, big = false) {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = cv.clientWidth, h = cv.clientHeight;
  if (!w || !h) return;
  if (cv.width !== Math.round(w * dpr)) cv.width = Math.round(w * dpr);
  if (cv.height !== Math.round(h * dpr)) cv.height = Math.round(h * dpr);
  const c = cv.getContext("2d")!;
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  c.fillStyle = "#2b333a";
  c.fillRect(0, 0, w, h);
  // The full map is north-up and centred on the city
  const cx = w / 2, cy = big ? h / 2 : h * 0.64;
  const turn = big ? 0 : yaw + Math.PI;
  const fx = big ? 0 : me.x, fz = big ? 40 : me.z;
  c.save();
  c.translate(cx, cy);
  c.rotate(turn);
  c.scale(zoom / map.scale, zoom / map.scale);
  c.translate(-(fx - map.ox) * map.scale, -(fz - map.oz) * map.scale);
  c.drawImage(map.canvas, 0, 0);
  c.restore();

  const place = (x: number, z: number): [number, number] => {
    const dx = (x - fx) * zoom, dz = (z - fz) * zoom;
    return [cx + dx * Math.cos(turn) - dz * Math.sin(turn), cy + dx * Math.sin(turn) + dz * Math.cos(turn)];
  };
  for (const b of blips) {
    let [x, y] = place(b.x, b.z);
    if (b.area) {
      c.fillStyle = "rgba(255,70,55,.22)";
      c.beginPath();
      c.arc(x, y, b.area * zoom, 0, Math.PI * 2);
      c.fill();
    }
    x = Math.min(w - 7, Math.max(7, x));
    y = Math.min(h - 7, Math.max(7, y));
    c.fillStyle = b.color;
    c.strokeStyle = "#0b0d0f";
    c.lineWidth = 1.5;
    c.beginPath();
    if (b.square) c.rect(x - 4.5, y - 4.5, 9, 9);
    else c.arc(x, y, 5.5, 0, Math.PI * 2);
    c.fill();
    c.stroke();
  }

  const [px, py] = place(me.x, me.z);
  c.save();
  c.translate(px, py);
  c.rotate((big ? Math.PI : yaw) - me.heading);
  c.fillStyle = "#fff";
  c.strokeStyle = "#0b0d0f";
  c.lineWidth = 1.5;
  c.beginPath();
  c.moveTo(0, -9);
  c.lineTo(6.5, 7);
  c.lineTo(0, 3.5);
  c.lineTo(-6.5, 7);
  c.closePath();
  c.fill();
  c.stroke();
  c.restore();
}
