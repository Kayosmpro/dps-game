import type { DialogAction, DialogState } from "../game/game";
import { Plate, rub } from "./Hud";

const button = "min-h-11 rounded-md px-2 text-base font-semibold uppercase leading-tight transition-colors short:min-h-9 short:text-xs";
const outline = `${button} border-2 border-sign text-sign hover:bg-sign/10`;

/** The roadside document check. Actions stay pinned; only the paperwork scrolls. */
export function Dialog({ d, answer }: { d: DialogState; answer: (a: DialogAction) => void }) {
  const rows: [string, string, boolean][] = [
    ["Водитель", d.driver, false],
    ["Автомобиль", d.car, false],
    ["Права", d.license, d.license !== "предъявлено"],
    ["ОСАГО", d.insurance, d.insurance !== "в порядке"],
    ["База ГИБДД", d.database, d.database !== "совпадений нет"],
    ["Причина остановки", d.reason, false],
  ];
  if (d.alcohol !== null) rows.push(["Алкотестер", `${d.alcohol.toFixed(2)} мг/л ${d.alcohol > 0.16 ? "— опьянение" : "— трезв"}`, d.alcohol > 0.16]);
  return (
    <div role="dialog" aria-label="Проверка документов" className="absolute inset-x-2 bottom-2 z-30 flex max-h-[70%] flex-col rounded-xl bg-white text-ink shadow-2xl sm:inset-x-auto sm:bottom-auto sm:right-4 sm:top-4 sm:max-h-[calc(100%-2rem)] sm:w-[25rem] short:bottom-auto short:left-auto short:right-2 short:top-2 short:max-h-[calc(100%-1rem)] short:w-[21rem]">
      <div className="mx-4 mt-3 flex items-center justify-between gap-2 border-b-4 border-sign pb-1.5 short:mx-3 short:mt-2 short:pb-1">
        <h2 className="text-xl font-bold uppercase short:text-base">Проверка документов</h2>
        <Plate text={d.plate === "отсутствует" ? "— — —" : d.plate} />
      </div>
      <div className="min-h-0 flex-1 touch-pan-y overflow-y-auto px-4 pt-2 short:px-3 short:pt-1">
        <p className="text-sm leading-snug text-ink/70 short:hidden">Вы: «{d.officer}»</p>
        <p className="mt-1 text-lg font-medium leading-snug short:mt-0 short:text-sm">Водитель: «{d.excuse}»</p>
        <dl className="mt-1.5 text-base short:mt-1 short:text-xs">
          {rows.map(([k, v, bad]) => (
            <div key={k} className="flex justify-between gap-3 border-b border-ink/10 py-0.5 short:py-0">
              <dt className="text-ink/60">{k}</dt>
              <dd className={`text-right font-semibold ${bad ? "text-[#c01818]" : ""}`}>{v}</dd>
            </div>
          ))}
        </dl>
      </div>
      <div className="p-3 short:p-2">
        {d.result ? (
          <div role="status">
            <p className={`text-xl font-bold leading-snug short:text-sm ${d.result.ok ? "text-[#13743a]" : "text-[#c01818]"}`}>{d.result.note}</p>
            <p className="text-base short:text-xs">
              Премия: {d.result.reward > 0 ? "+" : ""}
              {rub(d.result.reward)}
              {d.result.pursuit && " (с надбавкой за погоню)"}
            </p>
            <button type="button" autoFocus onClick={() => answer("close")} className={`${button} mt-2 w-full bg-sign text-white hover:bg-[#083d80]`}>
              Продолжить службу
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-1.5 short:grid-cols-3 short:gap-1">
            <button type="button" onClick={() => answer("alcotest")} className={outline}>
              Алкотестер
            </button>
            <button type="button" onClick={() => answer("exit")} className={outline}>
              Выйти из машины
            </button>
            <button type="button" onClick={() => answer("warn")} className={`${button} bg-ink/10 hover:bg-ink/20`}>
              Предупредить
            </button>
            <button type="button" onClick={() => answer("fine")} className={`${button} bg-amber hover:brightness-95`}>
              Штраф
            </button>
            <button type="button" onClick={() => answer("arrest")} className={`${button} bg-[#c01818] text-white hover:bg-[#9d1212]`}>
              Задержать
            </button>
            <button type="button" onClick={() => answer("release")} className={`${button} bg-[#13743a] text-white hover:bg-[#0f5d2e]`}>
              Отпустить
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
