import { useRef, useState, type PointerEvent } from "react";
import type { Action, Hud } from "../game/game";
import { SIRENS } from "../game/sgu";
import { Hold, LightBar, micLabel, type SguProps } from "./SguPanel";

export interface Pad { x: number; y: number; gas: number; brake: number; hand: boolean; run: boolean }

function Stick({ onMove }: { onMove: (x: number, y: number) => void }) {
  const [knob, setKnob] = useState({ x: 0, y: 0 });
  const finger = useRef<number | null>(null);
  const move = (e: PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    let x = (e.clientX - r.left - r.width / 2) / (r.width * 0.34), y = (e.clientY - r.top - r.height / 2) / (r.height * 0.34);
    const len = Math.hypot(x, y);
    if (len > 1) {
      x /= len;
      y /= len;
    }
    setKnob({ x, y });
    onMove(x, -y);
  };
  const end = () => {
    finger.current = null;
    setKnob({ x: 0, y: 0 });
    onMove(0, 0);
  };
  return (
    <div
      role="application"
      aria-label="Джойстик: руль и движение"
      className="pointer-events-auto relative h-32 w-32 touch-none rounded-full border-2 border-white/50 bg-black/35 short:h-28 short:w-28"
      onPointerDown={(e) => {
        finger.current = e.pointerId;
        e.currentTarget.setPointerCapture(e.pointerId);
        move(e);
      }}
      onPointerMove={(e) => finger.current === e.pointerId && move(e)}
      onPointerUp={end}
      onPointerCancel={end}
    >
      <span className="absolute left-1/2 top-1/2 h-14 w-14 rounded-full bg-white/80" style={{ transform: `translate(calc(-50% + ${knob.x * 40}px), calc(-50% + ${knob.y * 40}px))` }} />
    </div>
  );
}

const pedal = "grid place-items-center rounded-xl border-2 border-white/55 text-sm font-bold uppercase text-white";

function Tap({ label, active, onClick, className = "" }: { label: string; active?: boolean; onClick: () => void; className?: string }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={active} className={`pointer-events-auto min-h-10 rounded-lg border px-1 text-xs font-bold uppercase leading-tight ${active ? "border-amber bg-amber text-ink" : "border-white/30 bg-panel/85 text-white"} ${className}`}>
      {label}
    </button>
  );
}

interface Props extends SguProps {
  pad: (p: Partial<Pad>) => void;
  act: (a: Action) => void;
  hud: Hud;
}

export function TouchControls({ hud, leds, act, horn, manual, talk, pad }: Props) {
  const [phrases, setPhrases] = useState(false);
  return (
    <div className="pointer-events-none absolute inset-0 z-20">
      {/* Siren buttons: a narrow block above the stick, a strip along the bottom in landscape */}
      <div className="absolute bottom-[10rem] left-3 w-32 short:inset-x-40 short:bottom-2 short:w-auto">
        {phrases && (
          <div className="mb-1.5 grid w-56 gap-1">
            {(["Прижмитесь к обочине", "Уступите дорогу", "Проезжайте"] as const).map((text, i) => (
              <Tap key={text} label={`«${text}»`} onClick={() => { act(`say${i + 1}` as Action); setPhrases(false); }} />
            ))}
          </div>
        )}
        <div className="mb-1 flex">
          <LightBar leds={leds} />
        </div>
        <div className="grid grid-cols-2 gap-1 short:grid-cols-7">
          <Tap label="Маяки" active={hud.lights} onClick={() => act("lights")} />
          <Tap label="Стиль" onClick={() => act("style")} />
          <Tap label={hud.siren ? SIRENS[hud.siren] : "Сирена"} active={!!hud.siren} onClick={() => act(`siren${(hud.siren + 1) % SIRENS.length || hud.siren}` as Action)} />
          <Tap label="Кряк" onClick={() => act("quack")} />
          <Hold label="Горн" onHold={horn} className="min-h-10 rounded-lg border border-white/30 bg-panel/85 text-xs font-bold uppercase text-white">
            Горн
          </Hold>
          <Hold label="Ручная сирена" onHold={manual} className="min-h-10 rounded-lg border border-white/30 bg-panel/85 text-xs font-bold uppercase text-white">
            Ручная
          </Hold>
          <Tap label="Фразы" active={phrases} onClick={() => setPhrases(!phrases)} className="col-span-2 short:col-span-1" />
        </div>
      </div>

      <div className="absolute bottom-[max(0.75rem,env(safe-area-inset-bottom))] left-3">
        <Stick onMove={(x, y) => pad(hud.onFoot ? { x, y, run: Math.hypot(x, y) > 0.92 } : { x, y: 0 })} />
      </div>

      <div className="absolute bottom-[max(0.75rem,env(safe-area-inset-bottom))] right-3 grid w-40 grid-cols-2 gap-1.5 short:w-36">
        <Hold label="Тангента: говорить" onHold={talk} className={`${pedal} col-span-2 min-h-11 ${hud.talking ? "bg-flash-red" : "bg-sign"}`}>
          🎙 {micLabel(hud, false)}
        </Hold>
        <Tap label={hud.context} className="min-h-11" onClick={() => act("context")} />
        <Tap label={hud.door ?? "Дверь"} className={`min-h-11 ${hud.door ? "" : "opacity-40"}`} onClick={() => act("door")} />
        {!hud.onFoot && (
          <>
            <Hold label="Тормоз и задний ход" onHold={(on) => pad({ brake: on ? 1 : 0 })} className={`${pedal} h-16 bg-black/45 short:h-14`}>
              Тормоз
            </Hold>
            <Hold label="Газ" onHold={(on) => pad({ gas: on ? 1 : 0 })} className={`${pedal} h-16 bg-black/45 short:h-14`}>
              Газ
            </Hold>
            <Hold label="Ручной тормоз" onHold={(on) => pad({ hand: on })} className={`${pedal} col-span-2 h-9 bg-black/45 short:hidden`}>
              Ручник
            </Hold>
          </>
        )}
      </div>

      <div className="absolute right-3 top-20 flex flex-col gap-1.5 short:top-16">
        <Tap label="Камера" className="w-16" onClick={() => act("camera")} />
        <Tap label="Карта" className="w-16" onClick={() => act("map")} />
      </div>
    </div>
  );
}
