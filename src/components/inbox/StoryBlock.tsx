"use client";

// One story inside a sender's chat: its messages (ThreadView), the desk's notices, its footage, and a row
// with the story's slug, status and decision buttons right under the messages they decide on.
import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Box, Button, CircularProgress, Typography } from "@mui/material";
import { Check, FolderTree, Pencil, Rss, X } from "lucide-react";
import { useDesk } from "@/providers/DeskProvider";
import { useCan } from "@/hooks/useCan";
import { DistrictSuggestion, IntakeItem } from "@/types/desk";
import { slugError } from "@/lib/slug";
import { MONO } from "@/components/common/shared";
import ThreadView from "./ThreadView";

const cardShadow = "0 1px 0.5px rgba(11, 20, 26, 0.13)";
import RejectDialog from "./RejectDialog";
import FootagePanel from "./FootagePanel";
import StoryTags from "./StoryTags";
import DistrictLine from "./DistrictLine";
import DistrictDialog from "./DistrictDialog";
import FtpPickerDialog from "./FtpPickerDialog";
import { useChatColors } from "./chatTheme";
import ChatAvatar from "./ChatAvatar";

const STATUS: Record<IntakeItem["stage"], string> = { new: "To review", filing: "Sending to Octopus", filed: "Sending to Octopus", published: "In the feed", rejected: "Rejected" };

interface StoryBlockProps {
  item: IntakeItem;
  onEdit: (id: string) => void;
  viewerContainer: HTMLElement | null;
  highlight: string;
  /** The reporter's picture beside this story (the first of its day) */
  showAvatar?: boolean;
  /** "Today" and so on, above the first story of a day */
  dayLabel?: string;
}

export default function StoryBlock({ item, onEdit, viewerContainer, highlight, showAvatar, dayLabel }: StoryBlockProps) {
  const desk = useDesk();
  const c = useChatColors();
  const [rejecting, setRejecting] = useState(false);
  const [picking, setPicking] = useState(false);
  // Approve's district step: open with the suggestion to start from, and the backend's reason when it asked (409)
  const [askDistrict, setAskDistrict] = useState<{ suggestion: DistrictSuggestion | null; message?: string } | null>(null);
  // One district or approve action at a time on this story: while one runs, Approve, Use and Change wait (the
  // provider also queues each story's POSTs, so other entry points cannot overlap either)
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
  const problem = !item.draft.slug && item.intakeNote ? item.intakeNote : !item.draft.headline.trim() ? "Add a headline first." : slugError(item.draft.slug, item.draft.locationCode) ? "Fix the slug first." : downloading ? `Waiting for ${downloading} ${downloading === 1 ? "file" : "files"} to download.` : null;
  const busy = item.stage === "filing" || item.stage === "filed";
  const sentBack = item.reviewState === "sent_back";
  // Every story not yet decided can be approved or rejected; held and sent back are from before the desk had only
  // these two (owner, 2 Dec 2026), and the backend takes both from there
  const decidable = item.stage === "new";
  // The story's footage sits beside its text on a wide screen, found or not, so the desk reads the script and sees what
  // came with it (or Re-check / Pick folder when nothing did) at once; never under the text (owner, 3 Dec 2026)
  const sideBySide = !!item.footage;

  // Showing the story marks it read for this user, and so does a new message arriving while it shows and the
  // tab is visible. "Mark as unread" only changes the count, never what arrived, so its badge stays.
  const unread = item.unreadCount ?? 0;
  const arrived = `${item.messages?.length ?? 0}|${item.attachments.length}|${item.receivedAt}`;
  const { markRead } = desk;
  const seen = useRef<{ arrived: string; unread: number } | null>(null);
  useEffect(() => {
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
  }, [arrived, unread, item.id, markRead]);

  const note = { fontSize: "0.75rem", color: c.meta, lineHeight: 1.45 };
  const quiet = { borderColor: "divider", color: "text.primary", backgroundColor: c.bubble, height: 30, fontSize: "0.75rem" };
  const small = { height: 30, fontSize: "0.75rem" };
  const onRetry = canReview ? (id: string) => desk.retryDownload(item.id, id) : undefined;
  const hint = !canReview
    ? "View only."
    : sentBack
      ? "Sent back to the reporter."
      : item.reviewState === "held"
        ? "On hold."
        : decidable && (problem || failed > 0)
          ? (problem ?? `${failed} ${failed === 1 ? "file" : "files"} failed to download.`)
          : item.stage === "published" && entry?.updatedAt && !entry.pulledAt
            ? "Update sent. Octopus picks it up on its next read."
            : null;
  const warn = canReview && decidable && (problem || failed > 0);

  // With the backend's at-approve switch on, a story with no district (and no "no district" decision) asks for one
  // first; every other story approves at once, as before
  const needsDistrict = !!desk.districtFlags?.atApprove && !item.district && !item.districtDecided;
  const onApprove = async () => {
    if (needsDistrict) {
      setAskDistrict({ suggestion: item.districtSuggestion ?? null });
      return;
    }
    const res = await exclusive(() => desk.approve(item.id));
    // The backend still wanted a district (the desk's copy was out of date): ask for it here
    if (res.status === "district_needed") setAskDistrict({ suggestion: res.suggestion ?? item.districtSuggestion ?? null, message: res.message });
  };

  return (
    <>
    {dayLabel && (
      <Typography component="p" sx={{ alignSelf: "center", flexShrink: 0, m: 0, px: 1.25, py: 0.5, borderRadius: "7px", backgroundColor: c.dateTag, color: c.dateTagText, fontSize: "0.71875rem", fontWeight: 500, boxShadow: cardShadow }}>
        {dayLabel}
      </Typography>
    )}
    <Box sx={{ alignSelf: "flex-start", flexShrink: 0, display: "flex", alignItems: "flex-start", gap: 1, width: sideBySide ? { xs: "100%", lg: "96%" } : { xs: "100%", md: "88%", lg: "80%", xl: "72%" }, maxWidth: sideBySide ? 1400 : 960 }}>
    <Box aria-hidden sx={{ width: 32, flexShrink: 0 }}>{showAvatar && <ChatAvatar item={item} size={32} />}</Box>
    <Box
      component="section"
      aria-label={`Story ${item.draft.slug || item.draft.headline || item.id}`}
      data-story={item.id}
      sx={{ flex: 1, minWidth: 0, flexShrink: 0, display: "flex", flexDirection: "column", borderRadius: "12px", backgroundColor: c.bubble, boxShadow: cardShadow, overflow: "hidden", "& > * + *": { borderTop: "1px solid", borderColor: c.line } }}
    >
      {/* Slug and stage at the top, with the reason when the desk has to decide something */}
      <Box sx={{ px: 1.75, pt: 1.25, pb: 1 }}>
        <Box sx={{ display: "flex", alignItems: "center", gap: 1, minWidth: 0 }}>
          <Typography noWrap title={item.draft.slug || undefined} sx={{ fontFamily: MONO, fontWeight: 600, fontSize: "0.8125rem", color: item.draft.slug ? "text.primary" : c.meta, minWidth: 0 }}>
            {item.draft.slug || "No slug yet"}
          </Typography>
          <Typography component="span" sx={{ flexShrink: 0, ml: "auto", fontSize: "0.6875rem", fontWeight: 600, color: item.stage === "new" ? "#C2410C" : item.stage === "published" ? "success.main" : item.stage === "rejected" ? "error.main" : "text.primary" }}>
            {busy && <CircularProgress size={9} color="inherit" sx={{ mr: 0.5, verticalAlign: "-1px" }} />}
            {STATUS[item.stage]}
          </Typography>
        </Box>
        {hint && <Typography sx={{ ...note, mt: 0.25, color: warn ? "#C2410C" : c.meta }}>{hint}</Typography>}
      </Box>

      {/* The story's messages, with the found footage beside them on a wide screen */}
      <Box sx={sideBySide ? { display: "grid", gridTemplateColumns: { xs: "minmax(0, 1fr)", lg: "minmax(0, 1.15fr) minmax(0, 1fr)" }, alignItems: "stretch" } : undefined}>
        <Box sx={{ py: 1, px: 0.5, display: "flex", flexDirection: "column", gap: 1, minWidth: 0, "& > article + article": { borderTop: "1px solid", borderColor: c.line, pt: 1 } }}>
          <ThreadView item={item} onRetry={onRetry} viewerContainer={viewerContainer} highlight={highlight} flat />
        </Box>
        {sideBySide && item.footage && (
          // The divider runs the card's full height between the text and the footage (owner, 3 Dec 2026); the footage
          // itself stays in view while a long script scrolls
          <Box sx={{ minWidth: 0, borderTop: { xs: "1px solid", lg: "none" }, borderLeft: { xs: "none", lg: "1px solid" }, borderColor: { xs: c.line, lg: "divider" } }}>
            <Box sx={{ position: { lg: "sticky" }, top: 0 }}>
            <FootagePanel
              flat
              item={item}
              footage={item.footage}
              meta={c.meta}
              onRecheck={canReview ? () => desk.recheckFootage(item.id) : undefined}
              onPick={canPickFootage ? () => setPicking(true) : undefined}
              viewerContainer={viewerContainer}
              sx={{ width: "100%" }}
            />
            </Box>
          </Box>
        )}
      </Box>

      {/* Brain phase 1: the story's tags, who set each, and the desk's confirm / edit */}
      {canReview && decidable && <DistrictLine item={item} meta={c.meta} busy={acting} exclusive={exclusive} />}

      {desk.tagsUi && item.brainTags && <StoryTags item={item} tags={item.brainTags} canEdit={canReview && decidable} />}

      {item.stage === "rejected" && item.rejectReason && (
        <Typography sx={{ px: 1.75, py: 0.75, fontSize: "0.75rem", color: "error.main" }}>
          {item.reviewedBy ? `Rejected by ${item.reviewedBy}` : "Rejected"}: {item.rejectReason}
        </Typography>
      )}

      {/* The story's decision */}
      <Box sx={{ display: "flex", alignItems: "center", justifyContent: "flex-end", flexWrap: "wrap", gap: 0.75, px: 1.5, py: 1 }}>
        <Button variant="outlined" size="small" onClick={() => onEdit(item.id)} startIcon={<Pencil size={13} />} sx={quiet}>
          {canReview ? "Edit story" : "Story details"}
        </Button>
        {canReview && decidable && (
          <>
            <Button variant="outlined" size="small" color="error" onClick={() => setRejecting(true)} startIcon={<X size={13} />} sx={{ ...small, backgroundColor: c.bubble }}>
              Reject
            </Button>
            <Button variant="contained" size="small" onClick={onApprove} disabled={!!problem || acting} aria-haspopup={needsDistrict ? "dialog" : undefined} startIcon={<Check size={13} />} sx={small}>
              Approve
            </Button>
          </>
        )}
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
      </Box>

      {rejecting && (
        <RejectDialog
          headline={item.draft.headline}
          onClose={() => setRejecting(false)}
          withTags={desk.tagsUi && !!item.brainTags && !item.brainTags.complete}
          onReject={(reason, n, tagsRight) => {
            desk.reject(item.id, reason, n, tagsRight);
            setRejecting(false);
          }}
        />
      )}
      {askDistrict && (
        <DistrictDialog
          title="District for this story"
          subtitle={item.draft.headline || item.draft.slug}
          message={askDistrict.message ?? "Approved files are saved in the district's FTP folder. Pick one, or save the story without a district."}
          urgent={!!askDistrict.message}
          suggestion={askDistrict.suggestion}
          confirmLabel="Approve"
          onClose={() => setAskDistrict(null)}
          onConfirm={async (choice) => {
            const res = await exclusive(() => desk.approve(item.id, choice));
            if (res.status === "district_needed") {
              setAskDistrict((a) => (a ? { ...a, message: res.message } : a));
              return res.message;
            }
            // A failed approve keeps the dialog and the pick, so trying again is one click; the notice says why
            if (res.status === "failed") return "Approve failed. See the notice at the top and try again.";
            setAskDistrict(null);
            return null;
          }}
        />
      )}
      {picking && <FtpPickerDialog item={item} onClose={() => setPicking(false)} />}
    </Box>
    </Box>
    </>
  );
}
