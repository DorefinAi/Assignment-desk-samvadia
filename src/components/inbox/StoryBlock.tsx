"use client";


// One story inside a reporter's chat: drag it (or press Add) into New story; Reject is a button on a card with news text; right-click also has Un-merge.
import React, { memo, useEffect, useRef, useState } from "react";
import { istStamp } from "@/lib/ist";
import { withoutEmoji } from "@/lib/storyText";
import Link from "next/link";
import { Box, Button, CircularProgress, Dialog, DialogActions, DialogContent, DialogContentText, DialogTitle, ListItemIcon, ListItemText, Menu, MenuItem, Typography } from "@mui/material";
import { ChevronDown, FolderSearch, FolderTree, Plus, Rss, Split, Undo2, XCircle } from "lucide-react";
import { useDesk } from "@/providers/DeskProvider";
import { useCan } from "@/hooks/useCan";
import { IntakeItem } from "@/types/desk";
import { slugError } from "@/lib/slug";
import { MONO } from "@/components/common/shared";
import ThreadView, { SourceTag } from "./ThreadView";
import { cardTime, clockTime, incomingCount } from "./threadModel";

const cardShadow = "0 1px 0.5px rgba(11, 20, 26, 0.13)";

import CameraPanel from "./CameraPanel";
import { changesIn } from "./selectionReview";
import FootagePanel from "./FootagePanel";
import StoryTags from "./StoryTags";
import HintMark from "./HintMark";
import DistrictLine from "./DistrictLine";
import { DRAFT_REMOVE, inKeptDraft } from "./draftKeep";
import { inDraftSx, useInDraft } from "./storiesInDraft";
import RejectDialog from "./RejectDialog";
import { useNewStory } from "./NewStoryDialog";

import FtpPickerDialog from "./FtpPickerDialog";
import { useChatColors } from "./chatTheme";
import ChatAvatar from "./ChatAvatar";
import { LiveBadge } from "@/components/live/LivePeople";
import { liveAction } from "@/lib/liveClient";

const STATUS: Record<IntakeItem["stage"], string> = { new: "To review", filing: "Sending to Octopus", filed: "Sending to Octopus", published: "In the feed", rejected: "Rejected" };
export function storyStatus(item: Pick<IntakeItem, "stage" | "mergedCount" | "mergedFrom">): string {
  const merged = (item.mergedCount ?? item.mergedFrom?.length ?? 0) > 0;
  return merged && item.stage === "published" ? "Sent to Octopus" : STATUS[item.stage];
}

interface StoryBlockProps {
  item: IntakeItem;
  viewerContainer: HTMLElement | null;
  highlight: string;
  /** The reporter's picture beside this story (the first of its day) */
  showAvatar?: boolean;
  /** "Today" and so on, above the first story of a day */
  dayLabel?: string;
  /** False while the chat is off screen (another view on a narrow screen): nothing is read then */
  visible?: boolean;
}

function StoryBlock({ item, viewerContainer, highlight, showAvatar, dayLabel, visible = true }: StoryBlockProps) {
  const desk = useDesk();
  const newStory = useNewStory();
  const c = useChatColors();
  const inDraft = useInDraft(item.id);

  const [tagsExpanded, setTagsExpanded] = useState(false);
  const [picking, setPicking] = useState(false);
  const [fetches, setFetches] = useState(0);
  // Un-merge: the confirm is open
  const [unmerging, setUnmerging] = useState(false);
  const [menu, setMenu] = useState<{ top: number; left: number } | null>(null);
  const [rejecting, setRejecting] = useState(false);
  const [rejectBusy, setRejectBusy] = useState(false);
  const rejectLock = useRef(false);
  const keyOpenedAt = useRef(0);
  // Serialize district controls while a district request runs.
  const [acting, setActing] = useState(false);
  const exclusive = async <T,>(fn: () => Promise<T>): Promise<T> => {
    setActing(true);
    try {
      return await fn();
    } finally {
      setActing(false);
    }
  };
  const canReview = useCan("intake.review");
  const canManageFeed = useCan("feed.manage");
  const canSeeFtp = useCan("ftp.view");
  const canPickFootage = useCan("intake.footage");

  const entry = desk.feed.find((e) => e.itemId === item.id);
  const downloading = item.attachments.filter((a) => a.state === "downloading").length;
  const failed = item.attachments.filter((a) => a.state === "failed").length;
  const decidable = item.stage === "new";
  // Approved, but its files found no folder: another district saves them (the server allows it only then)
  const unsaved = !decidable && item.intakeState === "ftp_failed" && !item.folderId && desk.districtFlags?.noDistrict === false;
  /** News text to judge: only then is Reject a button on the card; right-click has it on every card. Without any, nothing asks for text either (owner, 24 Dec 2026) */
  const hasText = !!item.draft.body.trim() || (item.messages ?? []).some((m) => m.direction !== "out" && !!m.bodyText.trim());
  const problem = (!item.draft.slug || unsaved) && item.intakeNote ? item.intakeNote : hasText && !item.draft.headline.trim() && !item.draft.body.trim() ? "Add story text first." : item.draft.slug && slugError(item.draft.slug, item.draft.locationCode) ? "Fix the slug first." : downloading ? `Waiting for ${downloading} ${downloading === 1 ? "file" : "files"} to download.` : null;
  const busy = item.stage === "filing" || item.stage === "filed";
  const sentBack = item.reviewState === "sent_back";
  // Every story not yet decided can be approved or rejected; held and sent back are from before the desk had only
  // these two (owner, 2 Dec 2026), and the backend takes both from there
  const available = canReview && decidable && !item.mergedInto;
  // Combined stories retain their original story count.
  const mergedCount = item.mergedCount ?? item.mergedFrom?.length ?? 0;
  // They can be split again until the story is decided or its files are on the FTP
  const canUnmerge = canReview && decidable && mergedCount > 0 && item.intakeState !== "on_ftp";
  const onUnmerge = async () => {
    await exclusive(() => desk.unmerge(item.id)); // the result, good or bad, is the desk notice
    setUnmerging(false);
  };
  const status = storyStatus(item);
  const approved = item.stage === "filing" || item.stage === "filed" || item.stage === "published";
  // The reporter's own slug, or the one generated (or merged) since
  const slug = item.draft.slug || item.reporterSlug || "";


  // Showing the story marks it read for this user, and so does a new message arriving while it shows and the
  // tab is visible. "Mark as unread" only changes the count, never what arrived, so its badge stays. The
  // newsroom's own replies are not something that arrived.
  const unread = item.unreadCount ?? 0;
  const arrived = `${incomingCount(item.messages)}|${item.attachments.length}|${item.receivedAt}|${changesIn(item)}`;
  const { markRead } = desk;
  const seen = useRef<{ arrived: string; unread: number } | null>(null);
  useEffect(() => {
    if (!visible) return;
    const last = seen.current;
    const fresh = !last || last.arrived !== arrived || (last.unread > 0 && unread > last.unread);
    if (!fresh) {
      seen.current = { arrived, unread };
      return;
    }
    const take = () => {
      seen.current = { arrived, unread: 0 };
      if (unread > 0) markRead(item.id);
    };
    if (document.visibilityState === "visible") {
      take();
      return;
    }
    const onVisible = () => {
      if (document.visibilityState === "visible") take();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [arrived, unread, item.id, markRead, visible]);

  const cameraCount = item.camera?.length ?? 0;
  const cardAt = cardTime(item);
  // Both drives. Drive 20 only when there is something to ask it: a search under way or done, a folder picked by hand, or a slug and district.
  const refetch = async () => {
    setFetches((n) => n + 1);
    if ((item.footage && item.footage.status !== "not_checked") || (item.reporterSlug && item.district)) await desk.recheckFootage(item.id);
  };
  const mediaOnly = !hasText && item.attachments.some((a) => a.kind === "image" || a.kind === "video");
  const footageRow = !!item.footage && (!mediaOnly || !!item.cameraNote || cameraCount > 0);
  const note = { fontSize: "0.75rem", color: c.meta, lineHeight: 1.45 };
  const quiet = { borderColor: "divider", color: "text.primary", backgroundColor: c.bubble, height: 30, fontSize: "0.75rem" };
  const small = { height: 30, fontSize: "0.75rem" };
  const onRetry = canReview ? (id: string) => desk.retryDownload(item.id, id) : undefined;
  /** Why it cannot go yet. The mark says this whatever the story's state, held included */
  const trouble = problem ?? (failed > 0 ? `${failed} ${failed === 1 ? "file" : "files"} failed to download.` : null);
  const hint = !canReview
    ? "View only."
    : sentBack
      ? "Sent back to the reporter."
      : item.reviewState === "held"
        ? "On hold."
        : (decidable || unsaved) && trouble
          ? trouble
          : item.stage === "published" && entry?.updatedAt && !entry.pulledAt
            ? "Update sent. Octopus picks it up on its next read."
            : null;
  const warn = canReview && (decidable || unsaved) && !!trouble;

  const atBox = (element: HTMLElement) => {
    if (!available) return;
    const rect = element.getBoundingClientRect();
    setMenu({ top: rect.top + 32, left: Math.min(rect.left + 120, window.innerWidth - 220) });
  };
  const doReject = async (reason: string, note: string, tags: boolean) => {
    if (rejectLock.current) return;
    rejectLock.current = true;
    setRejectBusy(true);
    const ok = await desk.reject(item.id, reason, note, tags).catch(() => false);
    rejectLock.current = false;
    setRejectBusy(false);
    if (ok) {
      liveAction("reject");
      setRejecting(false);
      window.dispatchEvent(new CustomEvent(DRAFT_REMOVE, { detail: item.id }));
    }
  };

  return (
    <>
    {dayLabel && (
      <Typography component="p" sx={{ alignSelf: "center", flexShrink: 0, m: 0, px: 1.25, py: 0.5, borderRadius: "7px", backgroundColor: c.dateTag, color: c.dateTagText, fontSize: "0.71875rem", fontWeight: 500, boxShadow: cardShadow }}>
        {dayLabel}
      </Typography>
    )}
    <Box sx={{ alignSelf: "flex-start", flexShrink: 0, display: "flex", alignItems: "flex-start", gap: 1, width: { xs: "100%", md: "96%", lg: "88%", xl: "80%" }, maxWidth: mediaOnly ? 480 : 960 }}>
    <Box aria-hidden sx={{ width: 32, flexShrink: 0 }}>{showAvatar && <ChatAvatar item={item} size={32} />}</Box>
    <Box
      component="section"
      aria-label={`Story ${item.draft.slug || item.draft.headline || item.id}${inDraft ? ", in New story" : ""}`}
      data-story={item.id}
      data-live-anchor={`story:${item.id}`}
      draggable={available && !rejectBusy}
      onDragStart={(event: React.DragEvent<HTMLElement>) => {
        // Selected text dragged out of the card is just text, for whichever field it is dropped in
        if (!available || (event.nativeEvent.target as Node).nodeType === Node.TEXT_NODE) return;
        event.dataTransfer.effectAllowed = "copy";
        event.dataTransfer.setData("application/x-samvadia-story", item.id);
      }}
      onContextMenu={(event: React.MouseEvent<HTMLElement>) => {
        // A pop-up opened from this card is its child to React, but not on the page: its own right-click stays
        if (!event.currentTarget.contains(event.target as Node)) return;
        if (!available || Date.now() - keyOpenedAt.current < 400) return;
        event.preventDefault();
        if (event.clientX === 0 && event.clientY === 0) atBox(event.currentTarget);
        else setMenu({ top: event.clientY, left: event.clientX });
      }}
      onKeyDown={(event: React.KeyboardEvent<HTMLElement>) => {
        if (!event.currentTarget.contains(event.target as Node)) return;
        if (event.key === "ContextMenu" || (event.shiftKey && event.key === "F10")) {
          event.preventDefault();
          keyOpenedAt.current = Date.now();
          atBox(event.currentTarget);
        }
      }}
      // Focus can be put here (after a merge), never reached with Tab
      tabIndex={-1}
      sx={{ "&:focus-visible": { outline: "2px solid", outlineColor: "primary.main", outlineOffset: 2 },  flex: 1, minWidth: 0, flexShrink: 0, display: "flex", flexDirection: "column", borderRadius: "12px", backgroundColor: c.bubble, border: approved ? "2px solid" : "1px solid", borderColor: approved ? "success.main" : c.line, boxShadow: cardShadow, overflow: "hidden", cursor: available ? "grab" : "default", "& > * + *": { borderTop: "1px solid", borderColor: c.line }, ...(inDraft && !approved ? inDraftSx(c) : {}) }}
    >
      {/* One bar: where it came from, the slug, the stage and the time (owner, 28 Dec 2026) */}
      <Box sx={{ px: 1.75, pt: 1, pb: 0.25 }}>
        <Box sx={{ display: "flex", alignItems: "center", gap: 1, minWidth: 0 }}>
          <SourceTag source={item.source} c={c} />
          {slug && <Typography title={`Slug ${slug}`} sx={{ flex: 1, minWidth: 0, fontFamily: MONO, fontSize: "0.8125rem", lineHeight: 1.35, fontWeight: 700, overflowWrap: "anywhere" }}>{slug}</Typography>}
          {!!slug || <Box sx={{ flex: 1 }} />}
          {/* Why the story cannot go yet, on hover. A story whose files were not saved says it in words, below */}
          {warn && trouble && !unsaved && <HintMark text={trouble} label="Before this story can go" color="error.main" />}
          <LiveBadge items={[item]} />
          <Typography component="span" sx={{ flexShrink: 0, fontSize: "0.6875rem", fontWeight: 600, color: item.stage === "new" ? "#C2410C" : item.stage === "published" ? "success.main" : item.stage === "rejected" ? "error.main" : "text.primary" }}>
            {busy && <CircularProgress size={9} color="inherit" sx={{ mr: 0.5, verticalAlign: "-1px" }} />}
            {status}
          </Typography>
          <Typography component="time" dateTime={cardAt} title={istStamp(Date.parse(cardAt))} sx={{ flexShrink: 0, color: c.meta, fontSize: "0.6875rem", fontVariantNumeric: "tabular-nums" }}>{clockTime(cardAt)}</Typography>
        </Box>
        {mergedCount > 0 && <Typography sx={{ ...note, mt: 0.25 }}>Merged · {mergedCount + 1} stories</Typography>}
        {item.sentBy && item.reporterId && item.sentBy.id !== item.reporterId && <Typography sx={{ ...note, mt: 0.25 }}>Reporter of this story: <Box component="span" sx={{ fontWeight: 600, color: "text.primary" }}>{item.reporterName}</Box></Typography>}
        {hint && !warn && <Typography sx={{ ...note, mt: 0.25 }}>{hint}</Typography>}
      </Box>

      <Box
        sx={{ py: 1, px: 0.5, display: "flex", flexDirection: "column", gap: 1, minWidth: 0, "& > article + article": { borderTop: "1px solid", borderColor: c.line, pt: 1 } }}>
        <ThreadView item={item} onRetry={onRetry} viewerContainer={viewerContainer} highlight={highlight} flat />
      </Box>
      {/* A message that is only photos or videos carries its own visuals: no FTP footage row */}
      {footageRow && item.footage && <FootagePanel flat compact item={item} footage={item.footage} meta={c.meta}
        cameraCount={cameraCount} camera={item.camera && <CameraPanel item={item} meta={c.meta} canEdit={canReview && !item.mergedInto} visible={visible} round={fetches} />}
        onRecheck={canReview ? refetch : undefined}
        onPick={canPickFootage ? () => setPicking(true) : undefined} viewerContainer={viewerContainer} />}

      {/* Brain phase 1: the story's tags, who set each, and the desk's confirm / edit */}
      {canReview && (decidable || unsaved) && <DistrictLine item={item} meta={c.meta} busy={acting} exclusive={exclusive} unsaved={unsaved} />}

      {desk.tagsUi && item.brainTags && <Box>
        <Button fullWidth onClick={() => setTagsExpanded((v) => !v)} aria-expanded={tagsExpanded}
          aria-controls={tagsExpanded ? `story-tags-${item.id}` : undefined}
          sx={{ justifyContent: "space-between", px: 1.75, py: 0.75, color: "text.primary", fontSize: "0.75rem" }}>
          Story tags · {item.brainTags.complete ? "Confirmed" : "Needs review"}
          <ChevronDown size={14} aria-hidden style={{ transform: tagsExpanded ? "rotate(180deg)" : undefined }} />
        </Button>
        {tagsExpanded && <Box id={`story-tags-${item.id}`}><StoryTags item={item} tags={item.brainTags} canEdit={canReview && decidable} /></Box>}
      </Box>}

      {item.stage === "rejected" && item.rejectReason && (
        <Box sx={{ display: "flex", alignItems: "center", gap: 1, px: 1.75, py: 0.75 }}>
          <Typography sx={{ flex: 1, minWidth: 0, fontSize: "0.75rem", color: "error.main", overflowWrap: "anywhere" }}>
            {item.reviewedBy ? `Rejected by ${item.reviewedBy}` : "Rejected"}: {item.rejectReason}
          </Typography>
          {canReview && !item.mergedInto && <Button variant="outlined" size="small" onClick={() => desk.reopen(item.id)} startIcon={<Undo2 size={13} />} sx={quiet}>Move back to review</Button>}
        </Box>
      )}

      {warn && hint && unsaved && <Typography sx={{ px: 1.75, py: 0.75, ...note, color: "#C2410C" }}>{hint}</Typography>}

      {/* Keep the existing filed-story tools; intake decisions live below the chat. */}
      {item.stage === "published" && (canSeeFtp || canManageFeed) && <Box role="group" aria-label="Story actions" sx={{ display: "flex", alignItems: "center", justifyContent: "flex-end", flexWrap: "wrap", gap: 0.75, px: 1.5, py: 1 }}>
        {item.stage === "published" && canSeeFtp && (
          <Button component={Link} href="/ftp" variant="outlined" size="small" startIcon={<FolderTree size={13} />} sx={quiet}>
            FTP folder
          </Button>
        )}
        {item.stage === "published" && canManageFeed && (
          <Button variant="contained" size="small" onClick={() => desk.pushFeedUpdate(item.id)} startIcon={<Rss size={13} />} sx={small}>
            Send update
          </Button>
        )}
      </Box>}

      {available && (hasText || newStory) && <Box sx={{ display: "flex", justifyContent: "flex-end", gap: 0.75, px: 1.5, py: 0.75 }}>
        {hasText && <Button variant="outlined" size="small" color="error" disabled={rejectBusy} aria-haspopup="dialog" onClick={() => setRejecting(true)} startIcon={<XCircle size={13} />} sx={{ ...small, backgroundColor: c.bubble }}>Reject</Button>}
        {newStory && <Button variant="outlined" size="small" onClick={() => newStory.add(item.id)} startIcon={<Plus size={13} />} sx={quiet}>Add to New story</Button>}
      </Box>}

      {picking && <FtpPickerDialog item={item} onClose={() => setPicking(false)} />}
      <Dialog open={unmerging} onClose={acting ? undefined : () => setUnmerging(false)} aria-labelledby={`unmerge-${item.id}`} aria-describedby={`unmerge-${item.id}-text`} maxWidth="xs" fullWidth>
        <DialogTitle id={`unmerge-${item.id}`} sx={{ fontSize: "1rem", fontWeight: 600, pb: 1 }}>Un-merge this story?</DialogTitle>
        <DialogContent>
          <DialogContentText id={`unmerge-${item.id}-text`} sx={{ fontSize: "0.875rem", color: "text.primary" }}>
            The {mergedCount + 1} stories go back to how they arrived, each with its own messages and files.
          </DialogContentText>
          <DialogContentText sx={{ mt: 1, fontSize: "0.875rem", color: "#C2410C", fontWeight: 500 }}>Edits made after the merge are lost.</DialogContentText>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button onClick={() => setUnmerging(false)} disabled={acting}>Keep merged</Button>
          <Button variant="contained" onClick={onUnmerge} disabled={acting} startIcon={acting ? <CircularProgress size={13} color="inherit" /> : <Split size={13} />}>Un-merge</Button>
        </DialogActions>
      </Dialog>

    </Box>
    </Box>
    <Menu
      open={!!menu && available}
      onClose={() => setMenu(null)}
      onContextMenu={(event) => { event.preventDefault(); setMenu(null); }}
      anchorReference="anchorPosition"
      anchorPosition={menu ?? undefined}
      slotProps={{ paper: { sx: { minWidth: 180, borderRadius: "8px" } }, list: { dense: true, "aria-label": `Story actions for ${item.draft.slug || item.draft.headline || item.id}` } }}
    >
      <MenuItem onClick={() => { setMenu(null); setRejecting(true); }} sx={{ color: "error.main" }}>
        <ListItemIcon sx={{ color: "error.main" }}><XCircle size={16} /></ListItemIcon>
        <ListItemText>Reject</ListItemText>
      </MenuItem>
      {/* Only photos or videos: no Footage row, so the picker opens from here */}
      {!footageRow && item.footage && canPickFootage && <MenuItem onClick={() => { setMenu(null); setPicking(true); }}>
        <ListItemIcon><FolderSearch size={16} /></ListItemIcon>
        <ListItemText>Pick folder</ListItemText>
      </MenuItem>}
      {canUnmerge && <MenuItem disabled={acting} onClick={() => { setMenu(null); setUnmerging(true); }}>
        <ListItemIcon><Split size={16} /></ListItemIcon>
        <ListItemText>Un-merge</ListItemText>
      </MenuItem>}
    </Menu>
    {rejecting && <RejectDialog inDraft={inKeptDraft(desk.reviewer, item.id)} headline={item.draft.slug || withoutEmoji(item.draft.headline).trim() || `A message from ${item.sender.name || item.sender.contact || "an unknown sender"}, ${istStamp(Date.parse(item.receivedAt))}`} withTags={desk.tagsUi && !!item.brainTags && !item.brainTags.complete} busy={rejectBusy} onClose={() => !rejectBusy && setRejecting(false)} onReject={doReject} />}
    </>
  );
}

export default memo(StoryBlock);
