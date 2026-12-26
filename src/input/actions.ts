/** Device-independent input. Keyboard/mouse, touch and gamepad all write into an InputFrame. */

export type Action =
  | "light"
  | "heavy"
  | "dodge"
  | "block"
  | "parry"
  | "lockOn"
  | "useItem"
  | "interact"
  | "sprint"
  | "pause"
  | "inventory"
  | "journal"
  | "map";

export interface InputFrame {
  /** Movement on the stick, x = right, y = forward, each in [-1, 1]. */
  moveX: number;
  moveY: number;
  /** Camera change this frame, in radians. */
  lookX: number;
  lookY: number;
  /** Actions newly pressed this frame. */
  pressed: Set<Action>;
  /** Actions held down right now. */
  held: Set<Action>;
}

export function emptyFrame(): InputFrame {
  return { moveX: 0, moveY: 0, lookX: 0, lookY: 0, pressed: new Set(), held: new Set() };
}

/** Builds frames by hand. Used by tests and the headless simulation. */
export class ScriptedInput {
  frame = emptyFrame();

  next(): InputFrame {
    const f = this.frame;
    this.frame = { ...emptyFrame(), held: new Set(f.held), moveX: f.moveX, moveY: f.moveY };
    return f;
  }

  press(a: Action): this {
    this.frame.pressed.add(a);
    return this;
  }

  hold(a: Action, on = true): this {
    if (on) this.frame.held.add(a);
    else this.frame.held.delete(a);
    return this;
  }

  move(x: number, y: number): this {
    this.frame.moveX = x;
    this.frame.moveY = y;
    return this;
  }
}
