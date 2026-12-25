"use client";

// Intake's non-date filters: story kind and district. Sources, review status and search sit outside this popover.
import React, { useState } from "react";
import { Box, ListItemIcon, Menu, MenuItem } from "@mui/material";
import { Check, ChevronDown, MapPin } from "lucide-react";
import { ITEM_KINDS } from "@/types/desk";
import { useDesk } from "@/providers/DeskProvider";
import { KIND_LABEL } from "./StoryMeta";
import { pillSx, useChatColors } from "./chatTheme";

type Open = "kind" | "district" | null;
const menuPaper = { paper: { sx: { mt: 0.5, minWidth: 200 } } };
const tick = (on: boolean) => <ListItemIcon sx={{ minWidth: "26px !important" }}>{on ? <Check size={15} /> : null}</ListItemIcon>;

/** stacked: one filter per line, for the "Filters" popover */
export default function InboxFilterBar({ stacked = false }: { stacked?: boolean }) {
  const { filters, setFilters, kindCounts, districts, historyLoading } = useDesk();
  const c = useChatColors();
  const [open, setOpen] = useState<Open>(null);
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const show = (which: Open) => (e: React.MouseEvent<HTMLElement>) => { setAnchor(e.currentTarget); setOpen(which); };
  const close = () => setOpen(null);
  const district = districts.find((d) => d.code === filters.district);
  const caret = <ChevronDown size={13} aria-hidden />;

  return (
    <Box role="group" aria-label="List filters" sx={stacked ? { display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 1 } : { display: "flex", gap: 0.75, flexShrink: 0, overflowX: "auto", scrollbarWidth: "none" }}>
      {kindCounts && (
        <Box component="button" onClick={show("kind")} aria-haspopup="menu" aria-expanded={open === "kind"} aria-label={`Showing ${KIND_LABEL[filters.kind]}, change`} sx={pillSx(c, filters.kind !== "story")}>
          {KIND_LABEL[filters.kind]}
          <Box component="span" sx={{ fontWeight: 500, opacity: 0.8, fontVariantNumeric: "tabular-nums" }}>{historyLoading ? "…" : kindCounts[filters.kind]}</Box>
          {caret}
        </Box>
      )}
      {districts.length > 0 && (
        <Box component="button" onClick={show("district")} aria-haspopup="menu" aria-expanded={open === "district"} aria-label={`District: ${district?.name ?? "all"}, change`} sx={pillSx(c, !!district)}>
          <MapPin size={13} aria-hidden />
          {district?.name ?? "All districts"}
          {caret}
        </Box>
      )}

      <Menu anchorEl={anchor} open={open === "kind"} onClose={close} slotProps={menuPaper}>
        {ITEM_KINDS.map((k) => (
          <MenuItem key={k} selected={filters.kind === k} onClick={() => (setFilters({ kind: k }), close())} sx={{ fontSize: "0.875rem" }}>
            {tick(filters.kind === k)}
            <Box component="span" sx={{ flex: 1 }}>{KIND_LABEL[k]}</Box>
            <Box component="span" sx={{ ml: 2, color: "text.secondary", fontVariantNumeric: "tabular-nums" }}>{historyLoading ? "…" : kindCounts?.[k] ?? 0}</Box>
          </MenuItem>
        ))}
      </Menu>

      <Menu anchorEl={anchor} open={open === "district"} onClose={close} slotProps={{ paper: { sx: { mt: 0.5, minWidth: 220, maxHeight: 360 } } }}>
        <MenuItem selected={!filters.district} onClick={() => (setFilters({ district: null }), close())} sx={{ fontSize: "0.875rem" }}>
          {tick(!filters.district)}All districts
        </MenuItem>
        {districts.map((d) => (
          <MenuItem key={d.code} selected={d.code === filters.district} onClick={() => (setFilters({ district: d.code }), close())} sx={{ fontSize: "0.875rem" }}>
            {tick(d.code === filters.district)}
            <Box component="span" sx={{ flex: 1 }}>{d.name}</Box>
            <Box component="span" sx={{ color: "text.secondary" }}>{d.code}</Box>
          </MenuItem>
        ))}
      </Menu>
    </Box>
  );
}
