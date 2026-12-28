"use client";

// The chat list: one row per sender per channel (all their stories), newest first. Its filters live in InboxToolbar: in the
// bar above on a computer, passed in as `header` on a phone. A story with messages this user hasn't read
// shows WhatsApp's green count; right-click (or the menu key / Shift+F10) on a row opens a small menu for it.
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Box, Button, ListItemIcon, ListItemText, Menu, MenuItem, Snackbar, Tooltip, Typography } from "@mui/material";
import { CircleAlert, Copy, ExternalLink, Mail, MailOpen } from "lucide-react";
import { IntakeItem, Source } from "@/types/desk";
import { useNow } from "@/hooks/useNow";
import { EmptyState, SOURCE_META, timeAgo } from "@/components/common/shared";
import { useDesk } from "@/providers/DeskProvider";
import ChatAvatar from "./ChatAvatar";
import { groupBySender, SenderGroup } from "./senderGroups";
import { FootageMark } from "./footageMeta";
import { KIND_LABEL } from "./StoryMeta";
import { rangeLabel } from "@/lib/ist";
import { searchFor, SearchText, searchText } from "@/lib/deskSearch";
import { ChatColors, useChatColors } from "./chatTheme";

export type InboxTab = "review" | "approved" | "rejected" | "all";
export type SourceFilter = Source | "all";

export const TAB_MATCH: Record<InboxTab, (item: IntakeItem) => boolean> = {
  review: (i) => i.stage === "new",
  approved: (i) => i.stage === "filing" || i.stage === "filed" || i.stage === "published",
  rejected: (i) => i.stage === "rejected",
  all: () => true,
};

/** Each story's searched text, kept while the story is unchanged: made once, not on every letter typed */
const texts = new WeakMap<IntakeItem, SearchText>();
const textOf = (i: IntakeItem): SearchText => {
  let text = texts.get(i);
  if (!text) texts.set(i, text = searchText([i.draft.headline, i.rawText, i.sender.name, i.reporterName, i.sender.contact, i.chat, i.subject, i.draft.slug]));
  return text;
};
/** Whether the list shows this story under that tab, source and search */
const shows = (tab: InboxTab, source: SourceFilter, query: string) => {
  const found = query.trim() ? searchFor(query) : null; // Hindi or English, either finds the other
  return (i: IntakeItem) => TAB_MATCH[tab](i) && (source === "all" || i.source === source)
    && (!found || found(textOf(i)));
};
/** The number on a tab: exactly what its list holds with the filters as they are */
export const countItems = (items: IntakeItem[], tab: InboxTab, source: SourceFilter, query: string) => items.filter(shows(tab, source, query)).length;

/** The rows the list shows, in its order (newest first). The page uses it to pick the next story. */
export function visibleItems(items: IntakeItem[], tab: InboxTab, source: SourceFilter, query: string) {
  return items
    .filter(shows(tab, source, query))
    // By the list's time: a merge target sits where its newest piece arrived (list_at)
    .sort((a, b) => new Date(b.listAt || b.receivedAt).getTime() - new Date(a.listAt || a.receivedAt).getTime());
}

/** The list's rows: one per saved reporter, or per unknown contact and channel. Channel metadata comes
 * from every loaded story so filtering to Outlook never hides a reporter's WhatsApp icon. */
export function visibleGroups(items: IntakeItem[], tab: InboxTab, source: SourceFilter, query: string) {
  const channels = new Map(groupBySender(items).map((group) => [group.key, group.sources]));
  return groupBySender(visibleItems(items, tab, source, query)).map((group) => ({
    ...group,
    sources: channels.get(group.key) ?? group.sources,
  }));
}

/** The inbox link that opens on one story (the page reads ?item=) */
export const storyHref = (id: string) => `/inbox?item=${encodeURIComponent(id)}`;

interface InboxListProps {
  items: IntakeItem[];
  tab: InboxTab;
  source: SourceFilter;
  query: string;
  /** The open sender (a SenderGroup key) */
  selectedKey: string | null;
  onSelect: (key: string) => void;
  /** The filters, stacked on top of the list (phones) */
  header?: React.ReactNode;
}

/** "Received" time the way a chat list shows it: clock time today, "x min ago" in the first hour. */
function stamp(iso: string, now: number) {
  const mins = (now - new Date(iso).getTime()) / 60000;
  if (mins < 60) return timeAgo(iso, now);
  const d = new Date(iso);
  return d.toDateString() === new Date(now).toDateString()
    ? d.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", hour12: false })
    : d.toLocaleDateString("en-IN", { day: "2-digit", month: "short" });
}

/** WhatsApp's unread green; the count on it is white and bold, as in the chat app */
const UNREAD_BADGE = "#25d366";
const srOnly = { position: "absolute", width: "1px", height: "1px", overflow: "hidden", clip: "rect(0 0 0 0)", whiteSpace: "nowrap" } as const;

interface RowProps {
  group: SenderGroup;
  active: boolean;
  /** The row's time, already formatted, so the row only redraws when the text changes */
  time: string;
  c: ChatColors;
  onSelect: (id: string) => void;
  onMenu: (id: string, top: number, left: number) => void;
}

// Memoized: opening the menu or showing the toast redraws the list, not every row in it
const Row = React.memo(function Row({ group, active, time, c, onSelect, onMenu }: RowProps) {
  const item = group.latest;
  const unread = group.unread;
  const portalSource = item.source === "portal";
  /** When the menu last opened from the keyboard: the browser's own contextmenu event that follows is skipped */
  const keyOpenedAt = useRef(0);
  const atRow = (el: HTMLElement) => {
    const r = el.getBoundingClientRect();
    onMenu(group.key, r.top + r.height / 2, r.left + 56);
  };
  return (
    <Box
      component="button"
      onClick={() => onSelect(group.key)}
      onContextMenu={(e: React.MouseEvent<HTMLElement>) => {
        e.preventDefault();
        if (Date.now() - keyOpenedAt.current < 400) return;
        // A keyboard-made contextmenu event (no pointer) has no useful position: use the row's
        if (e.clientX === 0 && e.clientY === 0) atRow(e.currentTarget);
        else onMenu(group.key, e.clientY, e.clientX);
      }}
      onKeyDown={(e: React.KeyboardEvent<HTMLElement>) => {
        if (e.key === "ContextMenu" || (e.shiftKey && e.key === "F10")) {
          e.preventDefault();
          keyOpenedAt.current = Date.now();
          atRow(e.currentTarget);
        }
      }}
      aria-current={active ? "true" : undefined}
      // Row sizes follow whatsapp-web-ui: 72px rows, 50px avatars, a full-width line between rows
      sx={{
        display: "flex",
        alignItems: "center",
        gap: 1.25,
        width: "100%",
        minHeight: 72,
        textAlign: "left",
        px: 2,
        py: 1.25,
        border: 0,
        borderBottom: "1px solid",
        borderColor: c.line,
        background: portalSource
          ? active
            ? "linear-gradient(100deg, rgba(139,92,246,.16), rgba(196,181,253,.06))"
            : "linear-gradient(100deg, rgba(139,92,246,.09), rgba(196,181,253,.025))"
          : active ? c.listSelected : "transparent",
        boxShadow: portalSource ? "inset 3px 0 12px rgba(139,92,246,.22)" : "none",
        fontFamily: "inherit",
        color: "text.primary",
        cursor: "pointer",
        "&:hover": portalSource
          ? { background: "linear-gradient(100deg, rgba(139,92,246,.18), rgba(196,181,253,.08))", boxShadow: "inset 3px 0 16px rgba(139,92,246,.3)" }
          : { backgroundColor: active ? c.listSelected : c.listHover },
        "&:focus-visible": { outline: "2px solid", outlineColor: "primary.main", outlineOffset: "-2px" },
      }}
    >
      <ChatAvatar item={item} size={50} />
      <Box sx={{ minWidth: 0, flex: 1 }}>
        <Box sx={{ display: "flex", alignItems: "center", gap: 1, mb: 0.25 }}>
          <Typography sx={{ fontSize: "1rem", fontWeight: unread ? 700 : 400, flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
            {item.sender.name}
          </Typography>
          {/* An unknown sender: one red mark, the rest on hover (owner, 28 Dec 2026). The picture shows WhatsApp or Outlook */}
          {item.reporterId ? <Box component="span" sx={{ display: "inline-flex", alignItems: "center", gap: 0.375, flexShrink: 0 }}>
            {group.sources.map((source) => {
              const meta = SOURCE_META[source];
              return <Box component="span" key={source} title={meta.label} sx={{ display: "inline-flex", color: meta.color }}><meta.Icon size={14} color={meta.color} /></Box>;
            })}
          </Box> : (
            <Tooltip title={`Unknown sender · ${group.sources.map((source) => SOURCE_META[source].label).join(", ")}`}>
              <Box component="span" role="img" aria-label="Unknown sender" sx={{ display: "inline-flex", flexShrink: 0, color: "error.main" }}><CircleAlert size={15} aria-hidden /></Box>
            </Tooltip>
          )}
          <Typography sx={{ fontSize: "0.7rem", color: unread ? c.unread : c.meta, fontWeight: unread ? 600 : 400, flexShrink: 0 }}>{time}</Typography>
        </Box>
        <Box sx={{ display: "flex", alignItems: "center", gap: 1, minHeight: 20 }}>
          <Typography sx={{ fontSize: "0.85rem", color: c.meta, flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
            {group.items.length > 1 && (
              <Box component="span" sx={{ fontWeight: 600, color: "text.primary", mr: 0.5 }}>
                {group.items.length} stories ·
              </Box>
            )}
            {item.draft.headline}
          </Typography>
          <FootageMark footage={item.footage} />
          {unread > 0 && (
            <Box component="span" sx={{ minWidth: 20, height: 20, px: 0.75, borderRadius: "10px", display: "inline-grid", placeItems: "center", flexShrink: 0, backgroundColor: UNREAD_BADGE, color: "#fff", fontSize: "0.75rem", fontWeight: 700, lineHeight: 1, fontVariantNumeric: "tabular-nums" }}>
              {unread > 99 ? "99+" : unread}
              <Box component="span" sx={srOnly}>
                {" "}
                unread {unread === 1 ? "message" : "messages"}
              </Box>
            </Box>
          )}
        </Box>
      </Box>
    </Box>
  );
});

interface MenuAt {
  id: string;
  top: number;
  left: number;
}

export default function InboxList({ items, tab, source, query, selectedKey, onSelect, header }: InboxListProps) {
  const c = useChatColors();
  const now = useNow(30000);
  const { filters, setFilters, markRead, markUnread, historyLoading, historyProblem, listError } = useDesk();
  const { districts } = useDesk();
  // The day picked is not a filter: Clear filters keeps it (owner, 26 Dec 2026)
  const filtered = filters.kind !== "story" || !!filters.district;
  /** The filters in words, for a list they left empty */
  const using = [source !== "all" && SOURCE_META[source].label, filters.kind !== "story" && KIND_LABEL[filters.kind], filters.district && (districts.find((d) => d.code === filters.district)?.name ?? filters.district), filters.range !== "today" && rangeLabel(filters)].filter(Boolean).join(", ");
  const [menu, setMenu] = useState<MenuAt | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const q = query.trim().toLowerCase();
  const visible = useMemo(() => visibleGroups(items, tab, source, query), [items, tab, source, query]);

  // The page's select changes every render; rows get one stable callback that always calls the latest
  const selectRef = useRef(onSelect);
  useEffect(() => {
    selectRef.current = onSelect;
  }, [onSelect]);
  const selectRow = useCallback((id: string) => selectRef.current(id), []);
  const openMenu = useCallback((id: string, top: number, left: number) => setMenu({ id, top, left }), []);

  // The story as it is now, not as it was when the menu opened (a reload may have changed its count)
  const menuGroup = menu ? (visible.find((g) => g.key === menu.id) ?? null) : null;
  const menuItem = menuGroup?.latest ?? null;
  const menuUnread = (menuGroup?.unread ?? 0) > 0;
  const closeMenu = () => setMenu(null);
  const toggleRead = () => {
    if (menuGroup) {
      if (menuUnread) {
        for (const i of menuGroup.items) if ((i.unreadCount ?? 0) > 0) markRead(i.id);
      } else markUnread(menuGroup.latest.id);
    }
    closeMenu();
  };
  const copySlug = () => {
    const slug = menuItem?.draft.slug;
    closeMenu();
    if (!slug) return;
    navigator.clipboard?.writeText(slug).then(
      () => setToast("Copied"),
      () => setToast("Couldn't copy the slug")
    );
  };
  const openInTab = () => {
    if (menuItem) window.open(storyHref(menuItem.id), "_blank", "noopener");
    closeMenu();
  };

  return (
    <Box sx={{ display: "flex", flexDirection: "column", minHeight: 0, height: "100%", backgroundColor: c.list }}>
      {header}

      <Box sx={{ flex: 1, minHeight: 0, overflowY: "auto" }}>
        {visible.length === 0 && listError && items.length === 0 ? (
          <EmptyState title="Messages could not be loaded" hint={listError} />
        ) : visible.length === 0 && historyLoading ? (
          <EmptyState title="Loading messages…" hint="News for the selected date is arriving from Samvadia." />
        ) : visible.length === 0 && (
          <EmptyState
            title={q ? (using ? "Nothing matches that search with these filters" : "Nothing matches that search") : filtered || using ? "Nothing matches these filters" : tab === "review" ? "All caught up" : "No news for this date"}
            hint={q ? (using ? `Filters on: ${using}. Clear them, or try the sender's name.` : "Try the sender's name or a word from the message.") : filtered || using ? `Filters on: ${using}. Clear them to see more.` : tab === "review" ? "New WhatsApp messages and emails show up here." : "Stories move here once they are reviewed."}
            action={
              filtered ? (
                <Button variant="outlined" onClick={() => setFilters({ kind: "story", district: null })} sx={{ borderColor: "divider", color: "text.primary" }}>
                  Clear filters
                </Button>
              ) : undefined
            }
          />
        )}
        {visible.map((group) => (
          <Row key={group.key} group={group} active={group.key === selectedKey} time={stamp(group.latest.receivedAt, now)} c={c} onSelect={selectRow} onMenu={openMenu} />
        ))}
        {historyLoading && visible.length > 0 && (
          <Box role="status" sx={{ px: 2, py: 1.5, textAlign: "center", color: "text.secondary", fontSize: "0.8125rem" }}>
            Loading messages for this date…
          </Box>
        )}
        {historyProblem && !historyLoading && (
          <Box role="status" sx={{ px: 2, py: 1.5, textAlign: "center", color: "warning.main", fontSize: "0.8125rem" }}>
            {historyProblem === "failed" ? "Older messages could not be loaded, so this list is not complete. Trying again by itself." : "Too many messages to show them all. Pick a shorter date range to see the older ones."}
          </Box>
        )}
      </Box>

      <Menu
        open={!!menuItem}
        onClose={closeMenu}
        // A right-click outside the open menu closes it, rather than showing the browser's own menu over it
        onContextMenu={(e) => {
          e.preventDefault();
          closeMenu();
        }}
        anchorReference="anchorPosition"
        anchorPosition={menu ? { top: menu.top, left: menu.left } : undefined}
        slotProps={{ paper: { sx: { minWidth: 200, borderRadius: "8px" } }, list: { dense: true, "aria-label": menuItem ? `Story from ${menuItem.sender.name}` : undefined } }}
      >
        <MenuItem onClick={toggleRead}>
          <ListItemIcon>{menuUnread ? <MailOpen size={16} /> : <Mail size={16} />}</ListItemIcon>
          <ListItemText>{menuUnread ? "Mark as read" : "Mark as unread"}</ListItemText>
        </MenuItem>
        {menuItem?.draft.slug && (
          <MenuItem onClick={copySlug}>
            <ListItemIcon>
              <Copy size={16} />
            </ListItemIcon>
            <ListItemText>Copy slug</ListItemText>
          </MenuItem>
        )}
        <MenuItem onClick={openInTab}>
          <ListItemIcon>
            <ExternalLink size={16} />
          </ListItemIcon>
          <ListItemText>Open in new tab</ListItemText>
        </MenuItem>
      </Menu>
      <Snackbar open={!!toast} autoHideDuration={1500} onClose={() => setToast(null)} message={toast} anchorOrigin={{ vertical: "bottom", horizontal: "left" }} />
    </Box>
  );
}
