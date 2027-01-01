"use client";

// The others' cursors on the desk itself, with their names, as in a shared document. Each is drawn on the message, story
// or row it is on, found on this screen; what is not on this screen is not drawn. Takes no clicks and redraws only itself.
import React, { useEffect, useMemo, useRef } from "react";
import { Box, Theme, useMediaQuery } from "@mui/material";
import { MousePointer2 } from "lucide-react";
import { useLiveCards, useLivePeople } from "@/hooks/useLive";
import { liveSelf, liveSpot, onLiveCursor, setLiveShare } from "@/lib/liveClient";
import { ActivityTab, LivePlace, personColours, placeOf } from "@/lib/livePeople";

/** Most of the gap between two messages: the cursor glides instead of jumping, and does not fall behind */
const GLIDE = "transform 600ms linear, opacity 300ms";
const IDLE_MS = 20000;

const regionBox = (element: Element | null) => element?.getBoundingClientRect() ?? null;

/** The place on this screen, in pixels; null when it is scrolled away, filtered out or behind another pane */
function pointOf(place: LivePlace): { x: number; y: number } | null {
  const element = place.anchor
    ? document.querySelector(`[data-live-anchor="${CSS.escape(place.anchor.id)}"]`)
    : document.querySelector(`[data-live-region="${CSS.escape(place.region?.name ?? "")}"]`);
  const box = regionBox(element);
  const at = place.anchor ?? place.region;
  if (!box || !at || !box.width || !box.height) return null;
  const x = box.left + at.x * box.width;
  const y = box.top + at.y * box.height;
  const frame = place.anchor ? regionBox(element?.closest("[data-live-region]") ?? null) : box;
  return frame && (x < frame.left || x > frame.right || y < frame.top || y > frame.bottom) ? null : { x, y };
}

function Cursor({ tab, colour }: { tab: ActivityTab; colour: string }) {
  const layer = useRef<HTMLDivElement>(null);
  const still = useMediaQuery("(prefers-reduced-motion: reduce)", { noSsr: true });
  const movedAt = useRef(0);
  const shown = useRef(false);
  useEffect(() => {
    const draw = (glide: boolean) => {
      const element = layer.current;
      if (!element) return;
      const place = placeOf(tab, liveSpot(tab.client_id), liveSelf());
      const at = place && pointOf(place);
      element.style.transition = glide && shown.current && !still ? GLIDE : "none";
      shown.current = !!at;
      element.style.visibility = at ? "visible" : "hidden";
      if (!at) return;
      element.style.transform = `translate(${Math.round(at.x)}px, ${Math.round(at.y)}px)`;
      element.style.opacity = Date.now() - movedAt.current > IDLE_MS ? "0.4" : "1";
      // Near the right edge the name goes to the left of the cursor
      element.dataset.flip = at.x > window.innerWidth - 140 ? "1" : "0";
    };
    const stay = () => draw(false); // the page moved, not the person
    movedAt.current ||= Date.now();
    draw(true);
    const stop = onLiveCursor(tab.client_id, () => {
      movedAt.current = Date.now();
      draw(true);
    });
    window.addEventListener("scroll", stay, { passive: true, capture: true });
    window.addEventListener("resize", stay);
    const timer = setInterval(() => draw(true), 1000); // the list changed, or the cursor has rested for long
    return () => {
      stop();
      window.removeEventListener("scroll", stay, { capture: true });
      window.removeEventListener("resize", stay);
      clearInterval(timer);
    };
  }, [tab, still]);
  return (
    <Box ref={layer} data-live-cursor={tab.name} sx={{ position: "absolute", left: 0, top: 0, visibility: "hidden", color: colour, "& svg": { display: "block", fill: "currentColor", stroke: "#fff" }, "&[data-flip='1'] > span": { left: "auto", right: 4 } }}>
      <MousePointer2 size={18} strokeWidth={1.5} />
      <Box component="span" sx={{ position: "absolute", left: 12, top: 16, px: 0.75, py: 0.25, maxWidth: 130, borderRadius: "6px", backgroundColor: colour, color: "#fff", fontSize: "0.6875rem", fontWeight: 600, lineHeight: 1.4, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{tab.name}</Box>
    </Box>
  );
}

export default function LiveCursors() {
  const roomy = useMediaQuery((theme: Theme) => theme.breakpoints.up("md"), { noSsr: true }); // no room, and no mouse, on a phone
  const cards = useLiveCards();
  const people = useLivePeople();
  const colours = useMemo(() => personColours(people.map((person) => person.user_id)), [people]);
  useEffect(() => {
    if (!roomy) return;
    setLiveShare(true);
    return () => setLiveShare(false);
  }, [roomy]);
  if (!roomy || !cards?.length) return null;
  return (
    // Under dialogs and menus (1300), over the desk
    <Box aria-hidden sx={{ position: "fixed", inset: 0, zIndex: 1200, overflow: "hidden", pointerEvents: "none" }}>
      {cards.map((tab) => <Cursor key={tab.client_id} tab={tab} colour={colours.get(tab.user_id) ?? "#1967D2"} />)}
    </Box>
  );
}
