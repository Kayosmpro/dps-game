import { useCallback } from "react";
import type { Action, Hud as HudData } from "../game/game";

export const rub = (n: number) => `${n.toLocaleString("ru-RU")} ₽`;

/** *word* → highlighted, like mission text in an open-world game. */
function Mission({ text }: { text: string }) {
  return (
    <>
      {text.split("*").map((part, i) => (i % 2 ? <b key={i} className="font-semibold text-amber">{part}</b> : part))}
    </>
  );
}

function Stars({ n }: { n: number }) {
  return (
    <div className="flex justify-end gap-0.5" role="img" aria-label={`Опасность нарушителя: ${n} из 5`}>
      {[5, 4, 3, 2, 1].map((k) => (
        <svg key={k} viewBox="0 0 24 24" className={`h-5 w-5 drop-shadow-[0_1px_2px_#000] short:h-4 short:w-4 ${k <= n ? "fill-white" : "fill-white/20"}`}>
          <path d="M12 2l3 6.6 7 .8-5.2 4.8 1.4 7L12 17.6 5.8 21.2l1.4-7L2 9.4l7-.8z" />
        </svg>
      ))}
    </div>
  );
}

export function Plate({ text }: { text: string }) {
  return (
    <span className="inline-flex shrink-0 items-stretch overflow-hidden rounded border-2 border-ink bg-white align-middle font-semibold leading-none text-ink [text-shadow:none]">
      <span className="px-1.5 py-0.5 text-lg">{text}</span>
      <span className="border-l-2 border-ink px-1 py-0.5 text-center text-xs leading-none">
        161<span className="block text-[0.55rem]">RUS</span>
      </span>
    </span>
  );
}

function Readout({ r, compact }: { r: NonNullable<HudData["radar"]>; compact: boolean }) {
  if (compact)
    return (
      <div className="max-w-full rounded-lg bg-black/60 px-3 py-0.5">
        <p className="text-lg font-bold leading-tight">
          <span className="mr-2 text-xs font-medium uppercase text-white/70">{r.target ? "Цель" : "Радар"}</span>
          <span className={r.over ? "text-flash-red" : ""}>{r.speed} км/ч</span>
          <span className="ml-2 text-sm font-medium">{r.distance} м</span>
        </p>
        <p className="truncate text-xs font-medium">
          {r.title} · {r.plate}
        </p>
      </div>
    );
  return (
    <div className="w-full rounded-lg bg-black/60 px-3 py-1.5">
      <p className="flex items-baseline justify-between text-sm font-medium uppercase text-white/70">
        <span>{r.target ? "Цель" : "Радар"}</span>
        <span>{r.distance} м</span>
      </p>
      <p className={`text-3xl font-bold leading-none ${r.over ? "text-flash-red" : ""}`}>
        {r.speed} <span className="text-base font-medium">км/ч</span>
      </p>
      <p className="mt-0.5 truncate text-sm font-medium">
        {r.title} · {r.plate}
      </p>
    </div>
  );
}

function PlateCard({ card }: { card: NonNullable<HudData["card"]> }) {
  return (
    <div role="status" className="w-full max-w-xs rounded-lg bg-white px-3 py-2 text-left text-ink [text-shadow:none] short:py-1">
      <p className="text-xs font-semibold uppercase text-ink/60">Проверка по базе ГИБДД</p>
      <p className="mt-1 flex items-center justify-between gap-2">
        <Plate text={card.plate} />
        <span className="truncate text-sm font-medium">{card.car}</span>
      </p>
      <p className="text-sm short:text-xs">Владелец: {card.owner}</p>
      <p className={`text-base font-bold short:text-sm ${card.flag ? "text-[#c01818]" : "text-[#13743a]"}`}>{card.flag || "Нарушений по базе нет"}</p>
    </div>
  );
}

function Toasts({ list }: { list: HudData["toasts"] }) {
  return (
    <>
      {list.map((t) => (
        <p key={t.id} role="status" className={`toast rounded-md bg-black/65 px-3 py-1 text-base font-medium leading-snug short:text-sm ${t.kind === "good" ? "text-cash" : t.kind === "bad" ? "text-[#ff8b80]" : ""}`}>
          {t.text}
        </p>
      ))}
    </>
  );
}

interface Props {
  hud: HudData;
  touch: boolean;
  radar: (el: HTMLCanvasElement | null) => void;
  act: (a: Action) => void;
}

export function Hud({ hud, touch, radar, act }: Props) {
  const canvas = useCallback((el: HTMLCanvasElement | null) => radar(el), [radar]);
  const r = hud.radar;
  const free = !hud.dialog;
  return (
    <div className="outline-text pointer-events-none absolute inset-0 z-20 overflow-hidden">
      {/* Radar with condition bar; dispatcher messages stack above it on desktop */}
      <div className={hud.bigMap ? "absolute inset-x-[8%] inset-y-[10%] z-30 flex flex-col" : touch ? "absolute left-3 top-3 w-36 short:w-32" : "absolute bottom-4 left-4 w-56"}>
        {!touch && !hud.bigMap && hud.radio && free && (
          <p key={hud.radio.id} className="toast mb-2 rounded-md bg-black/65 px-3 py-1.5 text-sm font-medium leading-snug text-[#dbe8ff]">
            <span className="block text-xs font-semibold uppercase text-flash-blue">Дежурный</span>
            {hud.radio.text}
          </p>
        )}
        <div className={`relative ${hud.bigMap ? "min-h-0 flex-1" : ""}`}>
          <canvas ref={canvas} aria-label="Радар" className={`block w-full rounded-lg border-2 border-black/70 ${hud.bigMap ? "h-full" : touch ? "h-24 short:h-20" : "h-36"}`} />
          {!hud.onFoot && free && !hud.bigMap && (
            <p className={`absolute bottom-1 right-2 text-2xl font-bold leading-none ${touch ? "" : "lg:hidden"}`}>
              {hud.speed}
              <span className="ml-0.5 text-[0.65rem] font-medium">км/ч</span>
            </p>
          )}
        </div>
        <div className="mt-1 flex gap-1">
          <div className="h-2 flex-1 overflow-hidden rounded-sm bg-black/60" role="meter" aria-label="Состояние машины" aria-valuenow={Math.round(hud.health)}>
            <div className={`h-full origin-left ${hud.health < 35 ? "bg-flash-red" : "bg-cash"}`} style={{ transform: `scaleX(${hud.health / 100})` }} />
          </div>
          {r?.nerve != null && (
            <div className="h-2 flex-1 overflow-hidden rounded-sm bg-black/60" role="meter" aria-label="Решимость беглеца" aria-valuenow={Math.round(r.nerve * 100)}>
              <div className="h-full origin-left bg-amber" style={{ transform: `scaleX(${r.nerve})` }} />
            </div>
          )}
        </div>
        {!touch && <p className="mt-0.5 text-sm font-medium">{hud.street}</p>}
        {hud.bigMap && (
          <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => act("map")} className="pointer-events-auto mx-auto mt-2 min-h-11 rounded-md bg-amber px-5 text-base font-bold uppercase text-ink [text-shadow:none]">
            Закрыть карту
          </button>
        )}
      </div>

      {/* Shift and key prompts */}
      <div className={`absolute ${touch ? "left-3 top-32 short:top-28" : "left-4 top-4"}`}>
        <p className="text-lg font-semibold uppercase leading-tight short:text-sm">
          Смена {hud.shift} · {hud.rank}
        </p>
        <p className="text-base leading-tight short:text-xs">
          Задержано {hud.done}/{hud.quota}
          {hud.escaped > 0 && <span className="ml-2 text-flash-red">упущено {hud.escaped}/3</span>}
        </p>
        {!touch && free && (
          <ul className="mt-2 grid w-fit gap-1 text-sm font-medium">
            {[["E", hud.context], ["F", hud.door], ["C", "Камера"], ["M", "Карта"]].map(
              ([k, label]) =>
                label && (
                  <li key={k} className={`rounded bg-black/55 px-2 py-0.5 ${k === "C" || k === "M" ? "short:hidden" : ""}`}>
                    <kbd className="mr-2 inline-block w-5 rounded-sm bg-white text-center font-sans font-bold text-ink [text-shadow:none]">{k}</kbd>
                    {label}
                  </li>
                ),
            )}
          </ul>
        )}
      </div>

      {/* Money, stars, pause */}
      <div className="absolute right-3 top-3 flex items-start justify-end gap-3 text-right">
        {!(touch && hud.dialog) && (
          <div>
            <p className="text-3xl font-bold leading-none text-cash short:text-2xl">{rub(hud.money)}</p>
            <div className="mt-1">
              <Stars n={hud.stars} />
            </div>
          </div>
        )}
        {!hud.dialog && (
          <button type="button" aria-label="Пауза" onMouseDown={(e) => e.preventDefault()} onClick={() => act("pause")} className="pointer-events-auto grid h-11 w-11 place-items-center rounded-md bg-black/55 hover:bg-black/80">
            <svg viewBox="0 0 24 24" className="h-5 w-5 fill-white">
              <path d="M6 4h4v16H6zM14 4h4v16h-4z" />
            </svg>
          </button>
        )}
      </div>

      {touch ? (
        /* Phones: one tidy column — readout, then one message at a time */
        free && (
          <div className="absolute inset-x-3 top-44 flex flex-col items-center gap-1 text-center short:inset-x-44 short:top-2">
            {r && <Readout r={r} compact />}
            {hud.card && <PlateCard card={hud.card} />}
            <Toasts list={hud.toasts.slice(-1)} />
            {hud.transcript ? (
              <p className="text-base font-semibold short:text-sm">— {hud.transcript}</p>
            ) : hud.radio ? (
              <p key={hud.radio.id} className="max-w-md rounded bg-black/50 px-2 py-1 text-sm font-medium leading-snug text-[#cfe2ff] short:text-xs">
                <span className="text-flash-blue">Дежурный: </span>
                {hud.radio.text}
              </p>
            ) : (
              !hud.card && (
                <p className="max-w-md text-base font-medium leading-snug short:text-sm">
                  <Mission text={hud.objective} />
                </p>
              )
            )}
          </div>
        )
      ) : (
        <>
          <div className="absolute inset-x-0 top-3 mx-auto flex w-80 max-w-[40vw] flex-col items-center gap-2 text-center">
            {r && free && <Readout r={r} compact={false} />}
            {hud.card && free && <PlateCard card={hud.card} />}
            {free && <Toasts list={hud.toasts} />}
          </div>
          {!hud.onFoot && free && (
            <p className="absolute bottom-10 left-64 hidden text-5xl font-bold leading-none lg:block">
              {hud.speed} <span className="text-lg font-medium">км/ч</span>
            </p>
          )}
          <div className="absolute inset-x-4 bottom-[17rem] flex flex-col items-center text-center md:bottom-3 md:left-60 md:right-80 lg:left-[26rem]">
            {hud.transcript && <p className="mb-1 text-lg font-semibold">— {hud.transcript}</p>}
            {free && (
              <p className="max-w-xl text-base font-medium leading-snug lg:text-lg">
                <Mission text={hud.objective} />
              </p>
            )}
          </div>
        </>
      )}
    </div>
  );
}
