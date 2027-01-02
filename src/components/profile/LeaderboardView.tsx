"use client";

import React, { useState } from "react";
import Link from "next/link";
import { Box, Typography } from "@mui/material";
import { Trophy } from "lucide-react";
import { useCan } from "@/hooks/useCan";
import { useLoad } from "@/hooks/useLoad";
import { Leaderboard, Period } from "@/lib/people";
import { ROLE_META } from "@/lib/rbac";
import { EmptyState, Panel } from "@/components/common/shared";
import Loaded from "@/components/common/Loaded";
import PeriodPicker from "./PeriodPicker";

/** Who approved the most stories. A bar behind nothing else than the number it stands for. */
export default function LeaderboardView() {
  const [period, setPeriod] = useState<Period>("week");
  const { data, error, reload } = useLoad<Leaderboard>(`/desk/leaderboard?period=${period}`);
  const mayOpen = useCan("access.manage");
  const most = Math.max(1, ...(data?.people.map((p) => p.approved) ?? []));
  return (
    <Panel title="Stories approved" hint="Each story counts once, for who approved it last. Withdrawn stories do not count." action={<PeriodPicker value={period} onChange={setPeriod} />} sx={{ "& > div:first-of-type": { flexWrap: "wrap" } }}>
      <Loaded ready={!!data} error={error} onRetry={reload} label="Loading the leaderboard">
        {data && !data.people.some((p) => p.approved) && <EmptyState title="Nobody has approved a story yet" hint="The first approval in this period starts the list." />}
        {data && data.people.some((p) => p.approved) && (
          <Box component="ol" sx={{ listStyle: "none", m: 0, p: 0 }}>
            {data.people.map((p, n) => {
              const top = p.approved > 0 && p.place <= 3;
              const me = p.user_id === data.me;
              const name = <>{p.name}{me && <Box component="span" sx={{ color: "text.secondary", fontWeight: 400 }}> (you)</Box>}</>;
              return (
                <Box component="li" key={p.user_id} sx={{ display: "grid", gridTemplateColumns: { xs: "40px minmax(0, 1fr) 44px", sm: "40px minmax(0, 220px) minmax(0, 1fr) 44px" }, alignItems: "center", gap: 1.5, px: 2, py: 1.25, borderTop: n ? "1px solid" : "none", borderColor: "divider", backgroundColor: me ? "action.hover" : undefined }}>
                  <Box sx={{ display: "flex", alignItems: "center", gap: 0.5, fontSize: "0.875rem", fontWeight: top ? 700 : 400, color: top ? "text.primary" : "text.secondary", fontVariantNumeric: "tabular-nums" }}>
                    {p.approved ? p.place : "–"}{top && <Trophy size={14} aria-hidden />}
                  </Box>
                  <Box sx={{ minWidth: 0 }}>
                    <Typography noWrap sx={{ fontSize: "0.875rem", fontWeight: 600 }}>
                      {mayOpen || me ? <Box component={Link} href={me ? "/profile" : `/profile?user=${p.user_id}`} sx={{ color: "inherit", textDecoration: "none", "&:hover": { textDecoration: "underline" } }}>{name}</Box> : name}
                    </Typography>
                    <Typography sx={{ fontSize: "0.6875rem", color: "text.secondary" }}>{ROLE_META[p.role].label}</Typography>
                  </Box>
                  <Box aria-hidden sx={{ display: { xs: "none", sm: "block" }, height: 10 }}><Box sx={{ width: `${(p.approved / most) * 100}%`, height: "100%", borderRadius: "0 4px 4px 0", backgroundColor: "text.primary" }} /></Box>
                  <Typography sx={{ textAlign: "right", fontSize: "0.9375rem", fontWeight: 700, fontVariantNumeric: "tabular-nums" }}>{p.approved}</Typography>
                </Box>
              );
            })}
          </Box>
        )}
      </Loaded>
    </Panel>
  );
}
