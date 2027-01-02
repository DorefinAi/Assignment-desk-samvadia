"use client";

// Intake: reporter list, chronological chat and an always-mounted New story editor. Wide screens show all
// three; narrower screens switch one view at a time without unmounting the editor or losing its draft.
import React, { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Box, Typography, useMediaQuery, useTheme } from "@mui/material";
import { useDesk } from "@/providers/DeskProvider";
import { activeSenderKey, groupBySender, senderKey } from "@/components/inbox/senderGroups";
import InboxList, { InboxTab, SourceFilter, visibleGroups } from "@/components/inbox/InboxList";
import { InboxStackedFilters, InboxTopBar, ListSearch } from "@/components/inbox/InboxToolbar";
import SenderConversation from "@/components/inbox/SenderConversation";
import { NewStoryProvider } from "@/components/inbox/NewStoryDialog";
import NewStoryPanel from "@/components/inbox/NewStoryPanel";
import { EmptyState } from "@/components/common/shared";
import ChangedAfterApproval from "@/components/inbox/ChangedAfterApproval";
import PaneDivider from "@/components/inbox/PaneDivider";
import { liveAction, setLiveChat } from "@/lib/liveClient";
import { dayFilter, matchesFilters } from "@/lib/ist";
import { dayOf } from "@/lib/slug";

/** ?source=whatsapp|outlook|all from the overview's stat cards */
const linkedSource = (s: string | null): SourceFilter | null => {
  return s === "whatsapp" || s === "outlook" || s === "all" ? s : null;
};

// Every area is resizable (owner, 22 Dec 2026). Widths are remembered per browser and re-fitted whenever the
// window changes, so no area can be squeezed shut.
const LIST_KEY = "desk_intake_list_width";
const EDITOR_KEY = "desk_intake_editor_width";
const DEFAULT_LIST_WIDTH = 350;
const DEFAULT_EDITOR_WIDTH = 360;
const LIST_MIN = 240;
const EDITOR_MIN = 320;
const CHAT_MIN = 360;
const DIVIDER = 7;
const fit = (width: number, min: number, max: number) => Math.round(Math.max(min, Math.min(width, Math.max(min, max))));
const saved = (key: string, min: number, fallback: number) => {
  try {
    const value = Number(localStorage.getItem(key));
    return value >= min ? value : fallback;
  } catch {
    return fallback;
  }
};
const remember = (key: string, value: number | null) => {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, String(value));
  } catch { /* storage is optional */ }
};

type MobileView = "list" | "chat" | "new";

/** The links other pages open: read from the router, whose address is already the new one when this page first draws
 *  (window.location still is the page left, so a card's source or a reporter's name was lost). */
export default function InboxPage() {
  return (
    <Suspense>
      <LinkedInbox />
    </Suspense>
  );
}

function LinkedInbox() {
  const params = useSearchParams();
  const linkedItem = params.get("item"); // one story
  const linkedFrom = linkedSource(params.get("source"));
  return <Inbox linkedItem={linkedItem} linkedFrom={linkedFrom} linkedQuery={params.get("q") ?? ""} />;
}

function Inbox({ linkedItem, linkedFrom, linkedQuery }: { linkedItem: string | null; linkedFrom: SourceFilter | null; linkedQuery: string }) {
  const { items, readStory, filters, setFilters, announce } = useDesk();
  const theme = useTheme();
  const wide = useMediaQuery(theme.breakpoints.up("lg"), { noSsr: true });
  const twoPane = useMediaQuery(theme.breakpoints.up("md"), { noSsr: true });
  const [tab, setTab] = useState<InboxTab>(linkedItem || linkedFrom ? "all" : "review");
  const [source, setSource] = useState<SourceFilter>(linkedFrom ?? "all");
  const [query, setQuery] = useState(linkedQuery);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(linkedItem);
  const [mobileView, setMobileView] = useState<MobileView>(linkedItem ? "chat" : "list");
  const [incoming, setIncoming] = useState<{ id: string; n: number } | null>(null);
  const [listPref, setListPref] = useState(() => saved(LIST_KEY, LIST_MIN, DEFAULT_LIST_WIDTH));
  const [editorPref, setEditorPref] = useState(() => saved(EDITOR_KEY, EDITOR_MIN, DEFAULT_EDITOR_WIDTH));
  const [paneWidth, setPaneWidth] = useState(() => (typeof window === "undefined" ? 1280 : window.innerWidth));
  const panes = useRef<HTMLDivElement>(null);
  const [viewerPane, setViewerPane] = useState<HTMLDivElement | null>(null);

  const groups = useMemo(() => visibleGroups(items, tab, source, query), [items, tab, source, query]);
  const activeKey = activeSenderKey(items, selectedId, selectedKey);
  const selected = activeKey ? (groupBySender(items.filter((item) => senderKey(item) === activeKey && (source === "all" || item.source === source)))[0] ?? null) : null;

  // Nothing opens by itself: opening marks a story read, so an auto-opened newest story would clear its unread badge
  // before anyone saw it (owner, 30 Nov 2026). A linked ?item= opens through activeSenderKey once it has loaded.

  // A link to a story of another day (profile, log, FTP folders): the desk goes to that day, once. A story that is in the
  // list already, or will be when it has loaded, changes nothing.
  const looked = useRef<string | null>(null);
  useEffect(() => {
    if (!linkedItem || looked.current === linkedItem) return;
    looked.current = linkedItem;
    if (items.some((item) => item.id === linkedItem)) return;
    readStory(linkedItem).then(({ item }) => {
      if (matchesFilters(item, filters)) return;
      setFilters({ ...dayFilter(dayOf(item.listAt ?? item.receivedAt), dayOf(new Date().toISOString())), kind: item.kind ?? filters.kind, district: null });
    }).catch(() => { announce("That story could not be opened. It may have been merged into another one.", "error"); });
  }, [linkedItem, items, readStory, filters, setFilters, announce]);

  const openCreated = useCallback((id: string) => {
    setSelectedId(id);
    setMobileView("chat");
  }, []);
  /** An approved story its reporter changed: every filter off, so it is in the chat, and scrolled to */
  const openChanged = useCallback((id: string) => {
    setTab("all");
    setSource("all");
    setQuery("");
    openCreated(id);
    setTimeout(() => {
      // The chat's own scroll only: scrollIntoView would move the page under the top bar too
      const card = document.querySelector<HTMLElement>(`[data-story="${CSS.escape(id)}"]`);
      const chat = card?.closest<HTMLElement>("[data-chat-scroll]");
      if (card && chat) chat.scrollTop += card.getBoundingClientRect().top - chat.getBoundingClientRect().top - 16;
    }, 300);
  }, [openCreated]);
  const openNew = useCallback(() => setMobileView("new"), []);
  const addToNew = useCallback((id: string) => {
    setIncoming((last) => ({ id, n: (last?.n ?? 0) + 1 }));
    setMobileView("new");
  }, []);
  const select = (key: string) => {
    liveAction("open_chat");
    setSelectedKey(key);
    setSelectedId(groups.find((group) => group.key === key)?.latest.id ?? null);
    setMobileView("chat");
  };

  useEffect(() => {
    const element = panes.current;
    if (!element) return;
    setPaneWidth(element.clientWidth);
    const observer = new ResizeObserver(() => setPaneWidth(element.clientWidth));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  // The chat always keeps CHAT_MIN; the remembered widths are fitted into what is left.
  const dividers = wide ? DIVIDER * 2 : DIVIDER;
  const editorMax = paneWidth - dividers - CHAT_MIN - LIST_MIN;
  const editorWidth = wide ? fit(editorPref, EDITOR_MIN, editorMax) : 0;
  const listMax = paneWidth - dividers - CHAT_MIN - editorWidth;
  const listWidth = fit(listPref, LIST_MIN, listMax);
  const editorLimit = paneWidth - dividers - CHAT_MIN - listWidth;
  const setList = (width: number) => { setListPref(width); remember(LIST_KEY, width); };
  const setEditor = (width: number) => { setEditorPref(width); remember(EDITOR_KEY, width); };

  const search = (text: string) => {
    if (text.trim()) liveAction("search"); // that they searched, never what for
    setQuery(text);
  };
  const toolbarProps = { items, tab, onTab: setTab, source, onSource: setSource, query, onQuery: search };
  const chatVisible = wide || (twoPane && mobileView !== "new") || mobileView === "chat";
  const editorVisible = wide || mobileView === "new";

  // The chat on screen, for the others on the desk
  const liveChat = chatVisible && selected ? selected.key : null;
  const liveNewest = chatVisible && selected ? selected.latest.id : null;
  useEffect(() => {
    setLiveChat(liveChat, liveNewest);
    return () => setLiveChat(null, null);
  }, [liveChat, liveNewest]);

  return (
    <NewStoryProvider onOpen={openNew} onAdd={addToNew}>
      <Box sx={{ position: "absolute", inset: 0, display: "flex", flexDirection: "column", minHeight: 0, overflow: "hidden" }}>
        <Box sx={{ display: { xs: "none", md: "block" }, flexShrink: 0 }}><InboxTopBar {...toolbarProps} /></Box>
        <ChangedAfterApproval items={items} onOpen={openChanged} />
        <Box
          ref={panes}
          sx={{
            display: "grid",
            gridTemplateColumns: twoPane
              ? wide ? `${listWidth}px ${DIVIDER}px minmax(0, 1fr) ${DIVIDER}px ${editorWidth}px` : `${listWidth}px ${DIVIDER}px minmax(0, 1fr)`
              : "minmax(0, 1fr)",
            gridTemplateRows: "minmax(0, 1fr)",
            flex: 1,
            minHeight: 0,
            overflow: "hidden",
            "& > *": { minWidth: 0, minHeight: 0 },
          }}
        >
          <Box data-live-region="chat-list" sx={{ gridColumn: 1, gridRow: 1, display: twoPane || mobileView === "list" ? "block" : "none", height: "100%" }}>
            <InboxList items={items} tab={tab} source={source} query={query} selectedKey={activeKey} onSelect={select} header={!twoPane ? <><InboxStackedFilters {...toolbarProps} /><ListSearch query={query} onQuery={search} /></> : <ListSearch query={query} onQuery={search} />} />
          </Box>
          {twoPane && (
            <Box sx={{ gridColumn: 2, gridRow: 1, display: "grid" }}>
              <PaneDivider label="Resize reporter list" value={listWidth} min={LIST_MIN} max={Math.max(LIST_MIN, listMax)} onChange={setList} onReset={() => { setListPref(DEFAULT_LIST_WIDTH); remember(LIST_KEY, null); }} />
            </Box>
          )}
          <Box ref={setViewerPane} data-live-region="chat" sx={{ gridColumn: twoPane ? 3 : 1, gridRow: 1, display: chatVisible ? "block" : "none", height: "100%" }}>
            {selected ? <SenderConversation group={selected} visible={chatVisible} viewerContainer={viewerPane} highlight={query} onBack={!twoPane ? () => setMobileView("list") : undefined} /> : <EmptyState title="Choose a reporter" hint="Their WhatsApp messages and emails appear together here." />}
          </Box>
          {wide && (
            <Box sx={{ gridColumn: 4, gridRow: 1, display: "grid" }}>
              <PaneDivider invert label="Resize New story" value={editorWidth} min={EDITOR_MIN} max={Math.max(EDITOR_MIN, editorLimit)} onChange={setEditor} onReset={() => { setEditorPref(DEFAULT_EDITOR_WIDTH); remember(EDITOR_KEY, null); }} />
            </Box>
          )}
          <Box data-live-region="new-story" sx={{ gridColumn: wide ? 5 : twoPane ? 3 : 1, gridRow: 1, display: editorVisible ? "block" : "none", height: "100%" }}>
            <NewStoryPanel incoming={incoming} onCreated={openCreated} onBack={!wide ? () => setMobileView(twoPane ? "chat" : "list") : undefined} backLabel={twoPane && !wide ? "Back to messages" : "Back to reporters"} />
          </Box>
        </Box>
        {!twoPane && mobileView === "list" && (
          <Typography sx={{ position: "absolute", width: 1, height: 1, overflow: "hidden", clip: "rect(0 0 0 0)" }}>Choose a reporter to open the chat, or New story to open the editor.</Typography>
        )}
      </Box>
    </NewStoryProvider>
  );
}
