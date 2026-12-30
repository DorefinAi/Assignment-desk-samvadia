"use client";

// One person on the Live page: a small drawing of their window with the cursor moving in it, the story they have open
// and the last thing they did. The drawing is boxes only; what is in them never leaves their computer.
import React, { memo, useEffect, useRef } from "react";
import Link from "next/link";
import { Box, Tooltip, Typography, useMediaQuery } from "@mui/material";
import { Eye, EyeOff, MousePointer2, PenLine } from "lucide-react";
import { MONO } from "@/components/common/shared";
import { useNow } from "@/hooks/useNow";
import { liveTrack, onLiveCursor } from "@/lib/liveClient";
import { actionText, ActivityTab, cursorAt, isPlaying, LiveScreen } from "@/lib/livePeople";
import { isRole, pageLabel, ROLE_META } from "@/lib/rbac";
import { PersonDisc } from "./LivePeople";

/** Parts big enough for a name; the others are only a box */
const REGION_LABEL: Record<string, string> = { "chat-list": "Chats", chat: "Chat", "new-story": "New story" };
const STAGE = 16 / 10;

/** Moved by requestAnimationFrame through a ref, only while there is a path left to play */
function Cursor({ clientId }: { clientId: string }) {
  const layer = useRef<HTMLDivElement>(null);
  const still = useMediaQuery("(prefers-reduced-motion: reduce)", { noSsr: true });
  useEffect(() => {
    let frame = 0;
    const draw = () => {
      frame = 0;
      const now = performance.now();
      const track = liveTrack(clientId);
      const at = cursorAt(track, still ? Infinity : now);
      if (!layer.current || !at) return;
      // The layer is as big as the screen drawn, so its own percent are the screen's
      layer.current.style.transform = `translate(${at.x * 100}%, ${at.y * 100}%)`;
      layer.current.style.visibility = "visible";
      if (!still && isPlaying(track, now)) frame = requestAnimationFrame(draw);
    };
    const wake = () => { frame ||= requestAnimationFrame(draw); };
    wake();
    const stop = onLiveCursor(clientId, wake);
    return () => {
      stop();
      cancelAnimationFrame(frame);
    };
  }, [clientId, still]);
  return (
    <Box ref={layer} sx={{ position: "absolute", inset: 0, visibility: "hidden", pointerEvents: "none", color: "text.primary", "& svg": { display: "block", fill: "currentColor", stroke: (theme) => theme.palette.background.paper } }}>
      <MousePointer2 size={16} strokeWidth={1.5} />
    </Box>
  );
}

function Screen({ clientId, name, screen, hidden }: { clientId: string; name: string; screen: LiveScreen | null; hidden: boolean }) {
  const wide = screen ? screen.w / screen.h >= STAGE : true;
  return (
    <Box role="img" aria-label={hidden ? `${name}'s desk is in the background` : screen ? `Where ${name}'s cursor is on the desk` : `${name}'s window is not known yet`} sx={{ aspectRatio: `${STAGE}`, display: "grid", placeItems: "center", overflow: "hidden", borderRadius: "8px", backgroundColor: "action.hover" }}>
      {screen && (
        <Box sx={{ position: "relative", overflow: "hidden", aspectRatio: `${screen.w} / ${screen.h}`, ...(wide ? { width: "100%" } : { height: "100%" }), backgroundColor: "background.paper", border: "1px solid", borderColor: "divider", borderRadius: "6px", opacity: hidden ? 0.45 : 1 }}>
          {screen.regions.map((r, n) => (
            <Box key={`${r.name}-${n}`} sx={{ position: "absolute", left: `${r.x * 100}%`, top: `${r.y * 100}%`, width: `${r.w * 100}%`, height: `${r.h * 100}%`, border: "1px solid", borderColor: "divider", display: "grid", placeItems: "center", overflow: "hidden", fontSize: "0.6875rem", color: "text.secondary", textAlign: "center" }}>
              {REGION_LABEL[r.name]}
            </Box>
          ))}
          <Cursor clientId={clientId} />
        </Box>
      )}
    </Box>
  );
}

function LastAction({ action, at }: { action: string | null; at: string | null }) {
  const text = actionText(action, at, useNow(5000));
  return <Typography noWrap sx={{ fontSize: "0.75rem", lineHeight: 1.5, minHeight: "1.5em", color: "text.secondary", fontVariantNumeric: "tabular-nums" }}>{text}</Typography>;
}

interface Props {
  tab: ActivityTab;
  /** The open story's slug or headline, from this desk's own list; null when the list does not hold it */
  story: string | null;
  /** Where the story opens, for someone who may open Intake */
  href: string | null;
}

export default memo(function LiveCard({ tab, story, href }: Props) {
  const Mode = tab.mode === "work" ? PenLine : Eye;
  const storySx = { minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", fontFamily: MONO, fontSize: "0.8125rem", fontWeight: 600, color: "text.primary" } as const;
  return (
    <Box component="li" sx={{ display: "flex", flexDirection: "column", gap: 1.25, minWidth: 0, p: 1.5, border: "1px solid", borderColor: "divider", borderRadius: "12px", backgroundColor: "background.paper" }}>
      <Box sx={{ display: "flex", alignItems: "center", gap: 1.25, minWidth: 0 }}>
        <PersonDisc name={tab.name} size={32} hidden={tab.hidden} />
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <Typography component="h2" noWrap sx={{ fontSize: "0.875rem", fontWeight: 600 }}>{tab.name}</Typography>
          <Typography noWrap sx={{ fontSize: "0.75rem", color: "text.secondary" }}>{isRole(tab.role) ? ROLE_META[tab.role].label : tab.role}</Typography>
        </Box>
        {tab.hidden && <Tooltip title="The desk is behind another window"><Box component="span" role="img" aria-label="The desk is behind another window" sx={{ display: "inline-flex", color: "text.secondary" }}><EyeOff size={16} aria-hidden /></Box></Tooltip>}
        <Typography component="span" sx={{ flexShrink: 0, fontSize: "0.75rem", fontWeight: 600 }}>{tab.page ? pageLabel(tab.page) : ""}</Typography>
      </Box>
      <Screen clientId={tab.client_id} name={tab.name} screen={tab.screen} hidden={tab.hidden} />
      <Box sx={{ minWidth: 0 }}>
        <Box sx={{ display: "flex", alignItems: "center", gap: 0.75, minWidth: 0, minHeight: 22 }}>
          {tab.item_id ? (
            <>
              <Tooltip title={tab.mode === "work" ? "Working on this story" : "Has this story open"}>
                <Box component="span" role="img" aria-label={tab.mode === "work" ? "Working on this story" : "Has this story open"} sx={{ display: "inline-flex", flexShrink: 0 }}><Mode size={14} aria-hidden /></Box>
              </Tooltip>
              {!story ? <Typography noWrap sx={{ fontSize: "0.8125rem", color: "text.secondary" }}>A story that is not in your list</Typography>
                : href ? <Box component={Link} href={href} title={story} sx={{ ...storySx, textDecoration: "none", "&:hover": { textDecoration: "underline" } }}>{story}</Box>
                  : <Box component="span" title={story} sx={storySx}>{story}</Box>}
            </>
          ) : <Typography sx={{ fontSize: "0.8125rem", color: "text.secondary" }}>No story open</Typography>}
        </Box>
        <LastAction action={tab.action} at={tab.action_at} />
      </Box>
    </Box>
  );
});
