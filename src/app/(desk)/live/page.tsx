"use client";

// Live, for admins: one card per person on the desk. The server sends this only while the page is open and on screen,
// and the others' cursors are collected only then.
import React, { useEffect, useMemo } from "react";
import { Box, CircularProgress } from "@mui/material";
import { useDesk } from "@/providers/DeskProvider";
import { useCan } from "@/hooks/useCan";
import { useLiveCards, useLiveStatus } from "@/hooks/useLive";
import { apiEnabled } from "@/lib/api";
import { setLiveWatch } from "@/lib/liveClient";
import { EmptyState } from "@/components/common/shared";
import { storyHref } from "@/components/inbox/InboxList";
import LiveCard from "@/components/live/LiveCard";

export default function LivePage() {
  const { items } = useDesk();
  const mayWatch = useCan("live.view");
  const mayOpenStory = useCan("intake.view");
  const status = useLiveStatus();
  const cards = useLiveCards();
  const stories = useMemo(() => new Map(items.map((item) => [item.id, item.draft.slug || item.draft.headline])), [items]);

  useEffect(() => {
    if (!mayWatch) return;
    setLiveWatch(true);
    return () => setLiveWatch(false);
  }, [mayWatch]);

  return (
    <Box sx={{ px: { xs: 2, md: 3 }, py: 2.5, maxWidth: 1440, mx: "auto" }}>
      <Box component="h1" sx={{ position: "absolute", width: "1px", height: "1px", m: 0, overflow: "hidden", clip: "rect(0 0 0 0)" }}>Live</Box>
      {!apiEnabled || status === "off" ? (
        <EmptyState title="Live is not available now" hint="The rest of the desk works as usual. If this stays, reload the page." />
      ) : !cards ? (
        <Box sx={{ display: "grid", placeItems: "center", py: 6 }}><CircularProgress size={22} color="inherit" aria-label="Loading who is on the desk" /></Box>
      ) : !cards.length ? (
        <EmptyState title="Nobody else is on the desk" hint="Each person shows here as soon as they open it." />
      ) : (
        <Box component="ul" aria-label="People on the desk" sx={{ listStyle: "none", m: 0, p: 0, display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(min(100%, 320px), 1fr))", gap: 2 }}>
          {cards.map((tab) => <LiveCard key={tab.user_id} tab={tab} story={(tab.item_id && stories.get(tab.item_id)) || null} href={mayOpenStory && tab.item_id ? storyHref(tab.item_id) : null} />)}
        </Box>
      )}
    </Box>
  );
}
