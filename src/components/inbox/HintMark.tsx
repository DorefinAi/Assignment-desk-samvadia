"use client";

// A small mark that keeps a card clean: what it stands for shows on hover, focus or a click (owner, 28 Dec 2026)
import React, { useState } from "react";
import { IconButton, Tooltip } from "@mui/material";
import { CircleAlert, TriangleAlert } from "lucide-react";

export default function HintMark({ text, label, color, triangle = false }: { text: string; /** What the mark is about, for a screen reader */ label: string; color: string; triangle?: boolean }) {
  const [open, setOpen] = useState(false);
  const Icon = triangle ? TriangleAlert : CircleAlert;
  return (
    <Tooltip title={text} describeChild open={open} onOpen={() => setOpen(true)} onClose={() => setOpen(false)}>
      <IconButton size="small" aria-label={label} onClick={() => setOpen(true)} sx={{ p: 0.375, flexShrink: 0, color }}>
        <Icon size={16} aria-hidden />
      </IconButton>
    </Tooltip>
  );
}
