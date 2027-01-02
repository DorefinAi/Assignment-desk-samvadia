"use client";

// Every approved story's folder on the newsroom drive, whatever day Intake shows. Read when the page opens, a filter
// changes, or a story gets or changes its folder (the desk hears of that anyway); nothing is asked again and again.
import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Box, Button, InputAdornment, TextField, Tooltip, Typography } from "@mui/material";
import { ChevronDown, ChevronRight, Folder, FolderOpen, FolderPen, FolderX, Inbox, Search, Server } from "lucide-react";
import { useDesk } from "@/providers/DeskProvider";
import { AttachmentKind, FtpFolder } from "@/types/desk";
import { FTP_ROOT, folderPath, locationName } from "@/lib/slug";
import { FTP_HOST } from "@/lib/rss";
import { api, apiEnabled } from "@/lib/api";
import { istStamp, shortDay } from "@/lib/ist";
import { FolderFilter, foldersOf, foldersPath, SavedFolder, SavedFolders, sizeText } from "@/lib/savedFolders";
import { useLoad } from "@/hooks/useLoad";
import { EmptyState, KIND_ICON, listFrameSx, MONO, PriorityTag } from "@/components/common/shared";
import Loaded from "@/components/common/Loaded";
import FolderDialog from "@/components/ftp/FolderDialog";
import { useCan } from "@/hooks/useCan";
import { canOpen } from "@/lib/rbac";

interface Drive { connected: boolean; free_bytes: number | null }
/** The free space changes slowly; a drive that did not answer is asked again at the next visit */
const driveFresh = (data: unknown) => ((data as Drive).connected ? 5 * 60_000 : 0);
const ROOT = apiEnabled ? "Newsroom drive" : FTP_ROOT;
const DAYS_SHOWN = 14;
const TYPING_PAUSE_MS = 350;
const SETTLE_MS = 3000;

const kindOf = (type: string | null): AttachmentKind => (["video", "image", "audio"] as const).find((k) => type?.startsWith(`${k}/`)) ?? "document";

export default function FtpPage() {
  const { folders, items, access, districts } = useDesk();
  const placeName = useMemo(() => {
    const names = new Map(districts.map((d) => [d.code, d.name]));
    return (code: string) => names.get(code) ?? locationName(code);
  }, [districts]);
  const canOpenInbox = canOpen(access, "/inbox");
  const canRename = useCan("ftp.rename");
  const [filter, setFilter] = useState<FolderFilter>(null);
  const [query, setQuery] = useState("");
  const [words, setWords] = useState("");
  const [allDays, setAllDays] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<FtpFolder | null>(null);
  useEffect(() => {
    const timer = setTimeout(() => setWords(query), TYPING_PAUSE_MS);
    return () => clearTimeout(timer);
  }, [query]);

  const drive = useLoad<Drive>("/desk/drive", "", driveFresh);
  const connected = !apiEnabled || drive.data?.connected === true;

  // Changes when a story on the desk gets, moves or loses its folder; several at once are one new reading
  const placed = useMemo(() => folders.map((f) => `${f.id}${f.path ?? ""}`).join(), [folders]);
  const [version, setVersion] = useState(placed);
  useEffect(() => {
    const timer = setTimeout(() => setVersion(placed), SETTLE_MS);
    return () => clearTimeout(timer);
  }, [placed]);
  const path = foldersPath(filter, words);
  const first = useLoad<SavedFolders>(path, version);
  const sample = useMemo(() => (apiEnabled ? null : foldersOf(folders, items, filter, words, placeName, (f) => folderPath(f.date, f.locationCode, f.slug))), [folders, items, filter, words, placeName]);
  // The tree and the totals are the same for every filter: they stay while another list is read
  const [last, setLast] = useState<SavedFolders | null>(null);
  if (first.data && first.data !== last) setLast(first.data);
  const answer = sample ?? first.data;
  const whole = answer ?? last;

  // The pages after the first. They stay when the first is read again: a story is known by its id, so none shows twice
  const [more, setMore] = useState<{ path: string; folders: SavedFolder[]; more: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<{ path: string; text: string } | null>(null);
  const moreError = failed?.path === path ? failed.text : null;
  const extra = more?.path === path ? more : null;
  const shown = [...new Map([...(answer?.folders ?? []), ...(extra?.folders ?? [])].map((f) => [f.item_id, f])).values()];
  const hasMore = extra ? extra.more : answer?.more ?? false;
  const loadMore = async () => {
    if (busy) return;
    setBusy(true);
    setFailed(null);
    try {
      const page = await api<SavedFolders>(foldersPath(filter, words, shown.length));
      setMore({ path, folders: [...(extra?.folders ?? []), ...page.folders], more: page.more });
    } catch (err) {
      setFailed({ path, text: err instanceof Error ? err.message : "Could not load. Try again." });
    }
    setBusy(false);
  };

  const days = whole?.days ?? [];
  const daysShown = allDays ? days : days.slice(0, DAYS_SHOWN);
  const districtOf = (day: string, code: string) => days.find((d) => d.date === day)?.districts.find((d) => d.code === code)?.name ?? placeName(code);

  return (
    <Box sx={{ px: { xs: 2, md: 3 }, py: 2.5, maxWidth: 1280, mx: "auto" }}>
      <Box sx={{ ...listFrameSx, display: "flex", alignItems: "center", gap: 2, px: 2, py: 1.5, mb: 2, flexWrap: "wrap" }}>
        <Box sx={{ width: 36, height: 36, borderRadius: "10px", display: "grid", placeItems: "center", backgroundColor: "action.hover" }}>
          <Server size={18} />
        </Box>
        <Box sx={{ flex: 1, minWidth: 200 }}>
          <Typography component="div" sx={{ fontSize: "0.875rem", fontWeight: 700, display: "flex", alignItems: "center", gap: 1 }}>
            Newsroom FTP
            <Box component="span" sx={{ display: "inline-flex", alignItems: "center", gap: 0.5, fontSize: "0.6875rem", fontWeight: 600, color: connected ? "success.main" : !drive.data && !drive.error ? "text.secondary" : "error.main" }}>
              <Box component="span" sx={{ width: 6, height: 6, borderRadius: "50%", backgroundColor: "currentColor" }} /> {connected ? "Connected" : drive.data ? "Not connected" : drive.error ? "Could not check" : "Checking…"}
            </Box>
          </Typography>
          <Typography sx={{ fontSize: "0.75rem", color: "text.secondary" }}>
            {apiEnabled ? "The folder of every approved story, of any day" : `${FTP_HOST}${FTP_ROOT}`}
          </Typography>
        </Box>
        <Stat label="Folders" value={whole ? String(whole.folder_count) : "–"} />
        <Stat label="Media filed" value={whole ? sizeText(whole.size_bytes) : "–"} />
        <Stat label="Disk free" value={!apiEnabled ? "1.8 TB" : drive.data?.free_bytes == null ? "–" : sizeText(drive.data.free_bytes)} />
      </Box>

      <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", md: "240px minmax(0, 1fr)" }, gap: 2, alignItems: "start" }}>
        {/* Folder tree */}
        <Box component="nav" aria-label="FTP folders by day and district" sx={{ ...listFrameSx, p: 1 }}>
          <TreeButton active={!filter} onClick={() => setFilter(null)} depth={0} icon={<FolderOpen size={15} />} label={apiEnabled ? "All stories" : FTP_ROOT.split("/").pop() ?? "desk"} count={whole?.total ?? 0} />
          {daysShown.map((d) => (
            <React.Fragment key={d.date}>
              <TreeButton active={filter?.day === d.date && !filter.district} onClick={() => setFilter({ day: d.date })} depth={1} icon={<Folder size={15} />} label={shortDay(d.date)} count={d.count} />
              {/* the districts of the day that is open: of every day they would be a list nobody reads */}
              {filter?.day === d.date && d.districts.filter((x) => x.code).map((x) => (
                <TreeButton key={x.code} active={filter.district === x.code} onClick={() => setFilter({ day: d.date, district: x.code! })} depth={2} icon={<Folder size={14} />} label={x.name ?? placeName(x.code!)} count={x.count} />
              ))}
            </React.Fragment>
          ))}
          {days.length > DAYS_SHOWN && <Button size="small" onClick={() => setAllDays((v) => !v)} aria-expanded={allDays} sx={{ ml: 1, color: "text.secondary", fontSize: "0.75rem" }}>{allDays ? "Show fewer days" : `Show all ${days.length} days`}</Button>}
        </Box>

        {/* Folder list */}
        <Box sx={{ minWidth: 0 }}>
          <Box sx={{ display: "flex", alignItems: "center", gap: 1, mb: 1.5, flexWrap: "wrap" }}>
            <Typography component="h1" sx={{ fontSize: "0.875rem", fontWeight: 700, mr: "auto", wordBreak: "break-word" }}>
              {filter ? `${ROOT} / ${shortDay(filter.day)}${filter.district ? ` / ${districtOf(filter.day, filter.district)}` : ""}` : ROOT}
            </Typography>
            <TextField
              size="small"
              placeholder="Find a slug or headline"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              sx={{ width: { xs: "100%", sm: 260 } }}
              slotProps={{ input: { startAdornment: <InputAdornment position="start"><Search size={15} /></InputAdornment> }, htmlInput: { "aria-label": "Find a folder", maxLength: 100 } }}
            />
          </Box>

          <Loaded ready={!!answer} error={first.error ?? moreError} onRetry={first.error ? first.reload : () => void loadMore()} label="Loading the folders">
            <Box sx={listFrameSx}>
              {!shown.length && <EmptyState title={words.trim() ? "No folder matches" : "No folders here yet"} hint={words.trim() ? "Search by slug, like JPR_CYBER, or a word from the headline." : "A folder is created when a story is approved in Intake."} />}
              {shown.map((folder, idx) => {
                // Only a story the desk has loaded can be renamed here; the server refuses it once Octopus has the story
                const item = items.find((i) => i.id === folder.item_id);
                const renames = canRename && item && !(apiEnabled && item.stage === "published") ? folders.find((f) => f.itemId === folder.item_id) : undefined;
                const expanded = open === folder.item_id;
                const name = folder.slug || folder.headline || "Story without a slug";
                return (
                  <Box key={folder.item_id} data-live-anchor={`folder:${folder.item_id}`} sx={{ borderTop: idx ? "1px solid" : "none", borderColor: "divider" }}>
                    <Box sx={{ display: "flex", alignItems: "center", gap: 1, px: 1.5, py: 1.25 }}>
                      <Box
                        component="button"
                        onClick={() => setOpen(expanded ? null : folder.item_id)}
                        aria-expanded={expanded}
                        aria-label={`${expanded ? "Hide" : "Show"} files in ${name}`}
                        sx={{ display: "flex", alignItems: "center", gap: 1.25, flex: 1, minWidth: 0, border: 0, background: "none", p: 0, textAlign: "left", fontFamily: "inherit", color: "text.primary", cursor: "pointer" }}
                      >
                        <Box sx={{ color: "text.secondary", display: "flex" }}>{expanded ? <ChevronDown size={16} /> : <ChevronRight size={16} />}</Box>
                        <Box sx={{ color: "text.secondary", display: "flex" }}>{expanded ? <FolderOpen size={18} /> : <Folder size={18} />}</Box>
                        <Box sx={{ minWidth: 0, flex: 1 }}>
                          <Box sx={{ display: "flex", alignItems: "center", gap: 1, flexWrap: "wrap" }}>
                            <Typography sx={{ fontFamily: MONO, fontSize: "0.8125rem", fontWeight: 700, overflowWrap: "anywhere" }}>{name}</Typography>
                            <PriorityTag priority={folder.priority} />
                            {folder.on_drive === false && (
                              <Tooltip title="This folder is not on the newsroom drive now: it was moved, renamed or deleted there, or is still being saved.">
                                <Box component="span" sx={{ display: "inline-flex", alignItems: "center", gap: 0.5, fontSize: "0.6875rem", fontWeight: 600, color: "error.main" }}><FolderX size={13} aria-hidden /> Not on the drive</Box>
                              </Tooltip>
                            )}
                          </Box>
                          {folder.headline !== name && <Typography noWrap sx={{ fontSize: "0.75rem", color: "text.secondary" }}>{folder.headline}</Typography>}
                        </Box>
                      </Box>
                      <Box sx={{ display: { xs: "none", sm: "block" }, textAlign: "right", flexShrink: 0, mr: 1 }}>
                        <Typography sx={{ fontSize: "0.75rem" }}>{[`${folder.files.length} ${folder.files.length === 1 ? "file" : "files"}`, folder.district].filter(Boolean).join(" · ")}</Typography>
                        <Typography sx={{ fontSize: "0.6875rem", color: "text.secondary" }}>{folder.approved_at ? `Approved ${istStamp(Date.parse(folder.approved_at))}` : `Received ${istStamp(Date.parse(folder.received_at))}`}</Typography>
                      </Box>
                      {renames && (
                        <Button size="small" variant="outlined" onClick={() => setRenaming(renames)} startIcon={<FolderPen size={14} />} sx={{ minHeight: 32, flexShrink: 0, borderColor: "divider", color: "text.primary" }}>
                          Rename or move
                        </Button>
                      )}
                    </Box>

                    {expanded && (
                      <Box sx={{ px: 1.5, pb: 1.5, pl: { xs: 1.5, sm: 7 } }}>
                        <Typography sx={{ fontFamily: MONO, fontSize: "0.6875rem", color: "text.secondary", mb: 0.75, wordBreak: "break-all" }}>{folder.folder}</Typography>
                        <Box sx={{ borderRadius: "8px", border: "1px solid", borderColor: "divider" }}>
                          {!folder.files.length && <Typography sx={{ px: 1.5, py: 1, fontSize: "0.75rem", color: "text.secondary" }}>No files saved from messages.</Typography>}
                          {folder.files.map((file, n) => {
                            const Icon = KIND_ICON[kindOf(file.content_type)];
                            return <FileRow key={`${file.name}-${n}`} icon={<Icon size={14} />} name={file.name || "File"} size={file.size_bytes == null ? "" : sizeText(file.size_bytes)} />;
                          })}
                        </Box>
                        {canOpenInbox && (
                          <Button component={Link} href={`/inbox?item=${folder.item_id}`} size="small" startIcon={<Inbox size={14} />} sx={{ mt: 1, color: "text.primary" }}>
                            Open story in intake
                          </Button>
                        )}
                      </Box>
                    )}
                  </Box>
                );
              })}
              {hasMore && <Box sx={{ p: 1.5, textAlign: "center", borderTop: "1px solid", borderColor: "divider" }}><Button size="small" disabled={busy} onClick={() => void loadMore()} sx={{ color: "text.primary" }}>{busy ? "Loading…" : "Show more"}</Button></Box>}
            </Box>
          </Loaded>
        </Box>
      </Box>

      {renaming && <FolderDialog folder={renaming} onClose={() => setRenaming(null)} />}
    </Box>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <Box sx={{ textAlign: "right" }}>
      <Typography sx={{ fontSize: "0.9375rem", fontWeight: 700, fontVariantNumeric: "tabular-nums" }}>{value}</Typography>
      <Typography sx={{ fontSize: "0.6875rem", color: "text.secondary" }}>{label}</Typography>
    </Box>
  );
}

function TreeButton({ active, onClick, depth, icon, label, count }: { active: boolean; onClick: () => void; depth: number; icon: React.ReactNode; label: string; count: number }) {
  return (
    <Box
      component="button"
      onClick={onClick}
      aria-current={active ? "true" : undefined}
      sx={{
        display: "flex",
        alignItems: "center",
        gap: 1,
        width: "100%",
        py: 0.75,
        pr: 1,
        pl: 1 + depth * 1.75,
        border: 0,
        borderRadius: "6px",
        fontFamily: "inherit",
        fontSize: "0.8125rem",
        fontWeight: active ? 600 : 400,
        textAlign: "left",
        cursor: "pointer",
        color: active ? "text.primary" : "text.secondary",
        backgroundColor: active ? "action.selected" : "transparent",
        "&:hover": { backgroundColor: active ? "action.selected" : "action.hover", color: "text.primary" },
      }}
    >
      <Box sx={{ display: "flex", color: "text.secondary" }}>{icon}</Box>
      <Box component="span" sx={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
        {label}
      </Box>
      <Box component="span" sx={{ fontSize: "0.6875rem", fontVariantNumeric: "tabular-nums" }}>{count}</Box>
    </Box>
  );
}

function FileRow({ icon, name, size }: { icon: React.ReactNode; name: string; size: string }) {
  return (
    <Box sx={{ display: "flex", alignItems: "center", gap: 1, px: 1.25, py: 0.75, "& + &": { borderTop: "1px solid", borderColor: "divider" } }}>
      <Box sx={{ color: "text.secondary", display: "flex" }}>{icon}</Box>
      <Typography sx={{ fontFamily: MONO, fontSize: "0.75rem", flex: 1, minWidth: 0, overflowWrap: "anywhere" }}>{name}</Typography>
      <Typography sx={{ fontSize: "0.6875rem", color: "text.secondary", fontVariantNumeric: "tabular-nums", flexShrink: 0 }}>{size}</Typography>
    </Box>
  );
}
