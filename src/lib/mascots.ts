import { isHe } from "./i18n";

/**
 * The blob mascots. Every category gets one: a soft 3D gradient blob with a
 * face. Shapes are generated from a few numbers so new mascots are cheap.
 */

export interface MascotLook {
  /** Base gradient, top-left → bottom-right. */
  from: string;
  to: string;
  /** A third color glowing from one side, for the "mesh gradient" feel. */
  glow: string;
  /** Shape: number of lobes, how deep they are, and squareness. */
  lobes: number;
  depth: number;
  squircle: number;
  /** Turns the shape so lobes don't all line up the same way. */
  rotate: number;
  /** Stretch: >1 wider, <1 taller. */
  aspect: number;
  /** Eye style. */
  eyes: "pill" | "dot";
}

export const MASCOTS: Record<string, MascotLook> = {
  bloom: { from: "#FF8AD8", to: "#B56CFF", glow: "#FFD1F1", lobes: 5, depth: 0.16, squircle: 0, rotate: -18, aspect: 1.02, eyes: "pill" },
  ember: { from: "#FF6A6A", to: "#FFB547", glow: "#FFE08A", lobes: 4, depth: 0.05, squircle: 0.65, rotate: 45, aspect: 1, eyes: "dot" },
  sprout: { from: "#4FE08A", to: "#E3F25A", glow: "#9BF0FF", lobes: 0, depth: 0, squircle: 0, rotate: 0, aspect: 1, eyes: "pill" },
  wave: { from: "#4FA8FF", to: "#5EF2F2", glow: "#C6B5FF", lobes: 3, depth: 0.09, squircle: 0.25, rotate: 10, aspect: 1.08, eyes: "pill" },
  echo: { from: "#8B7BFF", to: "#FF8BC8", glow: "#9CE7FF", lobes: 7, depth: 0.08, squircle: 0, rotate: 0, aspect: 1, eyes: "dot" },
  pebble: { from: "#FFB24A", to: "#FF6E4A", glow: "#FFE6A3", lobes: 2, depth: 0.06, squircle: 0.2, rotate: 0, aspect: 1.16, eyes: "pill" },
  mint: { from: "#2EE6A8", to: "#3C9BFF", glow: "#D7FF7A", lobes: 4, depth: 0, squircle: 0.8, rotate: 0, aspect: 1, eyes: "dot" },
  pixel: { from: "#6B5CFF", to: "#3CD3FF", glow: "#FF9BE6", lobes: 6, depth: 0.12, squircle: 0, rotate: 15, aspect: 1, eyes: "pill" },
  cloud: { from: "#C7CCD8", to: "#EEF0F5", glow: "#D9C9FF", lobes: 4, depth: 0.14, squircle: 0, rotate: 0, aspect: 1.12, eyes: "dot" },
  nest: { from: "#FFD25E", to: "#FF9A5C", glow: "#FFF0B0", lobes: 2, depth: 0.03, squircle: 0.7, rotate: 0, aspect: 1.2, eyes: "pill" },
};

export const MASCOT_IDS = Object.keys(MASCOTS);

/** Names shown in the pickers. Shapes and colors can be mixed freely. */
export const SHAPE_NAMES_EN: Record<string, string> = {
  bloom: "Flower",
  ember: "Cushion",
  sprout: "Ball",
  wave: "Bean",
  echo: "Gear",
  pebble: "Pebble",
  mint: "Cube",
  pixel: "Star",
  cloud: "Puff",
  nest: "Loaf",
};

export const COLOR_NAMES_EN: Record<string, string> = {
  bloom: "Bubblegum",
  ember: "Sunset",
  sprout: "Lime",
  wave: "Ocean",
  echo: "Lavender",
  pebble: "Apricot",
  mint: "Aqua",
  pixel: "Indigo",
  cloud: "Silver",
  nest: "Honey",
};

const SHAPE_NAMES_HE: Record<string, string> = {
  bloom: "פרח",
  ember: "כרית",
  sprout: "כדור",
  wave: "שעועית",
  echo: "גלגל שיניים",
  pebble: "חלוק נחל",
  mint: "קובייה",
  pixel: "כוכב",
  cloud: "פוף",
  nest: "כיכר",
};

const COLOR_NAMES_HE: Record<string, string> = {
  bloom: "מסטיק",
  ember: "שקיעה",
  sprout: "ליים",
  wave: "אוקיינוס",
  echo: "לבנדר",
  pebble: "משמש",
  mint: "אקווה",
  pixel: "אינדיגו",
  cloud: "כסף",
  nest: "דבש",
};

export const shapeName = (id: string) => (isHe() ? SHAPE_NAMES_HE : SHAPE_NAMES_EN)[id];
export const colorName = (id: string) => (isHe() ? COLOR_NAMES_HE : COLOR_NAMES_EN)[id];

/** The look for a shape, optionally painted with another mascot's colors. */
export function lookFor(id: string, color?: string): MascotLook {
  const base = MASCOTS[id] ?? MASCOTS.cloud;
  const paint = color ? MASCOTS[color] : undefined;
  return paint ? { ...base, from: paint.from, to: paint.to, glow: paint.glow } : base;
}

/**
 * Closed, smooth SVG path for a mascot shape centred at (cx, cy) with
 * radius r. Points come from a polar function, joined with Catmull-Rom
 * curves converted to cubic Béziers.
 */
export function blobPath(look: MascotLook, cx: number, cy: number, r: number, wobble = 0): string {
  const n = 72;
  const pts: [number, number][] = [];
  const rot = (look.rotate * Math.PI) / 180;
  for (let i = 0; i < n; i++) {
    const t = (i / n) * Math.PI * 2;
    // Squircle blend: superellipse radius at angle t.
    const p = 2 + look.squircle * 4;
    const c = Math.abs(Math.cos(t)) ** p;
    const s = Math.abs(Math.sin(t)) ** p;
    const sq = (c + s) ** (-1 / p);
    const base = 1 + (sq - 1) * Math.min(1, look.squircle * 1.2);
    const lobe = look.lobes > 0 ? look.depth * Math.cos(look.lobes * (t + rot)) : 0;
    const wob = wobble * Math.sin(3 * t + wobble * 40) * 0.02;
    const rr = r * (base + lobe + wob) * (1 - look.depth * 0.5);
    pts.push([cx + Math.cos(t) * rr * look.aspect, cy + Math.sin(t) * rr]);
  }
  let d = `M ${pts[0][0].toFixed(2)} ${pts[0][1].toFixed(2)}`;
  for (let i = 0; i < n; i++) {
    const p0 = pts[(i - 1 + n) % n];
    const p1 = pts[i];
    const p2 = pts[(i + 1) % n];
    const p3 = pts[(i + 2) % n];
    const c1x = p1[0] + (p2[0] - p0[0]) / 6;
    const c1y = p1[1] + (p2[1] - p0[1]) / 6;
    const c2x = p2[0] - (p3[0] - p1[0]) / 6;
    const c2y = p2[1] - (p3[1] - p1[1]) / 6;
    d += ` C ${c1x.toFixed(2)} ${c1y.toFixed(2)} ${c2x.toFixed(2)} ${c2y.toFixed(2)} ${p2[0].toFixed(2)} ${p2[1].toFixed(2)}`;
  }
  return d + " Z";
}
