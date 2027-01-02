"use client";

// Stories approved per day, the last 30 days: one plain bar a day, its number on hover or focus, and the same as a list
// for a screen reader.
import React from "react";
import { Box, Tooltip, Typography } from "@mui/material";
import { shortDay } from "@/lib/ist";

export default function DayBars({ days }: { days: { date: string; approved: number }[] }) {
  const most = Math.max(0, ...days.map((d) => d.approved));
  const text = (d: { date: string; approved: number }) => `${shortDay(d.date)}: ${d.approved} ${d.approved === 1 ? "story" : "stories"}`;
  if (!most) return <Typography sx={{ fontSize: "0.8125rem", color: "text.secondary" }}>No story approved in the last 30 days.</Typography>;
  return (
    <Box>
      <Box sx={{ display: "flex", justifyContent: "flex-end", mb: 0.25 }}><Typography sx={{ fontSize: "0.6875rem", color: "text.secondary" }}>Most in a day: {most}</Typography></Box>
      <Box component="ul" aria-label="Stories approved per day" sx={{ listStyle: "none", m: 0, p: 0, height: 112, display: "flex", alignItems: "stretch", gap: "2px", borderBottom: "1px solid", borderColor: "divider" }}>
        {days.map((d) => (
          <Tooltip key={d.date} title={text(d)}>
            <Box component="li" tabIndex={d.approved ? 0 : undefined} aria-label={text(d)} sx={{ flex: 1, minWidth: 0, display: "flex", alignItems: "flex-end", justifyContent: "center", "&:hover, &:focus-visible": { backgroundColor: "action.hover" } }}>
              <Box sx={{ width: "100%", maxWidth: 18, height: `${(d.approved / most) * 100}%`, minHeight: d.approved ? 3 : 0, borderRadius: "4px 4px 0 0", backgroundColor: "text.primary" }} />
            </Box>
          </Tooltip>
        ))}
      </Box>
      <Box aria-hidden sx={{ display: "flex", justifyContent: "space-between", mt: 0.5 }}>
        {[days[0], days[days.length - 1]].map((d, n) => <Typography key={d.date} sx={{ fontSize: "0.6875rem", color: "text.secondary" }}>{n ? "Today" : shortDay(d.date)}</Typography>)}
      </Box>
    </Box>
  );
}
