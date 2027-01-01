"use client";

// The sign-in told with the mark, over the whole window (owner, 2 Jan 2027, after Socia's). Opening: a dot, the ring
// sweeps round it, a story comes in, and the mark flies to its corner. Signing in: the button becomes the dot and the
// ring turns. Then the story comes in, or finds the ring closed. The steps go by timers, not by the end of an
// animation, which a tab in the background may never report. With reduced motion the page does not use this at all.
import { Ref, useEffect, useImperativeHandle, useRef } from "react";
import { Box } from "@mui/material";

export interface Stage {
  /** Dot, ring, story */
  open: () => Promise<void>;
  /** The whole mark to where the small one is */
  flyTo: (mark: DOMRect) => Promise<void>;
  /** The button becomes the dot in the middle and the ring starts to turn */
  gather: (button: DOMRect) => Promise<void>;
  welcome: (text: string) => Promise<void>;
  refuse: (text: string) => Promise<void>;
  /** The dot becomes the button again */
  scatter: (button: DOMRect) => Promise<void>;
  /** Stop at once and show nothing; a step under way never goes on */
  clear: () => void;
}

const HEIGHT = 104;
const SCALE = HEIGHT / 110; // the mark is drawn in 130 x 110, its dot at 75, 55
const DOT = 26 * SCALE;
const TURN_MS = 1000;
const OUT = "cubic-bezier(0.23, 1, 0.32, 1)";
const BOTH = "cubic-bezier(0.65, 0, 0.35, 1)";
// The ring is 360 long; a sixth of it is open, to the left
const NONE = "0 360";
const RING = "300 360";
const CLOSED = "360 360";
const AWAY = "translateX(-80px)";

/** The same state as style at once, and the way there as an animation: cancelling it lands on the end */
const go = (element: Element | null, from: Keyframe, to: Keyframe, duration: number, easing = OUT, delay = 0) => {
  if (!element) return;
  Object.assign((element as HTMLElement).style, to);
  element.animate([from, to], { duration, easing, delay, fill: "backwards" });
};

export default function SignInStage({ ref, error }: { ref: Ref<Stage>; error: string }) {
  const root = useRef<HTMLDivElement>(null);
  const mover = useRef<HTMLDivElement>(null);
  const turner = useRef<SVGGElement>(null);
  const ring = useRef<SVGCircleElement>(null);
  const story = useRef<SVGRectElement>(null);
  const dot = useRef<SVGCircleElement>(null);
  const pill = useRef<HTMLDivElement>(null);
  const label = useRef<HTMLDivElement>(null);
  const turning = useRef<Animation | null>(null);
  const run = useRef(0);
  useEffect(() => () => { run.current += 1; }, []);

  useImperativeHandle(ref, () => {
    const wait = (ms: number) => {
      const mine = run.current;
      return new Promise<void>((done) => setTimeout(() => { if (mine === run.current) done(); }, ms));
    };
    const show = (element: HTMLElement | SVGElement | null, on: boolean) => { if (element) element.style.opacity = on ? "1" : "0"; };
    const say = (text: string, loud = false) => {
      const box = label.current;
      if (!box) return;
      box.textContent = text;
      box.style.fontSize = loud ? "1.375rem" : "0.9375rem";
      box.style.fontWeight = loud ? "700" : "500";
      go(box, { opacity: 0, transform: "translate(-50%, 8px)" }, { opacity: 1, transform: "translate(-50%, 0)" }, 300);
    };
    const clear = () => {
      run.current += 1;
      root.current?.getAnimations({ subtree: true }).forEach((animation) => animation.cancel());
      turning.current = null;
      for (const element of [dot.current, story.current, pill.current, label.current]) show(element, false);
      if (ring.current) ring.current.style.strokeDasharray = NONE;
      if (mover.current) mover.current.style.transform = "none";
      if (root.current) root.current.style.color = "";
      if (label.current) label.current.textContent = "";
    };
    /** From where it is in its turn to the mark's own position, the opening to the left */
    const settle = async () => {
      const at = ((Number(turning.current?.currentTime ?? 0) / TURN_MS) * 360) % 360;
      turning.current?.cancel();
      turning.current = null;
      const ms = 220 + (360 - at);
      go(turner.current, { transform: `rotate(${at}deg)` }, { transform: "rotate(360deg)" }, ms, "cubic-bezier(0.2, 0.6, 0.35, 1)");
      await wait(ms - 120);
    };
    const comeIn = async () => {
      go(story.current, { opacity: 0, transform: AWAY }, { opacity: 1, transform: "none" }, 420);
      dot.current?.animate([{ transform: "scale(1)" }, { transform: "scale(1.28)", offset: 0.45 }, { transform: "scale(1)" }], { duration: 360, delay: 190, easing: "ease-out" });
      await wait(420);
    };
    const middle = () => ({ x: window.innerWidth / 2, y: window.innerHeight / 2 });
    /** The button, the circle it shrinks to, and that circle as the dot in the middle */
    const pillAt = (b: DOMRect) => {
      const c = middle();
      const button = { left: `${b.left}px`, width: `${b.width}px`, borderRadius: "12px", transform: "none" };
      const circle = { left: `${b.left + b.width / 2 - b.height / 2}px`, width: `${b.height}px`, borderRadius: `${b.height / 2}px`, transform: "none" };
      return { button, circle, dot: { ...circle, transform: `translate(${c.x - b.left - b.width / 2}px, ${c.y - b.top - b.height / 2}px) scale(${DOT / b.height})` } };
    };

    return {
      clear,
      open: async () => {
        show(dot.current, true);
        await wait(260);
        go(ring.current, { strokeDasharray: NONE }, { strokeDasharray: RING }, 620, BOTH);
        go(turner.current, { transform: "rotate(-120deg)" }, { transform: "rotate(0deg)" }, 620, BOTH);
        await wait(520);
        await comeIn();
        await wait(200);
      },
      flyTo: async (mark) => {
        const c = middle();
        const x = mark.left + (mark.width * 75) / 130 - c.x;
        const y = mark.top + mark.height / 2 - c.y;
        go(mover.current, { transform: "none" }, { transform: `translate(${x}px, ${y}px) scale(${mark.height / HEIGHT})` }, 560, BOTH);
        await wait(560);
      },
      gather: async (b) => {
        clear();
        const at = pillAt(b);
        if (pill.current) Object.assign(pill.current.style, { top: `${b.top}px`, height: `${b.height}px`, opacity: "1" });
        go(pill.current, at.button, at.circle, 200, BOTH);
        await wait(200);
        go(pill.current, at.circle, at.dot, 380, BOTH);
        await wait(380);
        show(dot.current, true);
        show(pill.current, false);
        go(ring.current, { strokeDasharray: NONE }, { strokeDasharray: RING }, 420, BOTH);
        turning.current = turner.current?.animate([{ transform: "rotate(0deg)" }, { transform: "rotate(360deg)" }], { duration: TURN_MS, iterations: Infinity }) ?? null;
        say("Signing in…");
        await wait(420);
      },
      welcome: async (text) => {
        await settle();
        say(text, true);
        await comeIn();
        await wait(520);
        root.current?.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 200, easing: "ease-in", fill: "forwards" });
        await wait(200);
      },
      refuse: async (text) => {
        root.current?.getAnimations().forEach((animation) => animation.cancel()); // the welcome may have faded it out
        await settle();
        go(ring.current, { strokeDasharray: RING }, { strokeDasharray: CLOSED }, 180);
        // It comes as far as the ring, turns red there and falls back
        show(story.current, false);
        story.current?.animate([{ opacity: 0, transform: AWAY }, { opacity: 1, transform: "translateX(-27px)", offset: 0.45, easing: "ease-out" }, { opacity: 0, transform: "translateX(-64px)" }], { duration: 520, delay: 80, easing: "ease-in" });
        await wait(310);
        if (root.current) root.current.style.color = error;
        mover.current?.animate([0, 7, -4, 2, 0].map((x) => ({ transform: `translateX(${x}px)` })), { duration: 300, easing: "ease-out" });
        say(text);
        await wait(800);
      },
      scatter: async (b) => {
        go(ring.current, { strokeDasharray: CLOSED }, { strokeDasharray: NONE }, 220, BOTH);
        go(label.current, { opacity: 1 }, { opacity: 0 }, 160);
        await wait(200);
        if (root.current) root.current.style.color = "";
        const at = pillAt(b);
        if (pill.current) Object.assign(pill.current.style, { top: `${b.top}px`, height: `${b.height}px`, opacity: "1" });
        show(dot.current, false);
        go(pill.current, at.dot, at.circle, 320, BOTH);
        await wait(320);
        go(pill.current, at.circle, at.button, 200, BOTH);
        await wait(200);
      },
    };
  }, [error]);

  const spin = { transformBox: "view-box", transformOrigin: "75px 55px" } as const;
  return (
    <Box ref={root} sx={{ position: "fixed", inset: 0, zIndex: 10, pointerEvents: "none", transition: "color 0.12s", "@media (prefers-reduced-motion: reduce)": { display: "none" } }}>
      <Box ref={mover} aria-hidden sx={{ position: "absolute", left: "50%", top: "50%", width: 0, height: 0 }}>
        <svg width={130 * SCALE} height={HEIGHT} viewBox="0 0 130 110" fill="none" style={{ position: "absolute", left: -75 * SCALE, top: -55 * SCALE, overflow: "visible" }}>
          <g ref={turner} style={spin}>
            {/* Starts at the lower side of the opening and goes round, as in VartamaanMark */}
            <circle ref={ring} cx="75" cy="55" r="40" pathLength={360} transform="rotate(210 75 55)" stroke="currentColor" strokeWidth="15" style={{ strokeDasharray: NONE }} />
          </g>
          <rect ref={story} x="0" y="47.5" width="54" height="15" fill="currentColor" style={{ opacity: 0 }} />
          <circle ref={dot} cx="75" cy="55" r="13" fill="currentColor" style={spin} />
        </svg>
      </Box>
      <Box ref={pill} aria-hidden sx={{ position: "absolute", opacity: 0, backgroundColor: "currentColor" }} />
      <Box ref={label} role="status" sx={{ position: "absolute", left: "50%", top: `calc(50% + ${HEIGHT / 2 + 28}px)`, width: "max-content", maxWidth: "88vw", textAlign: "center", letterSpacing: "-0.01em", overflowWrap: "anywhere", opacity: 0 }} />
    </Box>
  );
}
