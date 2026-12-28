"use client";

// What the desk has to say, as toasts from the right at the top, one under the other (owner, 28 Dec 2026): refusals and
// failures, and the results it asked for in green. They live in the desk layout, so they outlast the screen that caused them.
import React, { useEffect, useState } from "react";
import { Box, IconButton, Typography } from "@mui/material";
import { CircleCheck, CircleX, TriangleAlert, X } from "lucide-react";
import { Notice, staysUp } from "@/lib/notices";
import { useDesk } from "@/providers/DeskProvider";

const LEAVE_MS = 180;

const LOOK = {
  success: { color: "success.main", Icon: CircleCheck },
  error: { color: "error.main", Icon: CircleX },
  warning: { color: "warning.main", Icon: TriangleAlert },
  attention: { color: "warning.main", Icon: TriangleAlert },
} as const;

function Toast({ notice: { id, text, tone }, onClose }: { notice: Notice; onClose: (id: number) => void }) {
  // Under the mouse, or focus inside it: still being read, so its time stands still
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [leaving, setLeaving] = useState(false);
  useEffect(() => {
    if (!leaving) return;
    const timer = setTimeout(() => onClose(id), LEAVE_MS);
    return () => clearTimeout(timer);
  }, [leaving, id, onClose]);
  const { color, Icon } = LOOK[tone];
  return (
    <Box
      data-toast={tone}
      role={tone === "success" ? "status" : "alert"}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      sx={{
        pointerEvents: "auto", position: "relative", overflow: "hidden", display: "flex", alignItems: "center", gap: 1.5, p: 1.5, pr: 1, borderRadius: "16px", border: "1px solid", borderColor: "divider", backgroundColor: "background.paper", color: "text.primary",
        boxShadow: "0 1px 2px rgba(11, 20, 26, 0.08), 0 16px 40px -8px rgba(11, 20, 26, 0.28)",
        "@keyframes toast-in": { from: { transform: "translateX(calc(100% + 24px))", opacity: 0 }, "70%": { transform: "translateX(-6px)", opacity: 1 } },
        "@keyframes toast-time": { to: { transform: "scaleX(0)" } },
        animation: "toast-in 380ms cubic-bezier(0.2, 0.8, 0.2, 1)",
        transition: `transform ${LEAVE_MS}ms ease-in, opacity ${LEAVE_MS}ms ease-in`,
        ...(leaving && { transform: "translateX(calc(100% + 24px))", opacity: 0 }),
        "@media (prefers-reduced-motion: reduce)": { animation: "none", transition: "none" },
      }}
    >
      {/* The tone, softly: the whole icon disc in its colour, the text stays plain */}
      <Box aria-hidden sx={{ position: "relative", flexShrink: 0, width: 36, height: 36, borderRadius: "50%", display: "grid", placeItems: "center", color, "&::before": { content: '""', position: "absolute", inset: 0, borderRadius: "50%", backgroundColor: "currentColor", opacity: 0.13 } }}>
        <Icon size={19} strokeWidth={2.25} />
      </Box>
      <Typography sx={{ flex: 1, minWidth: 0, fontSize: "0.875rem", fontWeight: 500, lineHeight: 1.45, overflowWrap: "anywhere" }}>{text}</Typography>
      <IconButton size="small" aria-label="Close" onClick={() => setLeaving(true)} sx={{ alignSelf: "flex-start", color: "text.secondary" }}><X size={16} aria-hidden /></IconButton>
      {/* The time it has left; when the line has run out the toast goes */}
      {!staysUp(tone) && <Box aria-hidden onAnimationEnd={(event) => { event.stopPropagation(); setLeaving(true); }} sx={{ position: "absolute", left: 0, right: 0, bottom: 0, height: 3, backgroundColor: color, opacity: 0.55, transformOrigin: "left", animation: `toast-time ${tone === "success" ? 5000 : 8000}ms linear forwards`, animationPlayState: hovered || focused ? "paused" : "running" }} />}
    </Box>
  );
}

export default function DeskNotice() {
  const { notices, dismissNotice } = useDesk();
  if (!notices.length) return null;
  return (
    // On a phone below the panel's own header, so its Back button stays free
    <Box sx={{ position: "fixed", top: { xs: 130, sm: 68 }, right: { xs: 8, sm: 24 }, left: { xs: 8, sm: "auto" }, width: { sm: 384 }, zIndex: "snackbar", display: "flex", flexDirection: "column", gap: 1.25, pointerEvents: "none" }}>
      {notices.map((notice) => <Toast key={notice.id} notice={notice} onClose={dismissNotice} />)}
    </Box>
  );
}
