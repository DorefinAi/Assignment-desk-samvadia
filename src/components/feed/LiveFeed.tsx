"use client";

// The Octopus feed as it is now: the entries and the very document Octopus is given, both from the server. The feed's
// address is not shown (anyone who has it can read the feed). Withdrawing sends a KILL and cannot be undone, so it asks.
import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Box, Button, Dialog, DialogActions, DialogContent, DialogContentText, DialogTitle, Typography } from "@mui/material";
import { Copy, Rss } from "lucide-react";
import { useDesk } from "@/providers/DeskProvider";
import { useCan } from "@/hooks/useCan";
import { api } from "@/lib/api";
import { Priority } from "@/types/desk";
import { clock, EmptyState, formatStamp, listFrameSx, MONO, Panel, PriorityTag, Slug } from "@/components/common/shared";

interface FeedStory {
  id: string;
  item_id: string;
  kind: string;
  slug: string;
  title: string;
  district: string | null;
  published_at: string | null;
  collected_at: string | null;
  headline: string | null;
  priority: Priority;
  in_feed: boolean;
}
/** xml: super admins only */
interface FeedNow { xml: string | null; count: number; last_read_at: string | null; stories: FeedStory[] }

const READ_AGAIN_MS = 30_000;

export default function LiveFeed() {
  const { announce } = useDesk();
  const canManage = useCan("feed.manage");
  const canSeeXml = useCan("feed.xml");
  const [now, setNow] = useState<FeedNow | null>(null);
  const [failed, setFailed] = useState(false);
  const [asked, setAsked] = useState<FeedStory | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const read = useCallback(() => api<FeedNow>("/desk/feed-now").then((next) => { setNow(next); setFailed(false); }, () => setFailed(true)), []);
  useEffect(() => {
    void read();
    const timer = setInterval(() => { if (!document.hidden) void read(); }, READ_AGAIN_MS);
    return () => clearInterval(timer);
  }, [read]);

  const withdraw = async () => {
    if (!asked || busy) return;
    setBusy(true);
    setError(null);
    try {
      await api(`/desk/items/${asked.item_id}/kill`, { method: "POST" });
      announce(`Withdrew ${asked.slug}. Octopus gets the KILL at its next read.`);
      setAsked(null);
      await read();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Not withdrawn. Try again.");
    } finally {
      setBusy(false);
    }
  };

  // The server lists the newest first: the first one of a story that is in the feed is how Octopus has it. One newer
  // but not in the feed yet (its files are still being saved) does not hide it
  const inFeed = (now?.stories ?? []).filter((story) => story.in_feed);
  const latest = new Map<string, FeedStory>();
  for (const story of inFeed) if (!latest.has(story.item_id)) latest.set(story.item_id, story);
  const entries = [...latest.values()];
  const versions = (id: string) => inFeed.filter((story) => story.item_id === id).length;
  const waiting = inFeed.filter((story) => !story.collected_at).length;
  const stat = (value: string, label: string) => (
    <Box sx={{ textAlign: "right" }}>
      <Typography sx={{ fontSize: "0.9375rem", fontWeight: 700, fontVariantNumeric: "tabular-nums" }}>{value}</Typography>
      <Typography sx={{ fontSize: "0.6875rem", color: "text.secondary" }}>{label}</Typography>
    </Box>
  );

  return (
    <Box sx={{ px: { xs: 2, md: 3 }, py: 2.5, maxWidth: 1280, mx: "auto" }}>
      <Box sx={{ ...listFrameSx, display: "flex", alignItems: "center", gap: 2, px: 2, py: 1.5, mb: 2, flexWrap: "wrap" }}>
        <Box sx={{ width: 36, height: 36, borderRadius: "8px", display: "grid", placeItems: "center", backgroundColor: "action.hover", color: "text.primary" }}><Rss size={18} /></Box>
        <Box sx={{ flex: 1, minWidth: 220 }}>
          <Typography sx={{ fontSize: "0.875rem", fontWeight: 700 }}>Feed for Octopus</Typography>
          <Typography sx={{ fontSize: "0.75rem", color: "text.secondary" }}>What Octopus is given right now. The feed starts fresh every day.</Typography>
        </Box>
        {stat(now ? String(now.count) : "–", "in the feed")}
        {stat(now ? String(waiting) : "–", "not read yet")}
        {stat(now?.last_read_at ? clock(now.last_read_at) : "–", "last read by Octopus")}
      </Box>
      {failed && <Typography role="alert" sx={{ mb: 2, fontSize: "0.8125rem", color: "error.main" }}>The feed could not be read from Samvadia. It is tried again every half minute.</Typography>}

      <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", lg: canSeeXml ? "minmax(0, 1fr) minmax(0, 1fr)" : "minmax(0, 1fr)" }, gap: 2, alignItems: "start" }}>
        <Panel title="Entries" hint={canManage ? "Withdraw sends Octopus a KILL for the story. The files stay on the newsroom drive." : "Every approved story Octopus can pick up."}>
          {entries.length === 0 && (now || !failed) && <EmptyState title={now ? "The feed is empty" : "Reading the feed…"} hint={now ? "Approve a story in Intake and it appears here." : ""} />}
          {entries.map((story, i) => {
            const killed = story.kind === "kill";
            return (
              <Box key={story.item_id} data-live-anchor={`feed:${story.item_id}`} sx={{ display: "flex", gap: 1.5, alignItems: "flex-start", px: 2, py: 1.5, borderTop: i ? "1px solid" : "none", borderColor: "divider" }}>
                <Box sx={{ minWidth: 0, flex: 1 }}>
                  <Box component={Link} href={`/inbox?item=${story.item_id}`} sx={{ color: "text.primary", textDecoration: "none", "&:hover": { textDecoration: "underline" } }}>
                    <Typography sx={{ fontSize: "0.8125rem", fontWeight: 600, lineHeight: 1.45, overflowWrap: "anywhere" }}>{story.headline || story.title}</Typography>
                  </Box>
                  <Box sx={{ display: "flex", alignItems: "center", gap: 1, mt: 0.5, flexWrap: "wrap", fontSize: "0.6875rem", color: "text.secondary" }}>
                    <Slug>{story.slug}</Slug>
                    <PriorityTag priority={story.priority} />
                    {story.district && <span>{story.district}</span>}
                    {story.published_at && <span>· {killed ? "withdrawn" : story.kind === "update" ? "updated" : "added"} {formatStamp(story.published_at)}</span>}
                    {versions(story.item_id) > 1 && <span>· {versions(story.item_id)} entries in the feed</span>}
                  </Box>
                  <Typography sx={{ fontSize: "0.6875rem", fontWeight: 600, mt: 0.5, color: killed ? "error.main" : story.collected_at ? "success.main" : "text.primary" }}>
                    {killed ? (story.collected_at ? `Withdrawn: Octopus read the KILL at ${clock(story.collected_at)}` : "Withdrawn: waiting for Octopus to read the KILL") : story.collected_at ? `Read by Octopus at ${clock(story.collected_at)}` : "Waiting for Octopus to read it"}
                  </Typography>
                </Box>
                {canManage && !killed && <Button size="small" color="error" variant="outlined" aria-label={`Withdraw ${story.slug}`} onClick={() => { setError(null); setAsked(story); }} sx={{ flexShrink: 0 }}>Withdraw</Button>}
              </Box>
            );
          })}
        </Panel>

        {canSeeXml && (
          <Panel title="Feed XML" hint="Exactly what Octopus receives. Only its secret address is hidden."
            action={<Button size="small" variant="outlined" disabled={!now} onClick={() => navigator.clipboard?.writeText(now?.xml ?? "").catch(() => {})} startIcon={<Copy size={13} />} sx={{ minHeight: 30, borderColor: "divider", color: "text.primary" }}>Copy XML</Button>}
            sx={{ position: { lg: "sticky" }, top: { lg: 0 } }}>
            <Box component="pre" tabIndex={0} aria-label="Feed XML" sx={{ m: 0, p: 2, maxHeight: { xs: 420, lg: "calc(100dvh - 300px)" }, overflow: "auto", fontFamily: MONO, fontSize: "0.6875rem", lineHeight: 1.6, color: "text.primary", backgroundColor: "action.hover", whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{now?.xml ?? ""}</Box>
          </Panel>
        )}
      </Box>

      {asked && (
        <Dialog open onClose={busy ? undefined : () => setAsked(null)} fullWidth maxWidth="xs" aria-labelledby="withdraw-title">
          <DialogTitle id="withdraw-title" sx={{ fontSize: "1rem", fontWeight: 700 }}>Withdraw this story?</DialogTitle>
          <DialogContent>
            <Typography sx={{ fontFamily: MONO, fontSize: "0.8125rem", fontWeight: 600, overflowWrap: "anywhere" }}>{asked.slug}</Typography>
            <DialogContentText sx={{ mt: 1, fontSize: "0.875rem" }}>Octopus gets a KILL for it. This cannot be undone: to use the story again it must be sent as a new one.</DialogContentText>
            {error && <Typography role="alert" sx={{ mt: 1, fontSize: "0.8125rem", color: "error.main" }}>{error}</Typography>}
          </DialogContent>
          <DialogActions>
            <Button autoFocus variant="contained" disabled={busy} onClick={() => setAsked(null)}>Keep it</Button>
            <Button color="error" variant="outlined" disabled={busy} onClick={() => void withdraw()}>{busy ? "Withdrawing…" : "Withdraw"}</Button>
          </DialogActions>
        </Dialog>
      )}
    </Box>
  );
}
