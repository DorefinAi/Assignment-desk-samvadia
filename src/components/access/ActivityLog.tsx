"use client";

// The log: what each person did, newest first, one page at a time. Read when it is opened or a filter changes.
import React, { useState } from "react";
import Link from "next/link";
import { Box, Button, MenuItem, TextField, Typography } from "@mui/material";
import { KeyRound, LogIn, Newspaper, RotateCw } from "lucide-react";
import { useDesk } from "@/providers/DeskProvider";
import { useLoad } from "@/hooks/useLoad";
import { api, apiEnabled } from "@/lib/api";
import { canOpen } from "@/lib/rbac";
import { istStamp } from "@/lib/ist";
import { didText, LogEntry, LogKind, logPath } from "@/lib/people";
import { EmptyState, Panel } from "@/components/common/shared";
import Loaded from "@/components/common/Loaded";

interface Page { entries: LogEntry[]; next: string | null }
const ICON: Record<LogKind, typeof LogIn> = { stories: Newspaper, users: KeyRound, signins: LogIn };
const NONE = { person: "", kind: "" as LogKind | "", from: "", to: "" };

export default function ActivityLog() {
  const { users, access } = useDesk();
  const [filter, setFilter] = useState(NONE);
  const first = useLoad<Page>(logPath(filter));
  // The pages after the first, for exactly this reading of it
  const [more, setMore] = useState<{ key: string; entries: LogEntry[]; next: string | null } | null>(null);
  const [busy, setBusy] = useState(false);
  const [moreError, setMoreError] = useState<string | null>(null);
  const extra = more?.key === first.key ? more : null;
  const entries = [...(first.data?.entries ?? []), ...(extra?.entries ?? [])];
  const next = extra ? extra.next : first.data?.next ?? null;
  const inbox = canOpen(access, "/inbox");
  const set = (patch: Partial<typeof NONE>) => { setFilter((f) => ({ ...f, ...patch })); setMoreError(null); };

  const older = async () => {
    if (!next || busy) return;
    setBusy(true);
    setMoreError(null);
    try {
      const page = await api<Page>(logPath(filter, next));
      setMore({ key: first.key, entries: [...(extra?.entries ?? []), ...page.entries], next: page.next });
    } catch (err) {
      setMoreError(err instanceof Error ? err.message : "Could not load. Try again.");
    }
    setBusy(false);
  };

  if (!apiEnabled) return <EmptyState title="Not on sample data" hint="The log is kept by the Samvadia server." />;
  const field = { size: "small" as const, sx: { minWidth: 150, flex: { xs: "1 1 140px", md: "0 0 auto" } } };
  return (
    <Panel title="Log" hint="What people did, newest first. What Samvadia does by itself is left out." action={<Button size="small" variant="outlined" startIcon={<RotateCw size={14} />} disabled={first.loading} onClick={first.reload} sx={{ flexShrink: 0, borderColor: "divider", color: "text.primary" }}>Refresh</Button>}>
      <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1, px: 2, py: 1.5, borderBottom: "1px solid", borderColor: "divider" }}>
        <TextField {...field} select label="Person" value={filter.person} onChange={(e) => set({ person: e.target.value })}>
          <MenuItem value="">Everyone</MenuItem>
          {[...users].sort((a, b) => a.name.localeCompare(b.name)).map((u) => <MenuItem key={u.id} value={u.id}>{u.name}{u.active ? "" : " (removed)"}</MenuItem>)}
        </TextField>
        <TextField {...field} select label="What" value={filter.kind} onChange={(e) => set({ kind: e.target.value as LogKind | "" })}>
          <MenuItem value="">Everything</MenuItem>
          <MenuItem value="stories">Stories and reporters</MenuItem>
          <MenuItem value="users">Users</MenuItem>
          <MenuItem value="signins">Sign-ins</MenuItem>
        </TextField>
        <TextField {...field} type="date" label="From" value={filter.from} onChange={(e) => set({ from: e.target.value })} slotProps={{ inputLabel: { shrink: true }, htmlInput: { max: filter.to || undefined } }} />
        <TextField {...field} type="date" label="To" value={filter.to} onChange={(e) => set({ to: e.target.value })} slotProps={{ inputLabel: { shrink: true }, htmlInput: { min: filter.from || undefined } }} />
        {Object.values(filter).some(Boolean) && <Button size="small" onClick={() => set(NONE)} sx={{ color: "text.primary" }}>Clear</Button>}
      </Box>
      <Loaded ready={!!first.data} error={first.error ?? moreError} onRetry={first.error ? first.reload : () => void older()} label="Loading the log">
        {!entries.length && <EmptyState title="Nothing here" hint="No one did anything that fits these filters." />}
        <Box component="ul" aria-label="Log" sx={{ listStyle: "none", m: 0, p: 0 }}>
          {entries.map((e, n) => {
            const Icon = ICON[e.kind];
            return (
              <Box component="li" key={e.id} sx={{ display: "flex", alignItems: "flex-start", gap: 1.25, px: 2, py: 1, borderTop: n ? "1px solid" : "none", borderColor: "divider" }}>
                <Box aria-hidden sx={{ color: "text.secondary", pt: "2px", flexShrink: 0 }}><Icon size={15} /></Box>
                <Typography component="div" sx={{ flex: 1, minWidth: 0, fontSize: "0.8125rem", lineHeight: 1.5, overflowWrap: "anywhere" }}>
                  <Box component="span" sx={{ fontWeight: 600 }}>{e.who}</Box> {didText(e.action)}{" "}
                  {e.what && (e.item_id && inbox ? <Box component={Link} href={`/inbox?item=${e.item_id}`} sx={{ color: "inherit", fontWeight: 600 }}>{e.what}</Box> : <Box component="span" sx={{ fontWeight: 600 }}>{e.what}</Box>)}
                  {e.detail && <Box component="span" sx={{ color: "text.secondary" }}> ({e.detail.replace(/_/g, " ")})</Box>}
                </Typography>
                <Typography component="time" dateTime={e.at} sx={{ flexShrink: 0, fontSize: "0.75rem", color: "text.secondary", fontVariantNumeric: "tabular-nums" }}>{istStamp(Date.parse(e.at))}</Typography>
              </Box>
            );
          })}
        </Box>
        {next && <Box sx={{ p: 1.5, textAlign: "center", borderTop: "1px solid", borderColor: "divider" }}><Button size="small" disabled={busy} onClick={() => void older()} sx={{ color: "text.primary" }}>{busy ? "Loading…" : "Show older"}</Button></Box>}
      </Loaded>
    </Panel>
  );
}
