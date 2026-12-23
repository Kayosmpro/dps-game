import { useCallback, useEffect, useRef, useState } from "react";
import { Game, type Action, type Hud as HudData } from "./game/game";
import { Dialog } from "./ui/Dialog";
import { Hud } from "./ui/Hud";
import { Fail, Menu, Pause, Summary } from "./ui/Screens";
import { SguPanel } from "./ui/SguPanel";
import { TouchControls, type Pad } from "./ui/Touch";

export default function App() {
  const host = useRef<HTMLDivElement>(null);
  const game = useRef<Game | null>(null);
  const [hud, setHud] = useState<HudData | null>(null);
  const [failed, setFailed] = useState(false);
  const [muted, setMuted] = useState(false);
  const [touch, setTouch] = useState(() => window.matchMedia("(pointer: coarse)").matches);

  useEffect(() => {
    let g: Game;
    try {
      g = new Game(host.current!, setHud);
    } catch (error) {
      console.error(error);
      setFailed(true);
      return;
    }
    game.current = g;
    if (import.meta.env.DEV) (window as unknown as { game: Game }).game = g;
    g.init().catch((error) => {
      console.error(error);
      setFailed(true);
    });
    const away = () => g.away();
    const hidden = () => document.hidden && g.pause();
    const pointer = (e: PointerEvent) => e.pointerType === "touch" && setTouch(true);
    window.addEventListener("blur", away);
    document.addEventListener("visibilitychange", hidden);
    window.addEventListener("pointerdown", pointer);
    return () => {
      window.removeEventListener("blur", away);
      document.removeEventListener("visibilitychange", hidden);
      window.removeEventListener("pointerdown", pointer);
      g.dispose();
      game.current = null;
    };
  }, []);

  useEffect(() => game.current?.sound.setMuted(muted), [muted]);

  // Buttons drop focus so that Space stays the handbrake
  const run = useCallback((f: (g: Game) => void) => {
    const g = game.current;
    if (!g) return;
    (document.activeElement as HTMLElement | null)?.blur();
    g.sound.unlock();
    f(g);
  }, []);
  const act = useCallback((a: Action) => run((g) => g.action(a)), [run]);
  const radar = useCallback((el: HTMLCanvasElement | null) => {
    if (game.current) game.current.radar = el;
  }, []);
  const leds = useCallback((i: number, el: HTMLElement | null) => {
    if (game.current) game.current.leds[i] = el;
  }, []);
  const horn = useCallback((on: boolean) => game.current?.horn(on), []);
  const manual = useCallback((on: boolean) => game.current?.manual(on), []);
  const talk = useCallback((on: boolean) => game.current?.talk(on), []);
  const pad = useCallback((p: Partial<Pad>) => {
    if (game.current) Object.assign(game.current.input.touch, p);
  }, []);

  const screen = hud?.screen ?? "loading";
  const driving = screen === "play" || screen === "pause";

  return (
    <main className="game relative w-full overflow-hidden bg-ink text-white">
      <div ref={host} className="scene absolute inset-0" />

      {failed && (
        <p role="alert" className="absolute inset-0 z-50 grid place-items-center bg-ink p-8 text-center text-xl">
          Не удалось запустить 3D-графику. Включите аппаратное ускорение в браузере или откройте игру на другом устройстве.
        </p>
      )}

      {(screen === "loading" || screen === "menu") && <Menu ready={screen === "menu"} best={hud?.best ?? 0} onStart={() => run((g) => g.start())} />}

      {driving && hud && (
        <>
          <Hud hud={hud} touch={touch} radar={radar} act={act} />
          {!hud.dialog && !hud.bigMap &&
            (touch ? (
              <TouchControls hud={hud} leds={leds} act={act} horn={horn} manual={manual} talk={talk} pad={pad} />
            ) : (
              <div className="absolute bottom-4 right-4 z-20">
                <SguPanel hud={hud} leds={leds} act={act} horn={horn} manual={manual} talk={talk} />
              </div>
            ))}
          {hud.dialog && <Dialog d={hud.dialog} answer={(a) => run((g) => g.answer(a))} />}
        </>
      )}

      {screen === "pause" && hud && (
        <Pause
          time={hud.time}
          muted={muted}
          resume={() => run((g) => g.resume())}
          mute={() => setMuted(!muted)}
          weather={() => run((g) => {
            g.resume();
            g.action("time");
            g.pause();
          })}
          quit={() => run((g) => g.toMenu())}
        />
      )}
      {screen === "summary" && hud && <Summary hud={hud} next={() => run((g) => g.nextShift())} quit={() => run((g) => g.toMenu())} />}
      {screen === "fail" && hud && <Fail hud={hud} again={() => run((g) => g.start())} quit={() => run((g) => g.toMenu())} />}
    </main>
  );
}
