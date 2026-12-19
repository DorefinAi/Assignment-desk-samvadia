"use client";

// One sender's chat, WhatsApp style: every story from them (on one channel) in one scroll, oldest at the top,
// opening at the newest. Each story carries its own decision row (StoryBlock). A search box above the messages
// marks matches and steps through them. "Edit story" swaps the chat for that story's editor.
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Badge, Box, Button, CircularProgress, IconButton, ListItemIcon, ListItemText, Menu, MenuItem, Popover, Tooltip, Typography } from "@mui/material";
import { ArrowLeft, CheckSquare, Layers, ListChecks, MapPin, Sparkles, Square, X } from "lucide-react";
import { useDesk } from "@/providers/DeskProvider";
import { useCan } from "@/hooks/useCan";
import { SOURCE_META } from "@/components/common/shared";
import FolderDialog from "@/components/ftp/FolderDialog";
import AiPanel from "./AiPanel";
import ChatAvatar from "./ChatAvatar";
import StoryEditor from "./StoryEditor";
import StoryBlock from "./StoryBlock";
import { SenderGroup } from "./senderGroups";
import { StorySelect } from "./StoryBlock";
import { IntakeItem, mergeBlock } from "@/types/desk";
import { MERGE_MAX } from "@/lib/apiItems";
import { buildTimeline, dayLabel, plural } from "./threadModel";
import NewsroomReply from "./NewsroomReply";
import { useChatColors } from "./chatTheme";

/** How long the merge bar waits after the last tick before telling screen readers the count */
const ANNOUNCE_AFTER_MS = 700;

interface Props {
  group: SenderGroup;
  onBack?: () => void;
  editingId: string | null;
  onEditing: (id: string | null) => void;
  /** The intake search, marked in the messages */
  highlight?: string;
}

export default function SenderConversation({ group, onBack, editingId, onEditing, highlight = "" }: Props) {
  const desk = useDesk();
  const c = useChatColors();
  const canReview = useCan("intake.review");
  const canSeeFtp = useCan("ftp.view");
  const canRename = useCan("ftp.rename");
  const [pane, setPane] = useState<HTMLElement | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const query = highlight;
  const [renaming, setRenaming] = useState(false);
  const [aiAnchor, setAiAnchor] = useState<HTMLElement | null>(null);
  // Merge (module B): the desk ticks whole stories of this sender and merges them into one. The selection belongs to
  // this chat; opening another sender starts with none.
  const [selection, setSelection] = useState<{ key: string; ids: string[] } | null>(null);
  const [merging, setMerging] = useState(false);
  // Merge results show as the desk notice (the provider sets it), so they outlast this chat (review R6)
  const selectButton = useRef<HTMLButtonElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  /** After the merge bar closes or a merge ends, focus goes somewhere sensible instead of to the page (review R5):
   *  what `find` gives, else the Select button, else the chat's heading (review F6). Two frames later, so the bar
   *  is gone and the merged card is drawn; both frames are cancelled if the chat closes first. */
  const frames = useRef<number[]>([]);
  useEffect(() => () => frames.current.forEach(cancelAnimationFrame), []);
  const focusLater = (find: () => HTMLElement | null | undefined) => {
    const outer = requestAnimationFrame(() => {
      const inner = requestAnimationFrame(() => {
        frames.current = [];
        const live = (el: HTMLElement | null | undefined) => (el?.isConnected ? el : null);
        (live(find()) ?? live(selectButton.current) ?? live(heading.current))?.focus();
      });
      frames.current.push(inner);
    });
    frames.current.push(outer);
  };

  const latest = group.latest;
  const stories = useMemo(() => [...group.items].reverse(), [group.items]);
  // The first story of each day gets the date label and the reporter's picture
  const firstOfDay = useMemo(() => {
    const out = new Map<string, string>();
    let last = "";
    for (const i of stories) {
      const d = new Date(i.receivedAt).toDateString();
      if (d !== last) out.set(i.id, dayLabel(i.receivedAt));
      last = d;
    }
    return out;
  }, [stories]);
  // The wall: story cards with the newsroom's replies standing between them, in time order (date tags from here)
  const timeline = useMemo(() => buildTimeline(stories), [stories]);
  const editing = editingId ?(group.items.find((i) => i.id === editingId) ?? null) : null;
  const email = latest.source === "outlook";
  const contact = latest.sender.contact;

  const selecting = !editing && selection?.key === group.key;
  // Ticked stories still in this chat, in time order (a merged or vanished one drops out by itself)
  const picked = useMemo(() => (selecting ? stories.filter((i) => selection.ids.includes(i.id)) : []), [selecting, selection, stories]);
  const blocked = picked.map((i) => ({ item: i, why: mergeBlock(i) })).find((b) => b.why);
  const tooMany = picked.length > MERGE_MAX;
  const mergeHint = blocked
    ? `“${blocked.item.draft.slug || blocked.item.draft.headline || "A story"}” ${blocked.why}. Untick it to merge the rest.`
    : tooMany
      ? `At most ${MERGE_MAX} stories can be merged at once. Untick ${picked.length - MERGE_MAX}.`
      : picked.length < 2
      ? "Tick the messages that make one story, then Merge."
      : `The earliest story is kept; the texts join in time order and all files come along.`;
  const canMerge = picked.length >= 2 && !tooMany && !blocked && !merging;
  const tickedText = picked.length === 0 ? "No stories ticked" : `${plural(picked.length, "story", "stories")} ticked`;
  // The live region's text follows the bar a moment after the last tick
  const [announced, setAnnounced] = useState("");
  const summary = selecting ? `${tickedText}. ${blocked || tooMany ? mergeHint : picked.length >= 2 ? `Merge ${picked.length} stories is ready.` : ""}`.trim() : "";
  useEffect(() => {
    const t = setTimeout(() => setAnnounced(summary), ANNOUNCE_AFTER_MS);
    return () => clearTimeout(t);
  }, [summary]);
  // Selecting only helps with two or more stories, and only for people who decide stories
  const canSelect = canReview && !editing && group.items.length >= 2;

  const toggle = useCallback(
    (id: string) =>
      setSelection((s) => {
        // A tick that lands after the selection closed (Done, Cancel, Edit story, a merge) changes nothing (review F2)
        if (s?.key !== group.key) return s;
        return { key: group.key, ids: s.ids.includes(id) ? s.ids.filter((x) => x !== id) : [...s.ids, id] };
      }),
    [group.key]
  );
  // Right-click on a card (owner, 19 Dec 2026): a small menu that starts Select with that card ticked, or ticks and
  // unticks it while selecting. Text highlighted, a link, a video or a field keeps the browser's own menu (Copy).
  const [cardMenu, setCardMenu] = useState<{ id: string; x: number; y: number } | null>(null);
  const onCardContextMenu = (id: string) => (e: React.MouseEvent) => {
    if (!canSelect) return;
    const target = e.target as HTMLElement;
    if (target.closest("a, video, audio, input, textarea, select, [contenteditable=true]")) return;
    if ((window.getSelection()?.toString() ?? "").trim()) return;
    e.preventDefault();
    setCardMenu({ id, x: e.clientX, y: e.clientY });
  };
  const menuTicked = !!cardMenu && selecting && selection.ids.includes(cardMenu.id);
  const onMenuSelect = () => {
    if (!cardMenu) return;
    if (selecting) toggle(cardMenu.id);
    else setSelection({ key: group.key, ids: [cardMenu.id] });
    setCardMenu(null);
  };

  // One stable tick object per story, so its messages only redraw when that story's tick changes
  const selects = useMemo(() => {
    if (!selecting) return null;
    const out = new Map<string, StorySelect>();
    stories.forEach((i: IntakeItem) =>
      out.set(i.id, { checked: selection.ids.includes(i.id), onToggle: () => toggle(i.id), label: `Select story ${i.draft.slug || i.draft.headline || ""} for merging`.replace(/\s+/g, " ") })
    );
    return out;
  }, [selecting, selection, stories, toggle]);

  const onMerge = async () => {
    if (!canMerge) return;
    setMerging(true);
    try {
      const res = await desk.merge(picked.map((i) => i.id));
      if (res.ok) {
        setSelection(null);
        // The story the others went into; the Select button when it is not in this chat
        const target = res.targetId;
        focusLater(() => (target ? pane?.querySelector<HTMLElement>(`[data-story="${CSS.escape(target)}"]`) : null));
      } else focusLater(() => selectButton.current);
    } finally {
      setMerging(false);
    }
  };

  // Open at the newest message, and follow new stories as they arrive
  useLayoutEffect(() => {
    const el = scroller.current;
    if (el && !editing) el.scrollTop = el.scrollHeight;
  }, [group.key, timeline.length, editing]);

  // Search: bring the first match into view
  useEffect(() => {
    const el = scroller.current;
    if (!el || !query.trim()) return;
    el.querySelector<HTMLElement>("mark[data-hit]")?.scrollIntoView({ block: "center" });
  }, [query, stories]);

  const metaSx = { fontSize: "0.78125rem", color: c.meta, whiteSpace: "nowrap", flexShrink: 0 } as const;
  const folder = editing ? desk.folders.find((f) => f.id === editing.folderId) : undefined;

  return (
    <Box ref={setPane} sx={{ position: "relative", display: "flex", flexDirection: "column", height: "100%", minHeight: 0, minWidth: 0 }}>
      <Box component="header" sx={{ flexShrink: 0, display: "flex", alignItems: "center", gap: 1.5, minHeight: 60, px: 2, py: 1, backgroundColor: c.bar, borderBottom: "1px solid", borderColor: c.line }}>
        {(onBack || editing) && (
          <IconButton onClick={editing ? () => onEditing(null) : onBack} aria-label={editing ? "Back to the chat" : "Back to intake"} sx={{ ml: -1 }}>
            <ArrowLeft size={18} />
          </IconButton>
        )}
        <ChatAvatar item={latest} size={40} />
        <Box sx={{ minWidth: 0, flex: 1 }}>
          <Typography component="h2" ref={heading} tabIndex={-1} noWrap sx={{ "&:focus": { outline: "none" }, "&:focus-visible": { outline: "2px solid", outlineColor: "primary.main" },  fontSize: "0.9375rem", fontWeight: 600, lineHeight: 1.5 }}>
            {editing ? "Story" : `${latest.sender.name}${!email && latest.sender.role ? ` · ${latest.sender.role}` : ""}`}
          </Typography>
          <Box sx={{ display: "flex", alignItems: "center", columnGap: 1.5, minWidth: 0, overflow: "hidden", lineHeight: 1.5 }}>
            {editing ? (
              <Typography noWrap sx={metaSx}>From {latest.sender.name}</Typography>
            ) : (
              <>
                {contact && <Typography noWrap title={contact} sx={{ ...metaSx, flexShrink: 1, minWidth: 0 }}>{contact}</Typography>}
                {latest.district && (
                  <Typography sx={{ ...metaSx, display: "inline-flex", alignItems: "center", gap: 0.375 }}>
                    <MapPin size={12} aria-hidden />
                    {latest.district.name}
                  </Typography>
                )}
                <Typography sx={{ ...metaSx, display: { xs: "none", sm: "block" } }}>{SOURCE_META[latest.source].label}</Typography>
                <Typography sx={metaSx}>{plural(group.items.length, "story", "stories")}</Typography>
              </>
            )}
          </Box>
        </Box>
        {canSelect && (
          // Each WhatsApp message arrives as its own story card (19 Dec 2026); the desk joins them here by hand
          // describeChild: the tooltip describes the button (aria-describedby); its name stays the visible "Select" / "Done"
          <Tooltip title={selecting ? "" : "Select messages to merge into one story"} describeChild>
          <Button
            size="small"
            variant={selecting ? "contained" : "outlined"}
            ref={selectButton}
            onClick={() => setSelection(selecting ? null : { key: group.key, ids: [] })}
            // The text says what a click does (Select / Done); aria-expanded says whether the merge bar is open, read
            // once together with it (review R5)
            aria-expanded={selecting}
            aria-controls={selecting ? "merge-bar" : undefined}
            startIcon={<ListChecks size={14} aria-hidden />}
            sx={{ flexShrink: 0, height: 30, fontSize: "0.75rem", ...(selecting ? {} : { borderColor: "divider", color: "text.primary", backgroundColor: c.bubble }) }}
          >
            {selecting ? "Done" : "Select"}
          </Button>
          </Tooltip>
        )}
        <Menu
          open={!!cardMenu}
          onClose={() => setCardMenu(null)}
          anchorReference="anchorPosition"
          anchorPosition={cardMenu ? { top: cardMenu.y, left: cardMenu.x } : undefined}
        >
          <MenuItem onClick={onMenuSelect} dense>
            <ListItemIcon>{menuTicked ? <Square size={16} aria-hidden /> : <CheckSquare size={16} aria-hidden />}</ListItemIcon>
            <ListItemText>{!selecting ? "Select" : menuTicked ? "Untick" : "Tick"}</ListItemText>
          </MenuItem>
          {selecting && (
            <MenuItem onClick={() => { setSelection(null); setCardMenu(null); focusLater(() => selectButton.current); }} dense>
              <ListItemIcon><X size={16} aria-hidden /></ListItemIcon>
              <ListItemText>Stop selecting</ListItemText>
            </MenuItem>
          )}
        </Menu>
        {editing ? (
          <>
            {editing.ai.headlines.length > 0 && !editing.blind && (
              <Tooltip title="AI suggestions">
                <IconButton onClick={(e) => setAiAnchor(e.currentTarget)} aria-label="AI suggestions" aria-haspopup="dialog" sx={{ color: "text.primary" }}>
                  <Badge variant="dot" color="warning" invisible={editing.ai.flags.length === 0} overlap="circular">
                    <Sparkles size={18} />
                  </Badge>
                </IconButton>
              </Tooltip>
            )}
            <IconButton onClick={() => onEditing(null)} aria-label="Close story" sx={{ color: c.meta, mr: -1 }}>
              <X size={18} />
            </IconButton>
          </>
        ) : null}
      </Box>


      {editing ? (
        <Box component="section" aria-label="Story" sx={{ flex: 1, minHeight: 0, overflowY: "auto", backgroundColor: "background.paper" }}>
          <Box sx={{ maxWidth: 760, mx: "auto", px: { xs: 2, sm: 3 }, py: 2.5 }}>
            <StoryEditor
              item={editing}
              folder={folder}
              readOnly={!canReview}
              canSeeFtp={canSeeFtp}
              canRename={canRename}
              onChange={(patch) => desk.updateDraft(editing.id, patch)}
              onResetSlug={() => desk.resetSlug(editing.id)}
              onGenerateSlug={() => desk.generateSlug(editing.id)}
              onRenameFolder={() => setRenaming(true)}
              onAnotherHeadline={() => desk.cycleAiHeadline(editing.id)}
              reporters={desk.reporters}
              onReporter={desk.live ? (reporterId) => desk.setReporter(editing.id, reporterId) : undefined}
            />
          </Box>
        </Box>
      ) : (
        <Box
          ref={scroller}
          component="section"
          aria-label={email ? "Emails" : "Messages"}
          sx={{
            flex: 1,
            minHeight: 0,
            overflowY: "auto",
            display: "flex",
            flexDirection: "column",
            gap: 3,
            px: { xs: 1.5, sm: 2, md: "4%" },
            py: 2,
            backgroundColor: c.wall,
            backgroundImage: c.wallpaper,
            backgroundSize: "400px 400px",
            backgroundRepeat: "repeat",
            backgroundAttachment: "scroll",
          }}
        >
          {timeline.map((entry) =>
            entry.type === "story" ? (
              // display: contents keeps the layout as it was; the right-click still reaches this box
              <Box key={entry.key} onContextMenu={onCardContextMenu(entry.item.id)} sx={{ display: "contents" }}>
                <StoryBlock item={entry.item} onEdit={onEditing} viewerContainer={pane} highlight={query} dayLabel={entry.day ?? undefined} showAvatar={firstOfDay.has(entry.item.id)} select={selects?.get(entry.item.id) ?? null} />
              </Box>
            ) : (
              <React.Fragment key={entry.key}>
                {entry.day && (
                  <Typography component="p" sx={{ alignSelf: "center", flexShrink: 0, m: 0, px: 1.25, py: 0.5, borderRadius: "7px", backgroundColor: c.dateTag, color: c.dateTagText, fontSize: "0.71875rem", fontWeight: 500, boxShadow: "0 1px 0.5px rgba(11, 20, 26, 0.13)" }}>
                    {entry.day}
                  </Typography>
                )}
                <NewsroomReply messages={entry.messages} highlight={query} />
              </React.Fragment>
            )
          )}
        </Box>
      )}

      {/* The merge bar sits under the chat while the desk is selecting, so it never covers a message */}
      {selecting && (
        <Box
          id="merge-bar"
          role="region"
          aria-label="Merge selected stories"
          sx={{ flexShrink: 0, display: "flex", alignItems: "center", flexWrap: "wrap", columnGap: 1.5, rowGap: 0.75, px: 2, py: 1.25, backgroundColor: c.bar, borderTop: "1px solid", borderColor: c.line, boxShadow: "0 -1px 3px rgba(11, 20, 26, 0.08)" }}
        >
          <Box sx={{ flex: "1 1 220px", minWidth: 0 }}>
            <Typography sx={{ fontSize: "0.875rem", fontWeight: 600, lineHeight: 1.4 }}>{tickedText}</Typography>
            <Typography id="merge-hint" sx={{ fontSize: "0.75rem", lineHeight: 1.45, color: blocked || tooMany ? "#C2410C" : c.meta }}>
              {mergeHint}
            </Typography>
          </Box>
          {/* Screen readers hear only where the ticking ended, not every tick on the way (review D10) */}
          <Box component="span" role="status" aria-live="polite" aria-atomic="true" sx={{ position: "absolute", width: "1px", height: "1px", overflow: "hidden", clip: "rect(0 0 0 0)", whiteSpace: "nowrap" }}>
            {announced}
          </Box>
          <Box sx={{ display: "flex", gap: 0.75, ml: "auto" }}>
            <Button size="small" onClick={() => { setSelection(null); focusLater(() => selectButton.current); }} disabled={merging} sx={{ height: 32, fontSize: "0.8125rem", color: "text.primary" }}>
              Cancel
            </Button>
            <Button
              size="small"
              variant="contained"
              onClick={onMerge}
              disabled={!canMerge}
              aria-describedby="merge-hint"
              startIcon={merging ? <CircularProgress size={13} color="inherit" /> : <Layers size={14} aria-hidden />}
              sx={{ height: 32, fontSize: "0.8125rem", whiteSpace: "nowrap" }}
            >
              {picked.length >= 2 ? `Merge ${picked.length} stories` : "Merge stories"}
            </Button>
          </Box>
        </Box>
      )}

      {renaming && folder && <FolderDialog folder={folder} onClose={() => setRenaming(false)} />}
      <Popover
        open={!!editing && !!aiAnchor}
        anchorEl={aiAnchor}
        onClose={() => setAiAnchor(null)}
        anchorOrigin={{ vertical: "bottom", horizontal: "right" }}
        transformOrigin={{ vertical: "top", horizontal: "right" }}
        slotProps={{ paper: { role: "dialog", "aria-label": "AI suggestions", sx: { width: 400, maxWidth: "calc(100vw - 32px)", maxHeight: "min(640px, 75vh)", overflowY: "auto", p: 2, mt: 0.5, borderRadius: "12px" } } }}
      >
        {editing && <AiPanel item={editing} onApply={(part) => desk.applyAi(editing.id, part)} onAnotherHeadline={() => desk.cycleAiHeadline(editing.id)} readOnly={!canReview} />}
      </Popover>
    </Box>
  );
}
