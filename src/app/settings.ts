/** Player settings, saved separately from game progress. */

export type GraphicsPreset = "low" | "medium" | "high" | "ultra";

export interface GraphicsSettings {
  /** Shadow map size, 0 for no shadows. */
  shadows: number;
  /** Highest device pixel ratio to render at. */
  maxPixelRatio: number;
  grass: number;
  bloom: boolean;
  antialias: boolean;
  /** Film-style colour grade, vignette and grain. Cheap. */
  grade: boolean;
  /** Ambient occlusion: soft contact shadows in corners and under feet. Costly. */
  ao: boolean;
  /** Depth of field: the far distance softens. Costly. */
  dof: boolean;
}

export const GRAPHICS: Record<GraphicsPreset, GraphicsSettings> = {
  low: { shadows: 0, maxPixelRatio: 1, grass: 0, bloom: false, antialias: false, grade: false, ao: false, dof: false },
  medium: { shadows: 1024, maxPixelRatio: 1.5, grass: 2500, bloom: false, antialias: true, grade: true, ao: false, dof: false },
  high: { shadows: 2048, maxPixelRatio: 2, grass: 6000, bloom: true, antialias: true, grade: true, ao: true, dof: false },
  ultra: { shadows: 4096, maxPixelRatio: 2, grass: 9000, bloom: true, antialias: true, grade: true, ao: true, dof: true },
};

export interface Settings {
  masterVolume: number;
  musicVolume: number;
  sfxVolume: number;
  /** Look speed multipliers per device. 1 is the default feel. */
  mouseSensitivity: number;
  touchSensitivity: number;
  gamepadSensitivity: number;
  /** Vertical look speed relative to horizontal. */
  verticalSensitivity: number;
  /** 0 = raw and instant, 0.8 = very smooth. */
  lookSmoothing: number;
  invertY: boolean;
  graphics: GraphicsPreset;
  textScale: number;
  cameraShake: boolean;
  showTouchControls: "auto" | "on" | "off";
  subtitles: boolean;
  /** Bumped when a default changes, so older saved settings can be carried forward. */
  version?: number;
}

const SETTINGS_VERSION = 2;

const KEY = "mythos.settings";

export function isTouchDevice(): boolean {
  return typeof window !== "undefined" && ("ontouchstart" in window || navigator.maxTouchPoints > 0);
}

export function defaultSettings(): Settings {
  const touch = isTouchDevice();
  return {
    masterVolume: 0.8,
    musicVolume: 0.6,
    sfxVolume: 0.8,
    mouseSensitivity: 1,
    touchSensitivity: 1,
    gamepadSensitivity: 1,
    verticalSensitivity: 0.8,
    lookSmoothing: 0.25,
    invertY: false,
    graphics: touch ? "low" : "high",
    textScale: 1,
    cameraShake: true,
    showTouchControls: "auto",
    subtitles: true,
    version: SETTINGS_VERSION,
  };
}

export function loadSettings(): Settings {
  const base = defaultSettings();
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return base;
    const saved = JSON.parse(raw) as Partial<Settings> & { cameraSensitivity?: number };
    // Older builds had one "camera sensitivity" for everything; carry it over to the mouse.
    if (saved.cameraSensitivity !== undefined && saved.mouseSensitivity === undefined) saved.mouseSensitivity = saved.cameraSensitivity;
    delete saved.cameraSensitivity;
    if (saved.graphics && !(saved.graphics in GRAPHICS)) delete saved.graphics;
    // Before version 2, computers defaulted to Medium. Move them up to the new default once.
    if ((saved.version ?? 1) < 2 && saved.graphics === "medium" && !isTouchDevice()) saved.graphics = "high";
    return { ...base, ...saved, version: SETTINGS_VERSION };
  } catch {
    return base;
  }
}

export function saveSettings(s: Settings): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* storage unavailable: settings last for this session only */
  }
}

/** Base look speeds at a sensitivity of 1. */
export const LOOK = {
  /** Radians per pixel of mouse movement. */
  mouse: 0.0022,
  /** Radians per pixel of finger movement. */
  touch: 0.0045,
  /** Radians per second at full stick. */
  gamepad: 3.0,
  /** Stick response curve exponent: higher gives finer control near the centre. */
  gamepadCurve: 1.8,
};

export const CAMERA_DEFAULTS: Pick<Settings, "mouseSensitivity" | "touchSensitivity" | "gamepadSensitivity" | "verticalSensitivity" | "lookSmoothing" | "invertY"> = {
  mouseSensitivity: 1,
  touchSensitivity: 1,
  gamepadSensitivity: 1,
  verticalSensitivity: 0.8,
  lookSmoothing: 0.25,
  invertY: false,
};
