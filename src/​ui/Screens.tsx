import { useState, type ReactNode } from "react";
import art from "../assets/art.jpg";
import type { Hud } from "../game/game";
import { PRESETS } from "../game/environment";
import { rub } from "./Hud";

const primary = "min-h-13 rounded-md bg-amber px-7 text-xl font-bold uppercase text-ink transition hover:brightness-110 disabled:opacity-60 short:min-h-11 short:text-lg";
const ghost = "min-h-11 rounded-md border-2 border-white/40 px-4 text-lg font-semibold uppercase text-white transition-colors hover:bg-white/10 short:min-h-9 short:text-base";

const CONTROLS: [string, string][] = [
  ["W A S D / стрелки", "Газ, тормоз и задний ход, руль"],
  ["Space", "Ручной тормоз (занос)"],
  ["F", "Выйти из машины / сесть"],
  ["Shift", "Бежать пешком"],
  ["E", "Пробить номер; у окна — документы; пешком — жезл"],
  ["V (держать)", "Тангента: говорить в громкоговоритель"],
  ["5 · 6 · 7", "Готовые фразы без микрофона"],
  ["Q · R", "Маячки · стиль моргания"],
  ["1 · 2 · 3 · 4 · G", "Вой, яп, фазер, двухтон · сирена вкл/выкл"],
  ["X · Z · B", "Кряк · горн · ручная сирена (держать)"],
  ["Мышь (зажать)", "Осмотреться"],
  ["C · M · N", "Камера · карта · погода и время"],
  ["Синий квадрат", "Пост ДПС: остановитесь у него, чтобы починить машину"],
  ["P / Esc", "Пауза"],
];

function Controls({ back }: { back: () => void }) {
  return (
    <div className="w-full max-w-lg">
      <h2 className="mb-2 text-3xl font-bold uppercase short:text-xl">Управление</h2>
      <dl className="max-h-[52dvh] touch-pan-y overflow-y-auto sm:max-h-[66dvh] rounded-lg bg-black/55 p-3 text-base short:text-sm">
        {CONTROLS.map(([k, v]) => (
          <div key={k} className="grid grid-cols-[9.5rem_1fr] gap-3 border-b border-white/10 py-1">
            <dt className="font-semibold text-amber">{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-2 max-w-md text-sm text-white/75">На телефоне всё то же самое делается кнопками на экране.</p>
      <button type="button" autoFocus onClick={back} className={`${ghost} mt-3`}>
        Назад
      </button>
    </div>
  );
}

export function Menu({ ready, best, onStart }: { ready: boolean; best: number; onStart: () => void }) {
  const [help, setHelp] = useState(false);
  return (
    <div className="absolute inset-0 z-40 overflow-hidden bg-ink">
      <img src={art} alt="Инспектор ДПС у патрульной машины на набережной Дона" className="absolute inset-0 h-full w-full object-cover object-[64%_top]" />
      <div className="absolute inset-0 bg-linear-to-t from-ink via-ink/55 to-transparent sm:bg-linear-to-r sm:from-ink/95 sm:via-ink/55 sm:to-transparent" />
      <div className="outline-text relative flex h-full flex-col justify-end overflow-y-auto p-5 sm:justify-center sm:p-12 short:justify-center short:p-4">
        {help ? (
          <Controls back={() => setHelp(false)} />
        ) : (
          <>
            <h1 className="font-bold uppercase leading-[0.92]">
              <span className="block text-8xl tracking-tight sm:text-[9.5rem] short:text-7xl">ДПС</span>
              <span className="block text-4xl sm:text-6xl short:text-3xl">Ростов-на-Дону</span>
            </h1>
            <p className="mt-3 max-w-md text-lg font-light leading-snug sm:text-xl short:mt-2 short:max-w-sm short:text-base">
              Открытый город, ваша патрульная машина и СГУ. Находите нарушителей, командуйте в микрофон «Прижмитесь к обочине» и проверяйте документы.
            </p>
            <div className="mt-5 flex flex-wrap items-center gap-3 short:mt-3">
              <button type="button" className={primary} disabled={!ready} onClick={onStart}>
                {ready ? "Заступить на смену" : "Строим город…"}
              </button>
              <button type="button" className={ghost} onClick={() => setHelp(true)}>
                Управление
              </button>
            </div>
            {best > 0 && <p className="mt-3 text-base short:mt-1 short:text-sm">Лучшая премия: {rub(best)}</p>}
          </>
        )}
      </div>
    </div>
  );
}

function Card({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="absolute inset-0 z-40 grid place-items-center overflow-y-auto bg-ink/70 p-4">
      <div role="dialog" aria-modal="true" aria-label={title} className="w-full max-w-md">
        <h2 className="mb-4 text-5xl font-bold uppercase leading-none short:mb-2 short:text-3xl">{title}</h2>
        {children}
      </div>
    </div>
  );
}

export function Pause({ time, muted, resume, mute, weather, quit }: { time: number; muted: boolean; resume: () => void; mute: () => void; weather: () => void; quit: () => void }) {
  const [help, setHelp] = useState(false);
  if (help)
    return (
      <div className="absolute inset-0 z-40 grid place-items-center overflow-y-auto bg-ink/85 p-4">
        <Controls back={() => setHelp(false)} />
      </div>
    );
  return (
    <Card title="Пауза">
      <div className="grid gap-2 short:grid-cols-2">
        <button type="button" autoFocus className={primary} onClick={resume}>Продолжить</button>
        <button type="button" className={ghost} onClick={weather}>Погода: {PRESETS[time].name}</button>
        <button type="button" className={ghost} onClick={mute}>Звук: {muted ? "выкл." : "вкл."}</button>
        <button type="button" className={ghost} onClick={() => setHelp(true)}>Управление</button>
        <button type="button" className={ghost} onClick={quit}>В главное меню</button>
      </div>
    </Card>
  );
}

function Rows({ rows }: { rows: [string, string][] }) {
  return (
    <dl className="mb-4 text-xl short:mb-2 short:text-base">
      {rows.map(([k, v]) => (
        <div key={k} className="flex justify-between gap-4 border-b border-white/15 py-1">
          <dt className="text-white/70">{k}</dt>
          <dd className="font-semibold">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

export function Summary({ hud, next, quit }: { hud: Hud; next: () => void; quit: () => void }) {
  return (
    <Card title="Смена сдана">
      <Rows rows={[["Задержано нарушителей", String(hud.done)], ["Верных решений", String(hud.correct)], ["Упущено", String(hud.escaped)], ["Премия за всё время", rub(hud.money)]]} />
      <p className="mb-3 text-base text-white/75 short:text-sm">В следующую смену нарушители быстрее, чаще убегают, и их больше.</p>
      <div className="flex flex-wrap gap-2">
        <button type="button" autoFocus className={primary} onClick={next}>Следующая смена</button>
        <button type="button" className={ghost} onClick={quit}>В меню</button>
      </div>
    </Card>
  );
}

export function Fail({ hud, again, quit }: { hud: Hud; again: () => void; quit: () => void }) {
  return (
    <Card title="Смена провалена">
      <p className="mb-3 text-xl text-[#ff8b80] short:text-base">{hud.failReason}</p>
      <Rows rows={[["Дослужились до смены", String(hud.shift)], ["Премия", rub(hud.money)], ["Лучшая премия", rub(hud.best)]]} />
      <div className="flex flex-wrap gap-2">
        <button type="button" autoFocus className={primary} onClick={again}>Начать заново</button>
        <button type="button" className={ghost} onClick={quit}>В меню</button>
      </div>
    </Card>
  );
}
