import { useAnimate } from "motion/react";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { blobPath, lookFor } from "../lib/mascots";

export type Mood = "idle" | "happy" | "sleep" | "wow";

interface Props {
  mascot: string;
  /** Optional color palette id (another mascot's colors). */
  color?: string;
  size?: number;
  mood?: Mood;
  /** Change this number to make the blob squash & stretch (a file landed). */
  pulse?: number;
  /** Anticipation: the blob crouches before the action starts. */
  windUp?: boolean;
  /** Eyes follow the mouse pointer. */
  watch?: boolean;
  className?: string;
}

// One shared pointer listener for every blob on screen.
type PointerSub = (x: number, y: number) => void;
const subs = new Set<PointerSub>();
let lastX = window.innerWidth / 2;
let lastY = window.innerHeight / 2;
let frame = 0;
window.addEventListener("pointermove", (e) => {
  lastX = e.clientX;
  lastY = e.clientY;
  if (frame) return;
  frame = requestAnimationFrame(() => {
    frame = 0;
    subs.forEach((fn) => fn(lastX, lastY));
  });
});

const SPRING = { type: "spring", stiffness: 420, damping: 14 } as const;

export function Blob({ mascot, color, size = 96, mood = "idle", pulse = 0, windUp = false, watch = true, className }: Props) {
  const look = lookFor(mascot, color);
  const uid = useId().replace(/[^a-zA-Z0-9]/g, "");
  const d = useMemo(() => blobPath(look, 60, 56, 40), [look]);
  const [scope, animate] = useAnimate<HTMLDivElement>();
  const eyesRef = useRef<SVGGElement>(null);
  const [blink, setBlink] = useState(false);
  // Random breathing offset so a row of blobs never moves in lock-step.
  const breathDelay = useMemo(() => `${(-Math.random() * 4).toFixed(2)}s`, []);

  // Squash & stretch with follow-through when something lands.
  useEffect(() => {
    if (!pulse || !scope.current) return;
    animate(
      scope.current,
      { scaleX: [1, 1.24, 0.9, 1.05, 0.99, 1], scaleY: [1, 0.76, 1.14, 0.96, 1.01, 1], y: [0, 4, -6, 1, 0, 0] },
      { duration: 0.6, ease: "easeOut" },
    );
  }, [pulse]);

  // Anticipation wind-up and release.
  useEffect(() => {
    if (!scope.current) return;
    animate(scope.current, windUp ? { scaleX: 1.1, scaleY: 0.86, y: 5 } : { scaleX: 1, scaleY: 1, y: 0 }, SPRING);
  }, [windUp]);

  // Blinking, at a random human-ish rhythm.
  useEffect(() => {
    if (mood !== "idle") return;
    let t: number;
    const loop = () => {
      t = window.setTimeout(() => {
        setBlink(true);
        window.setTimeout(() => setBlink(false), 130);
        loop();
      }, 2400 + Math.random() * 4200);
    };
    loop();
    return () => clearTimeout(t);
  }, [mood]);

  // Eyes follow the pointer a little (secondary action).
  useEffect(() => {
    if (!watch) return;
    const fn: PointerSub = (x, y) => {
      const el = scope.current;
      const eyes = eyesRef.current;
      if (!el || !eyes) return;
      const r = el.getBoundingClientRect();
      const dx = x - (r.left + r.width / 2);
      const dy = y - (r.top + r.height * 0.42);
      const dist = Math.hypot(dx, dy) || 1;
      const k = Math.min(1, dist / 400);
      eyes.style.transform = `translate(${((dx / dist) * 4 * k).toFixed(2)}px, ${((dy / dist) * 3 * k).toFixed(2)}px)`;
    };
    subs.add(fn);
    fn(lastX, lastY);
    return () => {
      subs.delete(fn);
    };
  }, [watch]);

  const eyeY = 46;
  const gap = look.eyes === "pill" ? 11 : 12;

  return (
    <div
      ref={scope}
      className={`blob ${className ?? ""}`}
      style={{ width: size, height: size, transformOrigin: "50% 88%" }}
      aria-hidden
    >
      <svg viewBox="0 0 120 120" width={size} height={size} overflow="visible">
        <defs>
          <linearGradient id={`g${uid}`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor={look.from} />
            <stop offset="1" stopColor={look.to} />
          </linearGradient>
          <radialGradient id={`glow${uid}`} cx="0.85" cy="0.2" r="0.6">
            <stop offset="0" stopColor={look.glow} stopOpacity="0.95" />
            <stop offset="1" stopColor={look.glow} stopOpacity="0" />
          </radialGradient>
          <radialGradient id={`hl${uid}`} cx="0.33" cy="0.25" r="0.42">
            <stop offset="0" stopColor="#fff" stopOpacity="0.8" />
            <stop offset="1" stopColor="#fff" stopOpacity="0" />
          </radialGradient>
          <radialGradient id={`sh${uid}`} cx="0.62" cy="0.95" r="0.6">
            <stop offset="0" stopColor="#1a0b3a" stopOpacity="0.28" />
            <stop offset="1" stopColor="#1a0b3a" stopOpacity="0" />
          </radialGradient>
          <clipPath id={`clip${uid}`}>
            <path d={d} />
          </clipPath>
          <filter id={`grain${uid}`} x="0" y="0" width="100%" height="100%">
            <feTurbulence type="fractalNoise" baseFrequency="1.1" numOctaves="2" seed="7" />
            <feColorMatrix type="saturate" values="0" />
          </filter>
          <filter id={`soft${uid}`} x="-50%" y="-50%" width="200%" height="200%">
            <feGaussianBlur stdDeviation="3.5" />
          </filter>
        </defs>

        <ellipse className="blob-ground" cx="60" cy="108" rx="30" ry="4.5" filter={`url(#soft${uid})`} />

        <g className="blob-body" style={{ animationDelay: breathDelay }}>
          <path d={d} fill={look.to} className="blob-glowshadow" filter={`url(#soft${uid})`} transform="translate(0 6)" />
          <path d={d} fill={`url(#g${uid})`} />
          <g clipPath={`url(#clip${uid})`}>
            <rect width="120" height="120" fill={`url(#glow${uid})`} />
            <rect width="120" height="120" fill={`url(#sh${uid})`} />
            <rect width="120" height="120" fill={`url(#hl${uid})`} />
            <rect width="120" height="120" filter={`url(#grain${uid})`} opacity="0.13" style={{ mixBlendMode: "overlay" }} />
          </g>

          <g ref={eyesRef} className="blob-eyes">
            <g className={`blob-eyes-inner ${blink ? "blink" : ""} mood-${mood}`}>
              {mood === "happy" ? (
                <>
                  <path d={`M ${60 - gap - 6} ${eyeY + 3} q 6 -9 12 0`} className="eye-line" />
                  <path d={`M ${60 + gap - 6} ${eyeY + 3} q 6 -9 12 0`} className="eye-line" />
                </>
              ) : mood === "sleep" ? (
                <>
                  <path d={`M ${60 - gap - 5} ${eyeY + 2} q 5 4 10 0`} className="eye-line" />
                  <path d={`M ${60 + gap - 5} ${eyeY + 2} q 5 4 10 0`} className="eye-line" />
                </>
              ) : look.eyes === "pill" ? (
                <>
                  <rect x={60 - gap - 4.5} y={eyeY - 9} width="9" height="18" rx="4.5" className="eye-pill" />
                  <rect x={60 + gap - 4.5} y={eyeY - 9} width="9" height="18" rx="4.5" className="eye-pill" />
                </>
              ) : (
                <>
                  <circle cx={60 - gap} cy={eyeY} r="7.5" className="eye-white" />
                  <circle cx={60 + gap} cy={eyeY} r="7.5" className="eye-white" />
                  <circle cx={60 - gap + 1.5} cy={eyeY + 1} r="3.8" className="eye-pupil" />
                  <circle cx={60 + gap + 1.5} cy={eyeY + 1} r="3.8" className="eye-pupil" />
                </>
              )}
            </g>
          </g>
        </g>
      </svg>
    </div>
  );
}
