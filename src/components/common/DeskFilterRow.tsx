"use client";

// The filter row shared by the overview and intake: a search box, the day ("2nd Dec", a dot when it's today),
// a quick "Today" when another day is showing, and a Filters button whose popover holds the rest.
import React, { useState } from "react";
import { Box, Button, IconButton, InputAdornment, InputBase, Popover } from "@mui/material";
import { Search, SlidersHorizontal, X } from "lucide-react";
import DayPicker from "@/components/dashboard/DayPicker";
import { shortDay } from "@/lib/ist";

export { shortDay };

interface DeskFilterRowProps {
  /** Leave out onQuery when the page puts its search elsewhere */
  query?: string;
  onQuery?: (q: string) => void;
  placeholder?: string;
  searchLabel?: string;
  /** yyyy-mm-dd, or null when the view is not one whole day. Omit the date props for a filters-only row. */
  day?: string | null;
  /** The date button's text when day is null; "All days" unless the page says what it shows ("Last hour") */
  otherLabel?: string;
  today?: string;
  onDay?: (day: string | null) => void;
  marked?: Set<string>;
  /** How many filters in the popover are not at their default */
  activeFilters: number;
  filters: React.ReactNode;
}

export default function DeskFilterRow({ query = "", onQuery, placeholder = "Search", searchLabel, day, otherLabel = "All days", today, onDay, marked, activeFilters, filters }: DeskFilterRowProps) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const isToday = day === today;
  return (
    <Box sx={{ display: "flex", alignItems: "center", gap: 1, minWidth: 0, flexShrink: 1 }}>
      {onQuery && (
      <InputBase
        type="search"
        placeholder={placeholder}
        value={query}
        onChange={(e) => onQuery(e.target.value)}
        onKeyDown={(e) => e.key === "Escape" && onQuery("")}
        inputProps={{ "aria-label": searchLabel }}
        startAdornment={
          <InputAdornment position="start" sx={{ color: "text.secondary", mr: 0.75 }}>
            <Search size={16} aria-hidden />
          </InputAdornment>
        }
        endAdornment={
          query ? (
            <InputAdornment position="end">
              <IconButton size="small" onClick={() => onQuery("")} aria-label="Clear search" sx={{ mr: -0.5 }}>
                <X size={14} />
              </IconButton>
            </InputAdornment>
          ) : null
        }
        sx={{ flex: "1 1 220px", minWidth: 120, maxWidth: 280, height: 40, pl: 1.5, pr: 1, borderRadius: "12px", border: "1px solid", borderColor: "divider", backgroundColor: "background.paper", fontSize: "0.875rem", "&.Mui-focused": { borderColor: "text.primary" }, "& input::-webkit-search-cancel-button": { display: "none" } }}
      />
      )}
      {onDay && today && <>
        <DayPicker value={day ?? today} max={today} marked={marked} onChange={(d) => onDay(d)} label={day ? shortDay(day) : otherLabel} dot={isToday} />
        {!isToday && (
          <Button onClick={() => onDay(today)} aria-label="Show today" sx={{ height: 40, px: 1.25, borderRadius: "12px", color: "text.primary", fontWeight: 700, flexShrink: 0 }}>
            Today
          </Button>
        )}
      </>}
      <Button
        onClick={(e) => setAnchor(e.currentTarget)}
        aria-haspopup="dialog"
        aria-expanded={!!anchor}
        startIcon={<SlidersHorizontal size={16} />}
        sx={{ height: 40, px: 1.75, border: "1px solid", borderColor: anchor || activeFilters ? "text.primary" : "divider", borderRadius: "12px", backgroundColor: "background.paper", color: "text.primary", fontWeight: 700, flexShrink: 0, "&:hover": { backgroundColor: "action.hover" } }}
      >
        Filters{activeFilters ? ` · ${activeFilters}` : ""}
      </Button>
      <Popover
        open={!!anchor}
        anchorEl={anchor}
        onClose={() => setAnchor(null)}
        anchorOrigin={{ vertical: "bottom", horizontal: "right" }}
        transformOrigin={{ vertical: "top", horizontal: "right" }}
        slotProps={{ paper: { role: "dialog", "aria-label": "Filters", sx: { mt: 0.75, p: 1.5, borderRadius: "12px", minWidth: 220 } } }}
      >
        {filters}
      </Popover>
    </Box>
  );
}
