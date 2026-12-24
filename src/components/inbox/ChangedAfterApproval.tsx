"use client";

// A line over the inbox when a reporter edits or deletes a message of a story that was approved already: nothing is
// sent again by itself, the desk opens it and decides (owner, 24 Dec 2026). Closed ones are remembered in this browser.
import React, { useMemo, useState } from "react";
import { Box, Button, IconButton, Typography } from "@mui/material";
import { X } from "lucide-react";
import { IntakeItem } from "@/types/desk";
import { changedAfterApproval } from "./changedAfter";

const KEY = "desk_changed_after_closed";
const SHOWN = 3;
const closedBefore = (): string[] => {
  try {
    const kept: unknown = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(kept) ? kept.filter((k): k is string => typeof k === "string") : [];
  } catch {
    return [];
  }
};

export default function ChangedAfterApproval({ items, onOpen }: { items: IntakeItem[]; onOpen: (id: string) => void }) {
  const [closed, setClosed] = useState(closedBefore);
  const changes = useMemo(() => changedAfterApproval(items, closed), [items, closed]);
  const close = (key: string) => {
    const next = [...closed, key].slice(-200);
    setClosed(next);
    try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* storage is optional */ }
  };
  return (
    <Box role="status" sx={{ flexShrink: 0 }}>
      {changes.slice(0, SHOWN).map(({ key, item, what }) => (
        <Box key={key} sx={{ display: "flex", alignItems: "center", gap: 1, px: 2, py: 0.5, borderBottom: "1px solid", borderColor: "divider", backgroundColor: (t) => (t.palette.mode === "dark" ? "#3b2a12" : "#fff7ed") }}>
          <Typography noWrap sx={{ flex: 1, minWidth: 0, fontSize: "0.8125rem", color: "text.primary" }}>
            <Box component="span" sx={{ fontWeight: 700 }}>{what} after approval</Box> · {item.reporterName || item.sender.name} · {item.draft.slug || item.draft.headline}
          </Typography>
          <Button size="small" onClick={() => onOpen(item.id)} sx={{ flexShrink: 0 }}>Open</Button>
          <IconButton size="small" aria-label={`Close: ${item.draft.slug || item.draft.headline}`} onClick={() => close(key)}><X size={14} /></IconButton>
        </Box>
      ))}
      {changes.length > SHOWN && <Typography sx={{ px: 2, py: 0.5, fontSize: "0.75rem", color: "text.secondary" }}>and {changes.length - SHOWN} more</Typography>}
    </Box>
  );
}
