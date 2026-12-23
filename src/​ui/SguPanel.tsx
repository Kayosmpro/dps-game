import { useState, type ReactNode, type PointerEvent } from "react";
import type { Action, Hud } from "../game/game";
import { SIRENS } from "../game/sgu";
import { FLASH_STYLES } from "../game/vehicle";

export interface SguProps {
  hud: Hud;
  leds: (i: number, el: HTMLElement | null) => void;
  act: (a: Action) => void;
  horn: (on: boolean) => void;
  manual: (on: boolean) => void;
  talk: (on: boolean) => void;
}

/** Press-and-hold button that survives the finger sliding off it. */
export function Hold({ onHold, className, label, children }: { onHold: (on: boolean) => void; className: string; label: string; children: ReactNode }) {
  const [down, setDown] = useState(false);
  const set = (on: boolean) => {
    setDown(on);
    onHold(on);
  };
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={down}
      className={`pointer-events-auto touch-none select-none ${className} ${down ? "brightness-150" : ""}`}
      onPointerDown={(e: PointerEvent<HTMLButtonElement>) => {
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        set(true);
      }}
      onPointerUp={() => set(false)}
      onPointerCancel={() => set(false)}
      onContextMenu={(e) => e.preventDefault()}
    >
      {children}
    </button>
  );
}

const lit = "border-amber bg-amber text-ink";
const idle = "border-white/15 bg-white/8 text-white hover:bg-white/15";

function Key({ label, hint, active, onClick, className = "" }: { label: string; hint?: string; active?: boolean; onClick: () => void; className?: string }) {
  return (
    <button
      type="button"
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
      aria-pressed={active}
      className={`pointer-events-auto relative min-h-9 rounded-md border px-2 text-sm font-semibold uppercase leading-tight ${active ? lit : idle} ${className}`}
    >
      {label}
      {hint && <span className="absolute right-1 top-0 text-[0.6rem] font-medium opacity-60">{hint}</span>}
    </button>
  );
}

export function LightBar({ leds }: { leds: SguProps["leds"] }) {
  return (
    <div className="flex flex-1 gap-0.5" aria-hidden="true">
      {Array.from({ length: 8 }, (_, i) => (
        <span
          key={i}
          ref={(el) => leds(i, el)}
          className={`h-3 flex-1 rounded-sm opacity-20 ${i < 4 ? "bg-flash-red shadow-[0_0_8px_#ff3b2f]" : "bg-flash-blue shadow-[0_0_8px_#2f7bff]"}`}
        />
      ))}
    </div>
  );
}

export function micLabel(hud: Hud, keys: boolean) {
  if (hud.talking) return "Говорите…";
  if (hud.mic === "denied") return "Нет доступа к микрофону";
  if (hud.mic === "missing") return "Микрофон не найден";
  return keys ? "Тангента: держите V" : "Тангента";
}

/** Control head of the siren and flashers, the way it sits under the dashboard. */
export function SguPanel({ hud, leds, act, horn, manual, talk }: SguProps) {
  const [phrases, setPhrases] = useState(false);
  const noMic = hud.mic === "denied" || hud.mic === "missing";
  return (
    <section aria-label="Пульт СГУ" className="pointer-events-auto w-72 rounded-xl border border-white/15 bg-panel/90 p-2.5 shadow-2xl short:w-64 short:p-2">
      <div className="mb-2 flex items-center gap-2">
        <span className="text-xs font-bold uppercase text-white/60">СГУ «Дон-200»</span>
        <LightBar leds={leds} />
      </div>
      <div className="grid grid-cols-4 gap-1.5">
        <Key className="col-span-2" label="Маячки" hint="Q" active={hud.lights} onClick={() => act("lights")} />
        <Key className="col-span-2" label={FLASH_STYLES[hud.style]} hint="R" onClick={() => act("style")} />
        {SIRENS.slice(1).map((name, i) => (
          <Key key={name} label={name} hint={String(i + 1)} active={hud.siren === i + 1} onClick={() => act(`siren${i + 1}` as Action)} />
        ))}
      </div>
      <div className="mt-1.5 grid grid-cols-3 gap-1.5">
        <Key label="Кряк" hint="X" onClick={() => act("quack")} />
        <Hold label="Горн" onHold={horn} className={`relative min-h-9 rounded-md border text-sm font-semibold uppercase ${idle}`}>
          Горн<span className="absolute right-1 top-0 text-[0.6rem] font-medium opacity-60">Z</span>
        </Hold>
        <Hold label="Ручная сирена" onHold={manual} className={`relative min-h-9 rounded-md border text-sm font-semibold uppercase ${idle}`}>
          Ручная<span className="absolute right-1 top-0 text-[0.6rem] font-medium opacity-60">B</span>
        </Hold>
      </div>
      <Hold
        label="Тангента: говорить в громкоговоритель"
        onHold={talk}
        className={`mt-1.5 block min-h-11 w-full overflow-hidden rounded-md border text-base font-bold uppercase text-white ${hud.talking ? "border-flash-red bg-flash-red/80" : "border-white/25 bg-sign"}`}
      >
        {micLabel(hud, true)}
        <span className="block h-1 origin-left bg-white" style={{ transform: `scaleX(${hud.talking ? Math.min(1, hud.level * 8) : 0})` }} />
      </Hold>
      <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => setPhrases(!phrases)} aria-expanded={phrases || noMic} className="mt-1 w-full py-0.5 text-xs font-medium uppercase text-white/65 hover:text-white">
        Готовые фразы без микрофона
      </button>
      {(phrases || noMic) && (
        <div className="grid gap-1">
          <Key label="«Прижмитесь к обочине»" hint="5" onClick={() => act("say1")} />
          <Key label="«Уступите дорогу»" hint="6" onClick={() => act("say2")} />
          <Key label="«Проезжайте»" hint="7" onClick={() => act("say3")} />
        </div>
      )}
    </section>
  );
}
