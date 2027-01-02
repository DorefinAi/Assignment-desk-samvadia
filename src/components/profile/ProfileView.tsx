"use client";

import React, { useState } from "react";
import Link from "next/link";
import { Box, Button, Typography } from "@mui/material";
import { useDesk } from "@/providers/DeskProvider";
import { useLoad } from "@/hooks/useLoad";
import { canOpen, ROLE_META } from "@/lib/rbac";
import { istStamp } from "@/lib/ist";
import { duration, ordinal, Period, Profile } from "@/lib/people";
import { EmptyState, listFrameSx, MONO, Panel } from "@/components/common/shared";
import Loaded from "@/components/common/Loaded";
import PeriodPicker from "./PeriodPicker";
import DayBars from "./DayBars";

function Tile({ label, value, hint }: { label: string; value: string | number; hint?: string }) {
  return (
    <Box sx={{ ...listFrameSx, px: 2, py: 1.5, minWidth: 0 }}>
      <Typography sx={{ fontSize: "0.75rem", color: "text.secondary" }}>{label}</Typography>
      <Typography sx={{ fontSize: "1.375rem", fontWeight: 700, lineHeight: 1.3 }}>{value}</Typography>
      {hint && <Typography sx={{ fontSize: "0.6875rem", color: "text.secondary" }}>{hint}</Typography>}
    </Box>
  );
}

/** One person's work. Without `userId`, one's own. */
export default function ProfileView({ userId }: { userId: string | null }) {
  const { access } = useDesk();
  const [period, setPeriod] = useState<Period>("month");
  const { data, error, reload } = useLoad<Profile>(`/desk/profile?period=${period}${userId ? `&user_id=${encodeURIComponent(userId)}` : ""}`);
  // The person stays on screen while another period is read
  const [last, setLast] = useState<Profile | null>(null);
  if (data && data !== last) setLast(data);
  const shown = data ?? (last && (!userId || last.user.id === userId) ? last : null);
  const inbox = canOpen(access, "/inbox");

  return (
    <Loaded ready={!!shown} error={error} onRetry={reload} label="Loading the profile">
      {shown && (
        <Box sx={{ display: "grid", gap: 2 }}>
          <Box sx={{ display: "flex", alignItems: "center", gap: 1.5, flexWrap: "wrap" }}>
            <Box aria-hidden sx={{ width: 48, height: 48, borderRadius: "50%", display: "grid", placeItems: "center", backgroundColor: "text.primary", color: "background.paper", fontSize: "1.125rem", fontWeight: 700 }}>{shown.user.name.slice(0, 1).toUpperCase()}</Box>
            <Box sx={{ flex: 1, minWidth: 160 }}>
              <Typography component="h1" sx={{ fontSize: "1.125rem", fontWeight: 700 }}>{shown.user.name}</Typography>
              <Typography sx={{ fontSize: "0.8125rem", color: "text.secondary" }}>@{shown.user.username} · {ROLE_META[shown.user.role].label}{shown.user.active ? "" : " · removed"}</Typography>
            </Box>
            <PeriodPicker value={period} onChange={setPeriod} />
          </Box>
          <Box sx={{ display: "grid", gap: 1.5, gridTemplateColumns: { xs: "1fr 1fr", sm: "repeat(3, 1fr)", lg: "repeat(6, 1fr)" }, opacity: data ? 1 : 0.55 }}>
            <Tile label="Approved" value={shown.approved} />
            <Tile label="Place" value={shown.place ? ordinal(shown.place) : "–"} hint={shown.place ? `of ${shown.of} who approved` : !shown.user.active ? "Removed people have no place" : "No approvals yet"} />
            <Tile label="Typical time to approve" value={shown.minutes_to_approve === null ? "–" : duration(shown.minutes_to_approve)} hint="From arriving to approved" />
            <Tile label="Edited" value={shown.edited} />
            <Tile label="Merged" value={shown.merged} />
            <Tile label="Rejected" value={shown.rejected} hint={shown.withdrawn ? `${shown.withdrawn} withdrawn` : undefined} />
          </Box>
          <Panel title="Approved per day" hint="Last 30 days"><Box sx={{ p: 2 }}><DayBars days={shown.days} /></Box></Panel>
          <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { xs: "1fr", md: "minmax(0, 2fr) minmax(0, 1fr)" }, alignItems: "start" }}>
            <Panel title="Latest approved stories">
              {!shown.recent.length && <EmptyState title="Nothing approved yet" hint="Stories show here as soon as they are approved." />}
              {shown.recent.map((s, n) => (
                <Box key={s.item_id} sx={{ display: "flex", alignItems: "center", gap: 1.5, px: 2, py: 1, borderTop: n ? "1px solid" : "none", borderColor: "divider" }}>
                  <Box sx={{ flex: 1, minWidth: 0 }}>
                    <Typography noWrap title={s.slug ?? s.headline} sx={{ fontFamily: s.slug ? MONO : undefined, fontSize: "0.8125rem", fontWeight: 600 }}>{s.slug || s.headline || "Story without a headline"}</Typography>
                    <Typography noWrap sx={{ fontSize: "0.75rem", color: "text.secondary" }}>{[s.district, istStamp(Date.parse(s.at))].filter(Boolean).join(" · ")}</Typography>
                  </Box>
                  {inbox && <Button component={Link} href={`/inbox?item=${s.item_id}`} size="small" sx={{ flexShrink: 0, color: "text.primary" }}>Open</Button>}
                </Box>
              ))}
            </Panel>
            <Panel title="Top districts">
              {!shown.districts.length && <Typography sx={{ px: 2, py: 2, fontSize: "0.8125rem", color: "text.secondary" }}>No district in this period.</Typography>}
              {shown.districts.map((d, n) => (
                <Box key={d.name} sx={{ display: "flex", justifyContent: "space-between", gap: 1, px: 2, py: 1, borderTop: n ? "1px solid" : "none", borderColor: "divider", fontSize: "0.8125rem" }}>
                  <span>{d.name}</span><Box component="span" sx={{ fontWeight: 700, fontVariantNumeric: "tabular-nums" }}>{d.approved}</Box>
                </Box>
              ))}
            </Panel>
          </Box>
        </Box>
      )}
    </Loaded>
  );
}
