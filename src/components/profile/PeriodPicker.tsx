"use client";

import React from "react";
import { ToggleButton, ToggleButtonGroup } from "@mui/material";
import { Period, PERIODS } from "@/lib/people";

export default function PeriodPicker({ value, onChange }: { value: Period; onChange: (period: Period) => void }) {
  return (
    <ToggleButtonGroup exclusive size="small" value={value} aria-label="Period" onChange={(_, next: Period | null) => next && onChange(next)} sx={{ flexWrap: "wrap" }}>
      {PERIODS.map((p) => <ToggleButton key={p.key} value={p.key} sx={{ px: 1.25, py: 0.5, textTransform: "none", fontSize: "0.75rem" }}>{p.label}</ToggleButton>)}
    </ToggleButtonGroup>
  );
}
