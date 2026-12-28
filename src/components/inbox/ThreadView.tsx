"use client";

// The story as one clean chat, for WhatsApp and email alike. Messages from one sender in a row form a
// group: the name once on top, bubbles 3px apart, the tail on the first. Photos and videos sent back to
// back become one album with the captions under it. Date dividers and the desk's own actions sit between
// the groups at the time they happened. Every photo and video opens in one shared viewer.
import React, { createContext, useCallback, useContext, useMemo, useState } from "react";
import { Box, ButtonBase, Typography } from "@mui/material";
import { Mail } from "lucide-react";
import RichText from "./RichText";
import CopyTextButton from "./CopyTextButton";
import { Attachment, DeskEvent, IntakeItem, isOutgoing, Source, ThreadMessage } from "@/types/desk";
import { Stamp, TimeLine, timeLineSx } from "./MessageTime";
import { Album, FileRows } from "./MediaGrid";
import ChangeNote from "./ChangeNote";
import QuotedLine from "./QuotedLine";
import MediaViewer, { ViewerEntry } from "./MediaViewer";
import { ChatColors, useChatColors } from "./chatTheme";
import { SOURCE_META } from "@/components/common/shared";
import { AlbumBlock, buildThread, cardTime, clockTime, MessageGroup, takenInLate, TextBlock } from "./threadModel";

/** Bubble width on the chat wall */
export const BUBBLE_MAX = { xs: "92%", md: "80%", lg: "70%", xl: "62%" };
/** Chat text: Devanagari needs more line height than Latin to keep its matras clear */
const TEXT = { fontSize: "0.90625rem", lineHeight: 1.6, display: "flow-root" } as const;
const shadow = "0 1px 0.5px rgba(11, 20, 26, 0.13)";

const EVENT_LABEL: Record<DeskEvent["kind"], string> = {
  sent_back: "Desk sent it back", rejected: "Rejected", held: "Put on hold", note: "Desk note",
  approved: "Approved", duplicate: "Marked a duplicate", reopened: "Moved back to review",
};

const DeskEventLine = React.memo(function DeskEventLine({ event, c }: { event: DeskEvent; c: ChatColors }) {
  return (
    <Typography component="p" sx={{ alignSelf: "center", maxWidth: 560, m: 0, px: 1.25, py: 0.5, borderRadius: "7px", backgroundColor: c.notice, color: c.noticeText, fontSize: "0.75rem", lineHeight: 1.6, textAlign: "center", boxShadow: shadow }}>
      {EVENT_LABEL[event.kind]}
      {event.text ? `: “${event.text}”` : ""}
      <Box component="span" sx={{ opacity: 0.8 }}>
        {" "}
        · {[event.by, clockTime(event.at)].filter(Boolean).join(", ")}
      </Box>
    </Typography>
  );
});

/** Inside a story card the messages sit flat in the card instead of in their own bubbles */
const Flat = React.createContext(false);
/** The name behind a number or address in this story */
const NameOf = React.createContext<(contact: string) => string>((contact) => contact);

const bubbleSx = (c: ChatColors, first: boolean, flat = false) => flat ? { position: "relative", width: "100%", color: "text.primary" } : ({
  position: "relative",
  width: "fit-content",
  maxWidth: "100%",
  borderRadius: "8px",
  backgroundColor: c.bubble,
  color: "text.primary",
  boxShadow: shadow,
  // The tail, on the first bubble of a group only
  ...(first && {
    borderTopLeftRadius: 0,
    "&::before": { content: '""', position: "absolute", top: 0, left: -8, width: 0, height: 0, borderTop: `7px solid ${c.bubble}`, borderRight: `7px solid ${c.bubble}`, borderBottom: "7px solid transparent", borderLeft: "7px solid transparent" },
  }),
});

/** Blocks whose time the card has already shown, at its top or on a message above: a time stands once per card (owner, 28 Dec 2026) */
const TimesShown = createContext<ReadonlySet<string>>(new Set());
/** What is left of a block's time line: without its time only "Taken in" or a reply's ticks, or nothing */
function useTimeLine(key: string, message: ThreadMessage) {
  const shown = useContext(TimesShown);
  const hideTime = shown.has(key), hideLate = shown.has(`${key} late`);
  return { hideTime, hideLate, any: !hideTime || (!hideLate && !!takenInLate(message)) || isOutgoing(message) };
}

function TextBubble({ block, first, onRetry, highlight, c }: { block: TextBlock; first: boolean; onRetry?: (id: string) => void; highlight: string; c: ChatColors }) {
  const [full, setFull] = useState(false);
  const flat = useContext(Flat);
  const nameOf = useContext(NameOf);
  const { message, files, subjectChange } = block;
  const quoted = message.text.trim() !== "" && message.text.trim() !== message.bodyText.trim();
  const text = (full ? message.text : message.bodyText).trim();
  const { hideTime, hideLate, any } = useTimeLine(block.key, message);
  const stampInText = text !== "" && !quoted && files.length === 0;
  return (
    <Box sx={{ ...bubbleSx(c, first, flat), px: 1.125, pt: 0.75, pb: 0.75 }}>
      {subjectChange && (
        <Box sx={{ display: "flex", alignItems: "flex-start", gap: 0.75, width: "fit-content", maxWidth: "100%", mb: 0.5, px: 0.875, py: 0.25, borderRadius: "5px", backgroundColor: c.bubbleInset, color: c.meta, fontSize: "0.75rem", lineHeight: "18px" }}>
          <Mail size={12} aria-hidden style={{ flexShrink: 0, marginTop: 3 }} />
          <Box component="span" sx={{ color: "text.primary" }}>
            <Box component="span" sx={{ position: "absolute", width: "1px", height: "1px", overflow: "hidden", clip: "rect(0 0 0 0)" }}>New subject: </Box>
            {subjectChange}
          </Box>
        </Box>
      )}
      <QuotedLine message={message} name={nameOf} c={c} />
      {text !== "" && <CopyTextButton text={text} sx={{ position: "absolute", top: 2, right: 2, zIndex: 1 }} />}
      {text !== "" && (
        <Typography component="div" sx={{ ...TEXT, whiteSpace: "pre-wrap", overflowWrap: "anywhere", pr: 3.5 }}>
          <RichText text={text} highlight={highlight} />
          {stampInText && any && <Stamp message={message} at={message.receivedAt} c={c} hideTime={hideTime} hideLate={hideLate} />}
        </Typography>
      )}
      {quoted && (
        <ButtonBase
          onClick={() => setFull((v) => !v)}
          aria-expanded={full}
          sx={{ display: "block", mt: 0.25, py: 0.25, borderRadius: "4px", fontFamily: "inherit", fontSize: "0.78125rem", fontWeight: 500, color: c.name.outlook, textAlign: "left", "&:hover": { textDecoration: "underline" }, "&.Mui-focusVisible": { outline: "2px solid", outlineColor: "primary.main" } }}
        >
          {full ? "Hide quoted email" : "··· Show quoted email"}
        </ButtonBase>
      )}
      {files.length > 0 && (
        <Box sx={{ mt: text ? 0.75 : 0 }}>
          <FileRows files={files} onRetry={onRetry} />
        </Box>
      )}
      {!stampInText && any && (
        <Box sx={{ display: "flex", justifyContent: "flex-end", mt: 0.25, minWidth: 40 }}>
          <Typography component="span" sx={timeLineSx(c)}>
            <TimeLine message={message} at={message.receivedAt} c={c} hideTime={hideTime} hideLate={hideLate} />
          </Typography>
        </Box>
      )}
      <ChangeNote message={message} c={c} />
    </Box>
  );
}

/** Which file of a joined album a message sent: "Photo 2", counted as the tiles stand */
function fileOf(block: AlbumBlock, messageId: string): string {
  const n = block.tiles.findIndex((file) => file.messageId === messageId);
  if (n >= 0) return `${block.tiles[n].kind === "video" ? "Video" : "Photo"} ${n + 1}`;
  return block.files.find((file) => file.messageId === messageId)?.fileName ?? "File";
}

function AlbumBubble({ block, first, onOpen, onRetry, highlight, c }: { block: AlbumBlock; first: boolean; onOpen: (file: Attachment) => void; onRetry?: (id: string) => void; highlight: string; c: ChatColors }) {
  const flat = useContext(Flat);
  const nameOf = useContext(NameOf);
  const { hideTime, hideLate, any } = useTimeLine(block.key, block.message);
  const deleted = useMemo(() => new Set(block.messages.filter((m) => m.deletedAt).map((m) => m.id)), [block]);
  return (
    <Box sx={{ ...bubbleSx(c, first, flat), p: "3px" }}>
      {block.messages.filter((m) => m.replyTo).map((m) => <Box key={m.id} sx={{ px: 0.75, pt: 0.5 }}><QuotedLine message={m} name={nameOf} c={c} /></Box>)}
      {block.files.length > 0 && (
        <Box sx={{ mb: "3px" }}>
          <FileRows files={block.files} onRetry={onRetry} />
        </Box>
      )}
      <Album compact={flat} tiles={block.tiles} deleted={deleted} onOpen={onOpen} />
      {block.caption ? (
        <Typography component="div" sx={{ ...TEXT, maxWidth: 343, px: 0.75, pt: 0.5, pb: 0.25, whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
          <RichText text={block.caption} highlight={highlight} />
          {any && <Stamp message={block.message} at={block.at} c={c} hideTime={hideTime} hideLate={hideLate} />}
        </Typography>
      ) : any && (
        <Box sx={{ display: "flex", justifyContent: "flex-end", minWidth: 40, px: 0.75, pt: 0.25 }}>
          <Typography component="span" sx={timeLineSx(c)}><TimeLine message={block.message} at={block.at} c={c} hideTime={hideTime} hideLate={hideLate} /></Typography>
        </Box>
      )}
      {block.messages.map((m) => <ChangeNote key={m.id} message={m} c={c} about={block.messages.length > 1 ? fileOf(block, m.id) : undefined} />)}
    </Box>
  );
}

/** WhatsApp or Outlook: at the top of the card, and again above a message that came the other way (a merged story) */
export function SourceTag({ source, c }: { source: Source; c: ChatColors }) {
  const meta = SOURCE_META[source];
  return (
      <Box component="span" sx={{ flexShrink: 0, display: "inline-flex", alignItems: "center", gap: 0.5, px: 0.625, py: 0.25, borderRadius: "6px", backgroundColor: c.bubbleInset, color: "text.primary", fontSize: "0.6875rem", fontWeight: 600, lineHeight: "16px" }}>
        <meta.Icon size={12} color={meta.color} />
        {meta.label}
      </Box>
  );
}

// Memoized: paging the viewer changes only ThreadView's `open`, and every prop here is stable across that
// (group from the thread memo, onOpen a callback, c a constant), so the rows of a long thread are not redrawn
const Group = React.memo(function Group({ group, name, hideName, tagged, onOpen, onRetry, highlight, c }: { group: MessageGroup; name: string; hideName?: boolean; /** Came another way than the message above */ tagged?: boolean; onOpen: (file: Attachment) => void; onRetry?: (id: string) => void; highlight: string; c: ChatColors }) {
  const flat = useContext(Flat);
  return (
    <Box component="article" aria-label={group.reply ? `${name}, reply` : name} sx={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: "3px", ...(flat ? { px: 0.75, width: "100%", minWidth: 0, "& > * + *": { borderTop: "1px solid", borderColor: c.line, mt: 0.75, pt: 1 } } : { maxWidth: BUBBLE_MAX, ml: 1 }) }}>
      {tagged && <SourceTag source={group.source} c={c} />}
      {!hideName && <Typography component="h3" title={group.senderContact || undefined} sx={{ ml: 0.5, mb: "1px", fontSize: "0.78125rem", fontWeight: 600, lineHeight: 1.4, color: c.name[group.source] }}>
        {name}
        {group.reply && (
          <Box component="span" sx={{ ml: 0.75, fontWeight: 500, fontSize: "0.6875rem", color: c.meta }}>
            reply
          </Box>
        )}
      </Typography>}
      {group.blocks.map((block, i) =>
        block.type === "text" ? <TextBubble key={block.key} block={block} first={i === 0} onRetry={onRetry} highlight={highlight} c={c} /> : <AlbumBubble key={block.key} block={block} first={i === 0} onOpen={onOpen} onRetry={onRetry} highlight={highlight} c={c} />
      )}
    </Box>
  );
});

interface ThreadViewProps {
  item: IntakeItem;
  onRetry?: (attachmentId: string) => void;
  /** The viewer covers this element; the whole screen without it */
  viewerContainer?: HTMLElement | null;
 
  /** Chat search text, marked in the messages */
  highlight?: string;
  /** Messages sit flat inside a story card, without their own bubbles */
  flat?: boolean;
}

export default function ThreadView({ item, onRetry, viewerContainer, highlight = "", flat = false }: ThreadViewProps) {
  const c = useChatColors();
  // Rebuilt only when the item's messages, media or desk events change, not on every render of the pane
  const { id, source, subject, rawText, receivedAt, messages, attachments, deskEvents } = item;
  const senderContact = item.sender.contact;
  const thread = useMemo(
    () => buildThread({ id, source, subject, rawText, receivedAt, messages, attachments, deskEvents, senderContact }),
    [id, source, subject, rawText, receivedAt, messages, attachments, deskEvents, senderContact]
  );
  const [open, setOpen] = useState<number | null>(null);
  // In a card: which times are up already, and where the messages change from WhatsApp to Outlook or back
  const { times, tagged } = useMemo(() => {
    const times = new Set<string>(), tagged = new Set<string>();
    if (!flat) return { times, tagged };
    const minute = (at: string) => Math.floor(Date.parse(at) / 60000);
    const seen = new Set([minute(cardTime({ messages, receivedAt }))]), taken = new Set<number>();
    let from = source;
    for (const row of thread.rows) {
      if (row.type !== "group") continue;
      if (row.source !== from) tagged.add(row.key);
      from = row.source;
      for (const block of row.blocks) {
        const at = minute(block.type === "album" ? block.at : block.message.receivedAt);
        if (seen.has(at)) times.add(block.key); else seen.add(at);
        const late = takenInLate(block.message);
        if (late && taken.has(minute(late))) times.add(`${block.key} late`); else if (late) taken.add(minute(late));
      }
    }
    return { times, tagged };
  }, [flat, thread, messages, receivedAt, source]);

  // Someone else in the chat shows as their number; the story's sender by name
  const nameOf = useCallback((contact: string) => (!contact || contact === item.sender.contact ? item.sender.name : contact), [item.sender.contact, item.sender.name]);

  // The viewer pages through every tile in time order, each with its own message's sender and time
  const entries: ViewerEntry[] = useMemo(() => {
    const at = new Map((messages ?? []).map((m) => [m.id, m]));
    const out: ViewerEntry[] = [];
    for (const row of thread.rows)
      if (row.type === "group")
        for (const block of row.blocks)
          if (block.type === "album") for (const file of block.tiles) out.push({ file, senderName: nameOf(row.senderContact), receivedAt: (file.messageId && at.get(file.messageId)?.receivedAt) || block.at });
    return out;
  }, [thread, messages, nameOf]);

  const indexOf = useMemo(() => new Map(entries.map((e, n) => [e.file.id, n])), [entries]);
  const onOpen = useCallback((file: Attachment) => setOpen(indexOf.get(file.id) ?? null), [indexOf]);
  const onClose = useCallback(() => setOpen(null), []);

  return (
    <Flat.Provider value={flat}><TimesShown.Provider value={times}><NameOf.Provider value={nameOf}>
      {thread.rows.map((row) =>
        row.type === "day" ? (flat ? null : (
          <Typography key={`day-${row.key}`} component="p" sx={{ alignSelf: "center", m: 0, px: 1.25, py: 0.5, borderRadius: "7px", backgroundColor: c.dateTag, color: c.dateTagText, fontSize: "0.71875rem", fontWeight: 500, letterSpacing: "0.02em", textTransform: "uppercase", boxShadow: shadow }}>
            {row.label}
          </Typography>)
        ) : row.type === "event" ? (
          <DeskEventLine key={row.event.id} event={row.event} c={c} />
        ) : (
          <Group key={row.key} tagged={tagged.has(row.key)} group={row} name={nameOf(row.senderContact)} hideName={flat && (!row.senderContact || row.senderContact === item.sender.contact)} onOpen={onOpen} onRetry={onRetry} highlight={highlight} c={c} />
        )
      )}
      <MediaViewer entries={entries} index={open} onIndex={setOpen} onClose={onClose} container={viewerContainer} />
    </NameOf.Provider></TimesShown.Provider></Flat.Provider>
  );
}
