"use client";

// The intake filters. On a computer they sit in one row in the grey bar under the main nav: sources,
// the list filters, the review tabs, and a search field on the right. Under 1200px the list filters fold
// into one "Filters" button so the row never wraps. On a phone they stack at the top of the list.
// On phones "+ New story" switches to the always-mounted editor; on computers that editor is already visible.
// The state lives in the inbox page and DeskProvider; this only places it.
import React, { useState } from "react";
import { Box, CircularProgress, IconButton, InputAdornment, InputBase, Tooltip, useMediaQuery, useTheme } from "@mui/material";
import { ArrowLeft, Search, X } from "lucide-react";
import { IntakeItem } from "@/types/desk";
import { SOURCE_META } from "@/components/common/shared";
import { useDesk } from "@/providers/DeskProvider";
import InboxFilterBar from "./InboxFilterBar";
import DeskFilterRow from "@/components/common/DeskFilterRow";
import { countItems, InboxTab, SourceFilter } from "./InboxList";
import { pillSx, useChatColors } from "./chatTheme";
import { NewStoryButton } from "./NewStoryDialog";
import { useNow } from "@/hooks/useNow";
import { dayOf } from "@/lib/slug";
import { dayFilter, dayOfFilter, rangeLabel } from "@/lib/ist";

export interface InboxToolbarProps {
  items: IntakeItem[];
  tab: InboxTab;
  onTab: (tab: InboxTab) => void;
  source: SourceFilter;
  onSource: (source: SourceFilter) => void;
  query: string;
  onQuery: (query: string) => void;
}

const SOURCES: SourceFilter[] = ["all", "whatsapp", "outlook", "portal"];
const TABS: { key: InboxTab; label: string }[] = [
  { key: "review", label: "To review" },
  { key: "approved", label: "Approved" },
  { key: "rejected", label: "Rejected" },
  { key: "all", label: "All" },
];

function SourcePills({ source, onSource, short }: { source: SourceFilter; onSource: (s: SourceFilter) => void; short?: boolean }) {
  const c = useChatColors();
  return (
    <Box role="group" aria-label="Filter by source" sx={{ display: "flex", gap: 0.75, flexShrink: 0 }}>
      {SOURCES.map((s) => {
        const active = s === source;
        const meta = s === "all" ? null : SOURCE_META[s];
        return (
          <Box key={s} component="button" aria-pressed={active} onClick={() => onSource(s)} sx={pillSx(c, active)}>
            {meta && <meta.Icon size={13} color={active ? "currentColor" : meta.color} />}
            {meta ? meta.label : short ? "All" : "All sources"}
          </Box>
        );
      })}
    </Box>
  );
}

/** Each tab with the number of stories its list holds; no number until all of them are in */
function StatusTabs({ items, tab, onTab, source, query }: Pick<InboxToolbarProps, "items" | "tab" | "onTab" | "source" | "query">) {
  const c = useChatColors();
  const { historyLoading } = useDesk();
  return (
    <Box role="tablist" aria-label="Review status" sx={{ display: "flex", gap: 0.5, flexShrink: 0 }}>
      {TABS.map((t) => {
        const count = historyLoading ? null : countItems(items, t.key, source, query);
        const active = t.key === tab;
        return (
          <Box key={t.key} component="button" role="tab" aria-selected={active} onClick={() => onTab(t.key)} sx={pillSx(c, active)}>
            {t.label}
            {count === null ? <CircularProgress size={10} color="inherit" aria-label="Counting" /> : <Box component="span" sx={{ fontWeight: 500, opacity: 0.8, fontVariantNumeric: "tabular-nums" }}>
              {count}
            </Box>}
          </Box>
        );
      })}
    </Box>
  );
}

const Divider = () => <Box aria-hidden sx={{ width: "1px", height: 24, flexShrink: 0, mx: 0.75, backgroundColor: "divider" }} />;

/** Shared date picker plus story-kind and district filters. */
function OtherFilters() {
  const { filters, setFilters } = useDesk();
  const now = useNow(15000);
  const today = dayOf(new Date(now).toISOString());
  const activeFilters = (filters.kind !== "story" ? 1 : 0) + (filters.district ? 1 : 0);
  return (
    <DeskFilterRow
      day={dayOfFilter(filters, today)}
      today={today}
      otherLabel={rangeLabel(filters)}
      onDay={(day) => setFilters(dayFilter(day ?? today, today))}
      activeFilters={activeFilters}
      filters={
        <Box sx={{ display: "flex", flexDirection: "column", gap: 1 }}>
          <InboxFilterBar stacked />
          {activeFilters > 0 && (
            <Box component="button" onClick={() => setFilters({ range: "today", customFrom: "", customTo: "", district: null, kind: "story" })} sx={{ alignSelf: "flex-start", border: 0, background: "none", p: 0.5, fontFamily: "inherit", fontSize: "0.75rem", fontWeight: 600, color: "text.secondary", cursor: "pointer", textDecoration: "underline" }}>
              Clear filters
            </Box>
          )}
        </Box>
      }
    />
  );
}

/** Computers: one row under the main nav, in place of the page's description line */
export function InboxTopBar({ items, tab, onTab, source, onSource, query }: InboxToolbarProps) {
  const theme = useTheme();
  const roomy = useMediaQuery(theme.breakpoints.up("lg"), { noSsr: true });
  return (
    <Box
      role="toolbar"
      aria-label="Intake filters"
      sx={{ flexShrink: 0, display: "flex", alignItems: "center", gap: 1, minHeight: 60, px: 2, py: 1, borderBottom: "1px solid", borderColor: "divider", backgroundColor: "background.default" }}
    >
      {/* Sources and review tabs take a second line when the window is narrow, so no tab hides behind the filters */}
      <Box sx={{ flex: "1 1 auto", minWidth: 0, display: "flex", flexWrap: "wrap", alignItems: "center", gap: 0.75 }}>
        <SourcePills source={source} onSource={onSource} short={!roomy} />
        {roomy && <Divider />}
        <StatusTabs items={items} tab={tab} onTab={onTab} source={source} query={query} />
      </Box>
      <OtherFilters />
      {!roomy && <NewStoryButton />}
    </Box>
  );
}

/** Phones: the same controls stacked at the top of the list; search opens in place of the sources */
export function InboxStackedFilters({ items, tab, onTab, source, onSource, query, onQuery }: InboxToolbarProps) {
  const c = useChatColors();
  const [searchOpen, setSearchOpen] = useState(false);
  // A search with text in it stays open
  const searching = searchOpen || query !== "";
  const closeSearch = () => {
    onQuery("");
    setSearchOpen(false);
  };
  return (
    <Box sx={{ px: 1.5, pt: 1.5, pb: 1, display: "flex", flexDirection: "column", gap: 1 }}>
      <Box sx={{ display: "flex", alignItems: "center", gap: 0.75, minHeight: 36 }}>
        {searching ? (
          <InputBase
            autoFocus
            placeholder="Search name, slug, text…"
            value={query}
            onChange={(e) => onQuery(e.target.value)}
            onKeyDown={(e) => e.key === "Escape" && closeSearch()}
            inputProps={{ "aria-label": "Search intake" }}
            startAdornment={
              <InputAdornment position="start">
                <IconButton size="small" onClick={closeSearch} aria-label="Close search" sx={{ color: c.pillText }}>
                  <ArrowLeft size={16} />
                </IconButton>
              </InputAdornment>
            }
            sx={{ flex: 1, height: 36, pl: 0.5, pr: 1.5, borderRadius: "10px", backgroundColor: c.bar, fontSize: "0.8125rem" }}
          />
        ) : (
          <>
            <Box sx={{ flex: 1, minWidth: 0, overflowX: "auto", scrollbarWidth: "none" }}>
              <SourcePills source={source} onSource={onSource} />
            </Box>
            <Tooltip title="Search">
              <IconButton onClick={() => setSearchOpen(true)} aria-label="Search intake" sx={{ width: 36, height: 36, color: c.meta, "&:hover": { backgroundColor: c.bar } }}>
                <Search size={17} />
              </IconButton>
            </Tooltip>
          </>
        )}
      </Box>
      <Box sx={{ display: "flex", alignItems: "center", gap: 1, minWidth: 0 }}>
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <OtherFilters />
        </Box>
        <NewStoryButton compact />
      </Box>
      <Box sx={{ overflowX: "auto", scrollbarWidth: "none" }}>
        <StatusTabs items={items} tab={tab} onTab={onTab} source={source} query={query} />
      </Box>
    </Box>
  );
}

/** Computers: the search at the top of the chat list, under the source tabs, as in WhatsApp Web */
export function ListSearch({ query, onQuery }: Pick<InboxToolbarProps, "query" | "onQuery">) {
  const c = useChatColors();
  return (
    <Box sx={{ px: 1.5, py: 1 }}>
      <InputBase
        type="search"
        placeholder="Search name, slug, text"
        value={query}
        onChange={(e) => onQuery(e.target.value)}
        onKeyDown={(e) => e.key === "Escape" && onQuery("")}
        inputProps={{ "aria-label": "Search intake" }}
        startAdornment={
          <InputAdornment position="start" sx={{ color: c.meta, mr: 0.75 }}>
            <Search size={15} aria-hidden />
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
        sx={{ width: "100%", height: 36, pl: 1.5, pr: 1, borderRadius: "8px", backgroundColor: c.bar, fontSize: "0.8125rem", border: "1px solid transparent", "&.Mui-focused": { borderColor: "text.primary" }, "& input::-webkit-search-cancel-button": { display: "none" } }}
      />
    </Box>
  );
}
