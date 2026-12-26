import { emptyFrame, type Action, type InputFrame } from "./actions";

/** Default keyboard bindings. `KeyboardEvent.code` values, so they follow key position, not layout. */
export const KEY_BINDINGS: Record<string, Action> = {
  Space: "dodge",
  ShiftLeft: "sprint",
  ShiftRight: "sprint",
  KeyF: "heavy",
  KeyQ: "parry",
  KeyR: "useItem",
  KeyE: "interact",
  Tab: "lockOn",
  KeyT: "lockOn",
  Escape: "pause",
  KeyP: "pause",
  KeyI: "inventory",
  KeyJ: "journal",
  KeyM: "map",
  KeyC: "block",
};

/** Gamepad bindings for the standard mapping (Xbox layout names in comments). */
const PAD_BUTTONS: [number, Action][] = [
  [0, "interact"], // A
  [1, "dodge"], // B
  [2, "useItem"], // X
  [5, "light"], // RB
  [7, "heavy"], // RT
  [4, "block"], // LB
  [6, "parry"], // LT
  [11, "lockOn"], // right stick click
  [10, "sprint"], // left stick click
  [9, "pause"], // Start
  [8, "inventory"], // Back
  [12, "map"], // D-pad up
];

/**
 * Collects input from keyboard and mouse, touch controls and gamepads into one InputFrame per frame.
 */
export class InputManager {
  private held = new Set<Action>();
  private pressed = new Set<Action>();
  private keys = new Set<string>();
  private mouseDX = 0;
  private mouseDY = 0;
  private padPrev = new Map<number, boolean>();
  /** Touch controls write here. */
  touchMove = { x: 0, y: 0 };
  touchLook = { x: 0, y: 0 };
  private touchHeld = new Set<Action>();
  pointerLocked = false;
  private drag: { button: number; time: number; moved: number } | null = null;
  /** Radians per pixel of mouse movement. */
  mouseScale = 0.0022;
  /** Radians per second at full stick deflection. */
  padLookSpeed = 3.0;
  /** Stick response curve: higher means finer aim near the centre. */
  padCurve = 1.8;
  private listeners: [EventTarget, string, EventListener][] = [];

  constructor(private canvas: HTMLElement) {
    const on = (t: EventTarget, type: string, fn: EventListener, opts?: AddEventListenerOptions) => {
      t.addEventListener(type, fn, opts);
      this.listeners.push([t, type, fn]);
    };
    on(window, "keydown", (e) => {
      const ev = e as KeyboardEvent;
      const action = KEY_BINDINGS[ev.code];
      if (action === "lockOn" || ev.code === "Tab") ev.preventDefault();
      if (ev.repeat) return;
      this.keys.add(ev.code);
      if (action) this.press(action);
    });
    on(window, "keyup", (e) => {
      const ev = e as KeyboardEvent;
      this.keys.delete(ev.code);
      const action = KEY_BINDINGS[ev.code];
      if (action) this.release(action);
    });
    on(window, "blur", () => {
      this.keys.clear();
      this.held.clear();
    });
    on(canvas, "mousedown", (e) => {
      const ev = e as MouseEvent;
      if (!this.pointerLocked) {
        // Without mouse capture (some embedded frames refuse it): drag to look, click to attack.
        this.drag = { button: ev.button, time: performance.now(), moved: 0 };
        if (ev.button === 2) this.press("block");
        return;
      }
      if (ev.button === 0) this.press("light");
      if (ev.button === 2) this.press("block");
      if (ev.button === 1) {
        ev.preventDefault();
        this.press("lockOn");
      }
    });
    on(window, "mouseup", (e) => {
      const ev = e as MouseEvent;
      if (this.drag && ev.button === 0 && this.drag.moved < 8 && performance.now() - this.drag.time < 300) this.press("light");
      this.drag = null;
      if (ev.button === 0) this.release("light");
      if (ev.button === 2) this.release("block");
      if (ev.button === 1) this.release("lockOn");
    });
    on(canvas, "contextmenu", (e) => e.preventDefault());
    on(window, "mousemove", (e) => {
      const ev = e as MouseEvent;
      if (!this.pointerLocked) {
        if (!this.drag) return;
        this.drag.moved += Math.abs(ev.movementX) + Math.abs(ev.movementY);
      }
      this.mouseDX += ev.movementX;
      this.mouseDY += ev.movementY;
    });
    on(document, "pointerlockchange", () => {
      this.pointerLocked = document.pointerLockElement === this.canvas;
    });
  }

  requestPointerLock(): void {
    if (document.pointerLockElement === this.canvas) return;
    const req = this.canvas.requestPointerLock?.bind(this.canvas);
    if (!req) return;
    try {
      const result = req() as unknown;
      if (result instanceof Promise) result.catch(() => undefined);
    } catch {
      /* not allowed right now (e.g. no user gesture) */
    }
  }

  exitPointerLock(): void {
    if (document.pointerLockElement) document.exitPointerLock();
  }

  press(a: Action): void {
    if (!this.held.has(a)) this.pressed.add(a);
    this.held.add(a);
  }

  release(a: Action): void {
    this.held.delete(a);
  }

  touchPress(a: Action): void {
    this.pressed.add(a);
    this.touchHeld.add(a);
  }

  touchRelease(a: Action): void {
    this.touchHeld.delete(a);
  }

  /** Build this frame's input and clear one-shot presses. */
  poll(dt: number): InputFrame {
    const f = emptyFrame();
    let mx = 0;
    let my = 0;
    if (this.keys.has("KeyW") || this.keys.has("ArrowUp")) my += 1;
    if (this.keys.has("KeyS") || this.keys.has("ArrowDown")) my -= 1;
    if (this.keys.has("KeyD") || this.keys.has("ArrowRight")) mx += 1;
    if (this.keys.has("KeyA") || this.keys.has("ArrowLeft")) mx -= 1;
    mx += this.touchMove.x;
    my += this.touchMove.y;

    f.lookX = this.mouseDX * this.mouseScale + this.touchLook.x;
    f.lookY = this.mouseDY * this.mouseScale + this.touchLook.y;
    this.mouseDX = this.mouseDY = 0;
    this.touchLook.x = this.touchLook.y = 0;

    // Gamepads.
    const pads = navigator.getGamepads?.() ?? [];
    for (const pad of pads) {
      if (!pad || !pad.connected) continue;
      const dead = (v: number) => (Math.abs(v) < 0.18 ? 0 : v);
      mx += dead(pad.axes[0] ?? 0);
      my -= dead(pad.axes[1] ?? 0);
      f.lookX += this.curve(dead(pad.axes[2] ?? 0)) * this.padLookSpeed * dt;
      f.lookY += this.curve(dead(pad.axes[3] ?? 0)) * this.padLookSpeed * dt;
      for (const [index, action] of PAD_BUTTONS) {
        const down = !!pad.buttons[index]?.pressed;
        const key = pad.index * 100 + index;
        const was = this.padPrev.get(key) ?? false;
        if (down && !was) this.press(action);
        if (!down && was) this.release(action);
        this.padPrev.set(key, down);
      }
    }

    const len = Math.hypot(mx, my);
    if (len > 1) {
      mx /= len;
      my /= len;
    }
    f.moveX = mx;
    f.moveY = my;
    for (const a of this.pressed) f.pressed.add(a);
    for (const a of this.held) f.held.add(a);
    for (const a of this.touchHeld) f.held.add(a);
    this.pressed.clear();
    return f;
  }

  /** Rescale a stick value past the dead zone into 0..1 and bend it, for finer small movements. */
  curve(v: number): number {
    if (v === 0) return 0;
    const t = (Math.abs(v) - 0.18) / 0.82;
    return Math.sign(v) * Math.pow(Math.max(0, Math.min(1, t)), this.padCurve);
  }

  /** Put presses from a frame back, when the game ran no step this frame and didn't see them. */
  carry(f: InputFrame): void {
    for (const a of f.pressed) this.pressed.add(a);
  }

  dispose(): void {
    for (const [t, type, fn] of this.listeners) t.removeEventListener(type, fn);
  }
}
