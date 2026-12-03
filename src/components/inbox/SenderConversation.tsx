"use client";

// One sender's chat, WhatsApp style: every story from them (on one channel) in one scroll, oldest at the top,
// opening at the newest. Each story carries its own decision row (StoryBlock). A search box above the messages
// marks matches and steps through them. "Edit story" swaps the chat for that story's editor.
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Badge, Box, IconButton, Popover, Tooltip, Typography } from "@mui/material";
import { ArrowLeft, MapPin, Sparkles, X } from "lucide-react";
import { useDesk } from "@/providers/DeskProvider";
import { useCan } from "@/hooks/useCan";
import { SOURCE_META } from "@/components/common/shared";
import FolderDialog from "@/components/ftp/FolderDialog";
import AiPanel from "./AiPanel";
import ChatAvatar from "./ChatAvatar";
import StoryEditor from "./StoryEditor";
import StoryBlock from "./StoryBlock";
import { SenderGroup } from "./senderGroups";
import { dayLabel, plural } from "./threadModel";
import { useChatColors } from "./chatTheme";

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
  const editing = editingId ? (group.items.find((i) => i.id === editingId) ?? null) : null;
  const email = latest.source === "outlook";
  const contact = latest.sender.contact;

  // Open at the newest message, and follow new stories as they arrive
  useLayoutEffect(() => {
    const el = scroller.current;
    if (el && !editing) el.scrollTop = el.scrollHeight;
  }, [group.key, stories.length, editing]);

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
          <Typography component="h2" noWrap sx={{ fontSize: "0.9375rem", fontWeight: 600, lineHeight: 1.5 }}>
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
          {stories.map((item) => (
            <StoryBlock key={item.id} item={item} onEdit={onEditing} viewerContainer={pane} highlight={query} dayLabel={firstOfDay.get(item.id)} showAvatar={firstOfDay.has(item.id)} />
          ))}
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
