/** Player settings, saved separately from game progress. */

export type GraphicsPreset = "low" | "medium" | "high";

export interface GraphicsSettings {
  /** Shadow map size, 0 for no shadows. */
  shadows: number;
  /** Highest device pixel ratio to render at. */
  maxPixelRatio: number;
  grass: number;
  bloom: boolean;
  antialias: boolean;
}

export const GRAPHICS: Record<GraphicsPreset, GraphicsSettings> = {
  low: { shadows: 0, maxPixelRatio: 1, grass: 0, bloom: false, antialias: false },
  medium: { shadows: 1024, maxPixelRatio: 1.5, grass: 2500, bloom: false, antialias: true },
  high: { shadows: 2048, maxPixelRatio: 2, grass: 6000, bloom: true, antialias: true },
};

export interface Settings {
  masterVolume: number;
  musicVolume: number;
  sfxVolume: number;
  cameraSensitivity: number;
  invertY: boolean;
  graphics: GraphicsPreset;
  textScale: number;
  cameraShake: boolean;
  showTouchControls: "auto" | "on" | "off";
  subtitles: boolean;
}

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
    cameraSensitivity: 1,
    invertY: false,
    graphics: touch ? "low" : "medium",
    textScale: 1,
    cameraShake: true,
    showTouchControls: "auto",
    subtitles: true,
  };
}

export function loadSettings(): Settings {
  const base = defaultSettings();
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return base;
    return { ...base, ...(JSON.parse(raw) as Partial<Settings>) };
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
