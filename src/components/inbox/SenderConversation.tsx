"use client";

// One reporter's chronological chat across WhatsApp and Outlook. Stories are draggable into New story;
// Reject lives in each story's right-click menu. The chat scrolls independently of the reporter list.
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Box, Button, IconButton, Typography } from "@mui/material";
import { ArrowLeft, UserPlus } from "lucide-react";
import { SOURCE_META } from "@/components/common/shared";
import ChatAvatar from "./ChatAvatar";
import StoryBlock from "./StoryBlock";
import { SenderGroup } from "./senderGroups";
import { buildTimeline, plural } from "./threadModel";
import NewsroomReply from "./NewsroomReply";
import SaveReporterDialog from "./SaveReporterDialog";
import { useDesk } from "@/providers/DeskProvider";
import { contactKey } from "@/providers/deskContext";
import { useCan } from "@/hooks/useCan";
import { IntakeItem } from "@/types/desk";
import { useChatColors } from "./chatTheme";

interface Props {
  group: SenderGroup;
  onBack?: () => void;
  highlight?: string;
  /** Whether the chat is on screen */
  visible?: boolean;
  viewerContainer?: HTMLElement | null;
}

export default function SenderConversation({ group, onBack, highlight = "", viewerContainer, visible = true }: Props) {
  const c = useChatColors();
  const [pane, setPane] = useState<HTMLElement | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const latest = group.latest;
  const email = group.sources.length === 1 && group.sources[0] === "outlook";
  const { live, reporters } = useDesk();
  const mayReview = useCan("intake.review");
  const [saving, setSaving] = useState(false);
  // Nobody in the reporter list has this number or address yet
  const unsaved = live && mayReview && !group.items.some((item) => (item.sentBy ? item.sentBy.id : item.reporterId)) ? group.items.find((item) => item.sender.contact && !item.mergedInto && !reporters.some((r) => r.contacts?.includes(contactKey(item.sender.contact)))) : undefined;
  // In the list, but without a district: the same button, so the desk can fill it in (owner, 26 Dec 2026)
  const ownerOf = (item: IntakeItem) => (item.source === "whatsapp" || item.source === "outlook") && item.sender.contact && !item.mergedInto ? reporters.find((r) => r.contacts?.includes(contactKey(item.sender.contact))) : undefined;
  const unplaced = live && mayReview && !unsaved ? group.items.find((item) => { const owner = ownerOf(item); return !!owner && !owner.cityCode; }) : undefined;
  const toSave = unsaved ?? unplaced;
  const stories = useMemo(() => [...group.items].reverse(), [group.items]);
  const timeline = useMemo(() => buildTimeline(stories), [stories]);

  // Only follow newly arriving content if the editor was already at the bottom.
  const atBottom = useRef(true);
  const previousGroup = useRef<string | null>(null);
  useLayoutEffect(() => {
    const element = scroller.current;
    if (element && (previousGroup.current !== group.key || atBottom.current)) element.scrollTop = element.scrollHeight;
    previousGroup.current = group.key;
  }, [group.key, timeline.length]);
  useEffect(() => {
    if (highlight.trim()) scroller.current?.querySelector<HTMLElement>("mark[data-hit]")?.scrollIntoView({ block: "center" });
  }, [highlight, stories]);
  const firstOfDay = useMemo(() => {
    const ids = new Set<string>();
    let day = "";
    stories.forEach((item) => {
      const next = new Date(item.receivedAt).toDateString();
      if (next !== day) ids.add(item.id);
      day = next;
    });
    return ids;
  }, [stories]);

  return (
    <Box ref={setPane} sx={{ position: "relative", display: "flex", flexDirection: "column", height: "100%", minHeight: 0, minWidth: 0 }}>
      <Box component="header" sx={{ flexShrink: 0, display: "flex", alignItems: "center", gap: 1.5, minHeight: 60, px: 2, py: 1, backgroundColor: c.bar, borderBottom: "1px solid", borderColor: c.line }}>
        {onBack && <IconButton onClick={onBack} aria-label="Back to intake" sx={{ ml: -1 }}><ArrowLeft size={18} /></IconButton>}
        <ChatAvatar item={latest} size={40} sources={group.sources} />
        <Box sx={{ minWidth: 0, flex: 1 }}>
          <Typography component="h2" ref={heading} tabIndex={-1} noWrap sx={{ fontSize: "0.9375rem", fontWeight: 600 }}>{latest.sender.name}{!email && latest.sender.role ? ` · ${latest.sender.role}` : ""}</Typography>
          <Typography noWrap sx={{ fontSize: "0.78125rem", color: c.meta }}>{[latest.sender.contact, latest.district?.name, group.sources.map((source) => SOURCE_META[source].label).join(" + "), plural(stories.length, "story", "stories")].filter(Boolean).join(" · ")}</Typography>
        </Box>
        {toSave && <Button size="small" variant="outlined" startIcon={<UserPlus size={14} />} aria-haspopup="dialog" onClick={() => setSaving(true)} sx={{ flexShrink: 0, borderColor: "divider", color: "text.primary", backgroundColor: c.bubble }}>Save reporter</Button>}
      </Box>
      <Box
        ref={scroller}
        data-chat-scroll
        component="section"
        aria-label={email ? "Emails" : "Messages"}
        onScroll={() => { const element = scroller.current; if (element) atBottom.current = element.scrollHeight - element.scrollTop - element.clientHeight < 80; }}
        sx={{ flex: 1, minHeight: 0, overflowY: "auto", display: "flex", flexDirection: "column", gap: 2, px: { xs: 1, sm: 2, md: "4%" }, py: 2, backgroundColor: c.wall, backgroundImage: c.wallpaper, backgroundSize: "400px 400px", backgroundRepeat: "repeat" }}
      >
        {timeline.map((entry) => entry.type === "story" ? (
          <StoryBlock key={entry.key} visible={visible} item={entry.item} viewerContainer={viewerContainer ?? pane} highlight={highlight} dayLabel={entry.day ?? undefined} showAvatar={firstOfDay.has(entry.item.id)} />
        ) : (
          <React.Fragment key={entry.key}>
            {entry.day && <Typography component="p" sx={{ alignSelf: "center", flexShrink: 0, m: 0, px: 1.25, py: 0.5, borderRadius: "8px", backgroundColor: c.dateTag, color: c.dateTagText, fontSize: "0.75rem" }}>{entry.day}</Typography>}
            <NewsroomReply messages={entry.messages} highlight={highlight} />
          </React.Fragment>
        ))}
      </Box>
      {saving && toSave && <SaveReporterDialog item={toSave} saved={unsaved ? undefined : ownerOf(toSave)} onClose={() => setSaving(false)} />}
    </Box>
  );
}
