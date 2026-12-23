import { clamp } from "./util";

/** Keyboard, mouse-look and on-screen controls folded into two axes. */
export class Input {
  private keys = new Set<string>();
  touch = { x: 0, y: 0, gas: 0, brake: 0, hand: false, run: false };
  lookX = 0;
  lookY = 0;
  private drag: { id: number; x: number; y: number } | null = null;
  private off: (() => void)[] = [];

  constructor(surface: HTMLElement, press: (code: string) => boolean, release: (code: string) => void) {
    const listen = <K extends keyof WindowEventMap>(target: Window | HTMLElement, type: K, fn: (e: WindowEventMap[K]) => void, options?: AddEventListenerOptions) => {
      target.addEventListener(type, fn as EventListener, options);
      this.off.push(() => target.removeEventListener(type, fn as EventListener));
    };
    listen(window, "keydown", (e) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      this.keys.add(e.code);
      if (!e.repeat && press(e.code)) e.preventDefault();
      else if (e.code.startsWith("Arrow") || e.code === "Space") {
        if (!(e.target instanceof HTMLButtonElement)) e.preventDefault();
      }
    });
    listen(window, "keyup", (e) => {
      this.keys.delete(e.code);
      release(e.code);
    });
    listen(surface, "pointerdown", (e) => {
      if (this.drag) return;
      this.drag = { id: e.pointerId, x: e.clientX, y: e.clientY };
      surface.setPointerCapture(e.pointerId);
    });
    listen(surface, "pointermove", (e) => {
      if (this.drag?.id !== e.pointerId) return;
      this.lookX += e.clientX - this.drag.x;
      this.lookY += e.clientY - this.drag.y;
      this.drag.x = e.clientX;
      this.drag.y = e.clientY;
    });
    const end = (e: PointerEvent) => {
      if (this.drag?.id === e.pointerId) this.drag = null;
    };
    listen(surface, "pointerup", end);
    listen(surface, "pointercancel", end);
  }

  private held(...codes: string[]) {
    return codes.some((c) => this.keys.has(c)) ? 1 : 0;
  }

  /** +1 steers or steps to the right. */
  get x() {
    return clamp(this.held("KeyD", "ArrowRight") - this.held("KeyA", "ArrowLeft") + this.touch.x, -1, 1);
  }
  get forward() {
    return clamp(this.held("KeyW", "ArrowUp") + this.touch.gas + Math.max(0, this.touch.y), 0, 1);
  }
  get back() {
    return clamp(this.held("KeyS", "ArrowDown") + this.touch.brake + Math.max(0, -this.touch.y), 0, 1);
  }
  get handbrake() {
    return this.held("Space") === 1 || this.touch.hand;
  }
  get run() {
    return this.held("ShiftLeft", "ShiftRight") === 1 || this.touch.run;
  }

  look() {
    const out = { x: this.lookX, y: this.lookY };
    this.lookX = this.lookY = 0;
    return out;
  }

  clear() {
    this.keys.clear();
    this.drag = null;
    this.lookX = this.lookY = 0;
    Object.assign(this.touch, { x: 0, y: 0, gas: 0, brake: 0, hand: false, run: false });
  }

  dispose() {
    this.off.forEach((f) => f());
  }
}
