"use client";

import React from "react";
import { Box } from "@mui/material";
import { IntakeItem, Source } from "@/types/desk";
import { SOURCE_META } from "@/components/common/shared";
import { initials, useChatColors } from "./chatTheme";

/** Round initials avatar with a small WhatsApp / Outlook / Reporter app badge in the corner: one for each place the
 *  sender's news came from (`sources`), side by side (owner, 28 Dec 2026). */
export default function ChatAvatar({ item, size = 48, sources = [item.source] }: { item: IntakeItem; size?: number; sources?: Source[] }) {
  const c = useChatColors();
  const meta = SOURCE_META[item.source];
  const several = sources.length > 1;
  const badge = Math.round(size * (several ? 0.34 : 0.4)); // smaller and lower side by side, so the initials stay whole
  return (
    <Box sx={{ position: "relative", width: size, height: size, flexShrink: 0 }} aria-hidden>
      <Box sx={{ width: "100%", height: "100%", borderRadius: "50%", display: "grid", placeItems: "center", fontSize: size * 0.3, fontWeight: 700, color: c.name[item.source], backgroundColor: `${meta.color}24` }}>
        {initials(item.sender.name)}
      </Box>
      <Box sx={{ position: "absolute", right: several ? -5 : -2, bottom: several ? -5 : -2, display: "flex", height: badge, borderRadius: `${badge}px`, backgroundColor: c.list, boxShadow: `0 0 0 2px ${c.list}` }}>
        {sources.map((source, n) => {
          const { Icon, color, label } = SOURCE_META[source];
          return <Box key={source} title={label} sx={{ width: badge, height: badge, ml: n ? "-2px" : 0, display: "grid", placeItems: "center" }}><Icon size={Math.round(badge * (several ? 0.78 : 0.72))} color={color} /></Box>;
        })}
      </Box>
    </Box>
  );
}
