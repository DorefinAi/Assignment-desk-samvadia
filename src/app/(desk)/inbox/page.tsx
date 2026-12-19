"use client";

import React, { useEffect, useRef, useState } from "react";
import { Box, useMediaQuery, useTheme } from "@mui/material";
import { useDesk } from "@/providers/DeskProvider";
import { EmptyState } from "@/components/common/shared";
import InboxList, { InboxTab, SourceFilter } from "@/components/inbox/InboxList";
import SenderConversation from "@/components/inbox/SenderConversation";
import { groupBySender, senderKey } from "@/components/inbox/senderGroups";
import PaneDivider from "@/components/inbox/PaneDivider";
import { InboxStackedFilters, InboxTopBar, ListSearch } from "@/components/inbox/InboxToolbar";
import { NewStoryProvider } from "@/components/inbox/NewStoryDialog";

const param = (name: string) => (typeof window === "undefined" ? null : new URLSearchParams(window.location.search).get(name));
/** ?item=<id> deep link from the overview */
const linkedItem = () => param("item");
/** ?q=<text> from the overview's reporter list */
const linkedQuery = () => param("q") ?? "";
/** ?source=whatsapp|outlook|all from the overview's stat cards */
const linkedSource = (): SourceFilter | null => {
  const s = param("source");
  return s === "whatsapp" || s === "outlook" || s === "all" ? s : null;
};

const LIST_WIDTH_KEY = "desk_intake_list_width";
const LIST_DEFAULT = 340;
const LIST_MIN = 260;
/** The open message or story keeps at least this much room */
const DETAIL_MIN = 420;

export default function InboxPage() {
  const { items } = useDesk();
  const theme = useTheme();
  const twoPane = useMediaQuery(theme.breakpoints.up("md"), { noSsr: true });

  const [tab, setTab] = useState<InboxTab>(() => (linkedItem() || linkedSource() ? "all" : "review"));
  const [source, setSource] = useState<SourceFilter>(() => linkedSource() ?? "all");
  const [query, setQuery] = useState(linkedQuery);
  // Only a story the desk clicks (or a linked ?item=) is open. Nothing opens by itself: opening marks a story read,
  // so an auto-opened newest story would clear its unread badge before anyone saw it (owner, 30 Nov 2026).
  // The open sender's chat; a linked ?item= opens its sender once the list has it
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [linked, setLinked] = useState<string | null>(linkedItem);
  const [showDetail, setShowDetail] = useState(() => !!linkedItem());
  // "Edit story" swaps the chat for that story's editor
  const [editingId, setEditingId] = useState<string | null>(null);
  useEffect(() => {
    if (!linked) return;
    const item = items.find((i) => i.id === linked);
    if (!item) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- open the linked story's sender once it has loaded
    setSelectedKey(senderKey(item));
    setLinked(null);
  }, [linked, items]);

  // The chat list is as wide as the desk last dragged it
  const [listWidth, setListWidth] = useState(LIST_DEFAULT);
  const [room, setRoom] = useState(0);
  const panes = useRef<HTMLDivElement>(null);
  useEffect(() => {
    try {
      const saved = Number(localStorage.getItem(LIST_WIDTH_KEY));
      // eslint-disable-next-line react-hooks/set-state-in-effect -- restore the saved list width after hydration
      if (saved >= LIST_MIN) setListWidth(saved);
    } catch {
      // Storage blocked; keep the default width
    }
  }, []);
  useEffect(() => {
    const el = panes.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => setRoom(entry.contentRect.width));
    observer.observe(el);
    return () => observer.disconnect();
  }, [twoPane]);
  const listMax = Math.max(LIST_MIN, room - DETAIL_MIN);
  const shownWidth = Math.min(listWidth, listMax);
  const resizeList = (width: number) => {
    setListWidth(width);
    try {
      localStorage.setItem(LIST_WIDTH_KEY, String(width));
    } catch {
      // Storage blocked; the width lasts for this visit only
    }
  };

  // Every story from the open sender on that channel, whatever its review state, so a decided story stays in the chat
  const selected = selectedKey ? (groupBySender(items.filter((i) => senderKey(i) === selectedKey))[0] ?? null) : null;

  const select = (key: string) => {
    setSelectedKey(key);
    setEditingId(null);
    setShowDetail(true);
  };

  // New story: open the story just made, as a ?item= link does (it is in the list already)
  const openCreated = (id: string) => {
    setLinked(id);
    setEditingId(null);
    setShowDetail(true);
  };

  // One row of filters above both panes on a computer; stacked on top of the list on a phone
  const filterProps = { items, tab, onTab: setTab, source, onSource: setSource, query, onQuery: setQuery };
  const list = <InboxList items={items} tab={tab} source={source} query={query} selectedKey={selectedKey} onSelect={select} header={twoPane ? <ListSearch query={query} onQuery={setQuery} /> : <InboxStackedFilters {...filterProps} />} />;
  const detail = selected ? (
    <SenderConversation key={selected.key} group={selected} onBack={twoPane ? undefined : () => setShowDetail(false)} editingId={editingId} onEditing={setEditingId} highlight={query} />
  ) : (
    <Box sx={{ height: "100%", display: "grid", placeItems: "center" }}>
      <EmptyState title="Pick a chat" hint="Choose a reporter's WhatsApp or email on the left to see all their stories." />
    </Box>
  );

  return (
    // The New story dialog sits here, above both toolbars: crossing the md breakpoint swaps the toolbar, never the dialog
    <NewStoryProvider onCreated={openCreated}>
    {/* overflow hidden: the list's and chat's own scrollers do the scrolling. Without it the hidden screen-reader labels
        (unread counts) stretched the desk area below the screen, and a scroll showed an empty grey page (3 Dec 2026) */}
    <Box sx={{ position: "absolute", inset: 0, display: "flex", flexDirection: "column", minHeight: 0, overflow: "hidden" }}>
      {twoPane && <InboxTopBar {...filterProps} />}
      {twoPane ? (
        <Box ref={panes} sx={{ flex: 1, minHeight: 0, display: "grid", gridTemplateColumns: `${shownWidth}px 7px minmax(0, 1fr)` }}>
          <Box sx={{ minHeight: 0, minWidth: 0 }}>{list}</Box>
          <PaneDivider value={shownWidth} min={LIST_MIN} max={listMax} onChange={resizeList} onReset={() => resizeList(LIST_DEFAULT)} />
          <Box sx={{ minHeight: 0, minWidth: 0 }}>{detail}</Box>
        </Box>
      ) : (
        <Box sx={{ flex: 1, minHeight: 0, backgroundColor: showDetail && selected ? "background.default" : "background.paper" }}>{showDetail && selected ? detail : list}</Box>
      )}
    </Box>
    </NewStoryProvider>
  );
}
