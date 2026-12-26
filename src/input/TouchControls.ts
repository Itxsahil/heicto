import type { Action } from "./actions";
import type { InputManager } from "./InputManager";

interface ButtonDef {
  action: Action;
  label: string;
  /** "tap" sends a press; "hold" also keeps the action held while touched. */
  mode: "tap" | "hold";
  cls: string;
}

const BUTTONS: ButtonDef[] = [
  { action: "light", label: "Attack", mode: "tap", cls: "tb-light" },
  { action: "heavy", label: "Heavy", mode: "tap", cls: "tb-heavy" },
  { action: "dodge", label: "Roll", mode: "tap", cls: "tb-dodge" },
  { action: "block", label: "Block", mode: "hold", cls: "tb-block" },
  { action: "parry", label: "Parry", mode: "tap", cls: "tb-parry" },
  { action: "lockOn", label: "Lock", mode: "tap", cls: "tb-lock" },
  { action: "useItem", label: "Flask", mode: "tap", cls: "tb-item" },
  { action: "interact", label: "Use", mode: "tap", cls: "tb-use" },
  { action: "sprint", label: "Run", mode: "hold", cls: "tb-sprint" },
];

/**
 * On-screen controls for phones and tablets: a floating joystick on the left half,
 * drag-to-look on the right half, and a thumb cluster of action buttons.
 */
export class TouchControls {
  readonly root: HTMLDivElement;
  private stickId: number | null = null;
  private stickOrigin = { x: 0, y: 0 };
  private lookId: number | null = null;
  private lookLast = { x: 0, y: 0 };
  private knob: HTMLDivElement;
  private base: HTMLDivElement;
  sensitivity = 0.006;
  buttonScale = 1;

  constructor(
    parent: HTMLElement,
    private input: InputManager,
  ) {
    this.root = document.createElement("div");
    this.root.className = "touch-layer";
    this.base = document.createElement("div");
    this.base.className = "stick-base";
    this.knob = document.createElement("div");
    this.knob.className = "stick-knob";
    this.base.appendChild(this.knob);
    this.root.appendChild(this.base);

    const cluster = document.createElement("div");
    cluster.className = "touch-buttons";
    for (const b of BUTTONS) {
      const el = document.createElement("button");
      el.className = `tbtn ${b.cls}`;
      el.textContent = b.label;
      el.addEventListener("touchstart", (e) => {
        e.preventDefault();
        e.stopPropagation();
        el.classList.add("down");
        this.input.touchPress(b.action);
      }, { passive: false });
      const up = (e: Event) => {
        e.preventDefault();
        el.classList.remove("down");
        this.input.touchRelease(b.action);
      };
      el.addEventListener("touchend", up, { passive: false });
      el.addEventListener("touchcancel", up, { passive: false });
      cluster.appendChild(el);
    }
    this.root.appendChild(cluster);

    const pause = document.createElement("button");
    pause.className = "tbtn tb-pause";
    pause.textContent = "Menu";
    pause.addEventListener("touchstart", (e) => {
      e.preventDefault();
      this.input.touchPress("pause");
      this.input.touchRelease("pause");
    }, { passive: false });
    this.root.appendChild(pause);

    this.root.addEventListener("touchstart", (e) => this.onStart(e), { passive: false });
    this.root.addEventListener("touchmove", (e) => this.onMove(e), { passive: false });
    this.root.addEventListener("touchend", (e) => this.onEnd(e), { passive: false });
    this.root.addEventListener("touchcancel", (e) => this.onEnd(e), { passive: false });
    parent.appendChild(this.root);
  }

  setVisible(v: boolean): void {
    this.root.style.display = v ? "block" : "none";
    if (!v) this.reset();
  }

  setButtonScale(s: number): void {
    this.buttonScale = s;
    this.root.style.setProperty("--tbtn-scale", String(s));
  }

  private reset(): void {
    this.stickId = null;
    this.lookId = null;
    this.input.touchMove.x = 0;
    this.input.touchMove.y = 0;
    this.base.classList.remove("active");
  }

  private onStart(e: TouchEvent): void {
    e.preventDefault();
    for (const t of Array.from(e.changedTouches)) {
      const left = t.clientX < window.innerWidth * 0.45;
      if (left && this.stickId === null) {
        this.stickId = t.identifier;
        this.stickOrigin = { x: t.clientX, y: t.clientY };
        this.base.style.left = `${t.clientX}px`;
        this.base.style.top = `${t.clientY}px`;
        this.base.classList.add("active");
        this.knob.style.transform = "translate(-50%, -50%)";
      } else if (!left && this.lookId === null) {
        this.lookId = t.identifier;
        this.lookLast = { x: t.clientX, y: t.clientY };
      }
    }
  }

  private onMove(e: TouchEvent): void {
    e.preventDefault();
    for (const t of Array.from(e.changedTouches)) {
      if (t.identifier === this.stickId) {
        const radius = 56;
        let dx = t.clientX - this.stickOrigin.x;
        let dy = t.clientY - this.stickOrigin.y;
        const len = Math.hypot(dx, dy);
        if (len > radius) {
          dx = (dx / len) * radius;
          dy = (dy / len) * radius;
        }
        this.knob.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`;
        this.input.touchMove.x = dx / radius;
        this.input.touchMove.y = -dy / radius;
      } else if (t.identifier === this.lookId) {
        this.input.touchLook.x += (t.clientX - this.lookLast.x) * this.sensitivity;
        this.input.touchLook.y += (t.clientY - this.lookLast.y) * this.sensitivity;
        this.lookLast = { x: t.clientX, y: t.clientY };
      }
    }
  }

  private onEnd(e: TouchEvent): void {
    for (const t of Array.from(e.changedTouches)) {
      if (t.identifier === this.stickId) {
        this.stickId = null;
        this.input.touchMove.x = 0;
        this.input.touchMove.y = 0;
        this.base.classList.remove("active");
      } else if (t.identifier === this.lookId) {
        this.lookId = null;
      }
    }
  }
}
