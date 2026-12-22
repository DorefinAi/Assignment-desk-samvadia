"use client";

// Pick a story's footage by hand: search the district's folders (FootageSearchPane) or browse the FTP read-only
// (GET /desk/ftp/browse), then save the folder or file with PUT /desk/items/{id}/footage. Nothing on the FTP changes; only the story remembers the folder.
// FootagePickerDialog is the same picker without a story, for New story: the caller says what "use" does.
import React, { useCallback, useEffect, useState } from "react";
import { Box, Button, ButtonBase, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, Typography } from "@mui/material";
import { ChevronRight, CornerLeftUp, File, Folder } from "lucide-react";
import { FootageSearch, FootageSearchQuery, FtpListing, IntakeItem } from "@/types/desk";
import { useDesk } from "@/providers/DeskProvider";
import { istStamp } from "@/lib/ist";
import { MONO } from "@/components/common/shared";
import { megabytes } from "./footageMeta";
import FootageSearchPane from "./FootageSearchPane";

const parentOf = (path: string) => path.replace(/\/+$/, "").replace(/\/[^/]*$/, "") || "/";
const join = (path: string, name: string) => `${path.replace(/\/+$/, "")}/${name}`;

type Result = { path: string; listing?: FtpListing; error?: string };

/** A story's Pick folder: saves the choice on the story */
export default function FtpPickerDialog({ item, onClose }: { item: IntakeItem; onClose: () => void }) {
  const { setFootage, searchFootage } = useDesk();
  const files = item.footage?.files ?? [];
  const search = useCallback((query: FootageSearchQuery) => searchFootage(item.id, query), [searchFootage, item.id]);
  return (
    <FootagePickerDialog
      searchKey={item.id}
      ownDistrict={item.district?.code ?? ""}
      current={item.footage?.path ?? null}
      currentFile={files.length === 1 ? files[0].name : null}
      search={search}
      onSave={(path) => setFootage(item.id, path)}
      onClose={onClose}
      dayLabel={"Story\u2019s day"}
    />
  );
}

interface FootagePickerDialogProps {
  /** Which story it is for (its id, or "new") */
  searchKey: string;
  /** The story's district code, or "" */
  ownDistrict: string;
  /** The folder or file chosen now; null for none */
  current: string | null;
  /** When the footage is one file, its name (the browse view then opens on the folder that holds it) */
  currentFile?: string | null;
  search: (query: FootageSearchQuery) => Promise<FootageSearch>;
  /** Use this path (null: clear). Resolves to an error to show, or null when done; the dialog then closes. */
  onSave: (path: string | null) => Promise<string | null>;
  onClose: () => void;
  /** Under the title */
  intro?: string;
  /** Name of the narrowest date choice in Search; "Today" for a story not made yet */
  dayLabel?: string;
}

export function FootagePickerDialog({ searchKey, ownDistrict, current, currentFile = null, search, onSave, onClose, dayLabel, intro = "Find the folder or file that holds this story\u2019s footage, then use it. The FTP is only read, never changed." }: FootagePickerDialogProps) {
  const { browseFtp, districts } = useDesk();
  const districtFolder = districts.find((d) => d.code === ownDistrict)?.ftpFolder ?? null;
  // The saved footage may be a single file (picked from search): browse from the folder that holds it
  const files = currentFile ? [{ name: currentFile }] : [];
  const isFile = !!current && files.length === 1 && current.endsWith(`/${files[0].name}`);
  const [path, setPath] = useState((isFile ? parentOf(current) : current) ?? districtFolder ?? "/");
  // Until the desk moves, that folder is only where the file sits: one click must not swap the file for all of it
  const [moved, setMoved] = useState(false);
  const holdingFile = isFile && !moved;
  // A story that already has a folder opens on it; one without opens on search
  const [mode, setMode] = useState<"search" | "browse">(current ? "browse" : "search");
  // Search is mounted the first time it is opened (not before: it would search the FTP unseen), then kept
  const [searchOpened, setSearchOpened] = useState(mode === "search");
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<Result | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  useEffect(() => {
    if (mode !== "browse") return; // no FTP listing while the desk is searching
    let live = true;
    browseFtp(path).then(
      (listing) => live && setResult({ path, listing }),
      (err: unknown) => live && setResult({ path, error: err instanceof Error ? err.message : "Could not read the FTP." })
    );
    return () => {
      live = false;
    };
  }, [browseFtp, path, attempt, mode]);

  const loading = result?.path !== path;
  const entries = [...(result?.listing?.entries ?? [])].sort((a, b) => Number(b.dir) - Number(a.dir) || a.name.localeCompare(b.name));
  const fileCount = entries.filter((e) => !e.dir).length;
  const crumbs = path.split("/").filter(Boolean);

  const go = (next: string) => {
    setSaveError(null);
    setMoved(true);
    setPath(next);
  };

  const save = async (next: string | null) => {
    setSaving(true);
    setSaveError(null);
    const error = await onSave(next);
    setSaving(false);
    if (error) setSaveError(error);
    else onClose();
  };

  const rowSx = { display: "flex", alignItems: "center", gap: 1.25, width: "100%", px: 1.5, py: 1, textAlign: "left", fontFamily: "inherit", fontSize: "0.8125rem", borderTop: "1px solid", borderColor: "divider" };

  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="sm" slotProps={{ paper: { sx: { borderRadius: "16px" } } }}>
      <DialogTitle sx={{ fontSize: "1rem", fontWeight: 700, pb: 0.5 }}>Pick the footage</DialogTitle>
      <DialogContent>
        <Typography sx={{ fontSize: "0.8125rem", color: "text.secondary", mb: 1.5 }}>{intro}</Typography>

        <Box role="group" aria-label="How to find the footage" sx={{ display: "flex", gap: 0.75, mb: 1.5 }}>
          {(["search", "browse"] as const).map((m) => (
            <Button key={m} size="small" variant={mode === m ? "contained" : "outlined"} aria-pressed={mode === m} onClick={() => { setSaveError(null); setMode(m); if (m === "search") setSearchOpened(true); }} sx={mode === m ? undefined : { borderColor: "divider", color: "text.primary" }}>
              {m === "search" ? "Search" : "Browse folders"}
            </Button>
          ))}
        </Box>

        {/* Kept mounted while browsing: back on Search, the words and results are still there and the FTP is not asked again */}
        {searchOpened && (
          <Box hidden={mode !== "search"}>
            <FootageSearchPane searchKey={searchKey} ownDistrict={ownDistrict} search={search} saving={saving} onUse={(next) => save(next)} onOpen={(next) => { go(next); setMode("browse"); }} dayLabel={dayLabel} />
          </Box>
        )}
        {mode === "browse" && (
          <>
        {holdingFile && (
          <Typography sx={{ mb: 1, fontSize: "0.75rem", color: "text.secondary", wordBreak: "break-all" }}>
            Saved now: the file {files[0].name}. To use a whole folder instead, open that folder first.
          </Typography>
        )}

        <Box component="nav" aria-label="Folder path" sx={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: 0.25, mb: 1, fontFamily: MONO, fontSize: "0.75rem" }}>
          <ButtonBase onClick={() => go("/")} sx={{ px: 0.5, borderRadius: "4px", fontFamily: "inherit", fontWeight: path === "/" ? 700 : 400 }}>
            FTP
          </ButtonBase>
          {crumbs.map((name, i) => {
            const to = "/" + crumbs.slice(0, i + 1).join("/");
            const last = i === crumbs.length - 1;
            return (
              <React.Fragment key={to}>
                <ChevronRight size={12} aria-hidden />
                <ButtonBase onClick={() => go(to)} aria-current={last ? "location" : undefined} sx={{ px: 0.5, borderRadius: "4px", fontFamily: "inherit", fontWeight: last ? 700 : 400, wordBreak: "break-all" }}>
                  {name}
                </ButtonBase>
              </React.Fragment>
            );
          })}
        </Box>

        <Box sx={{ border: "1px solid", borderColor: "divider", borderRadius: "8px", overflow: "hidden", height: { xs: 300, sm: 340 }, overflowY: "auto" }} aria-busy={loading}>
          {path !== "/" && (
            <ButtonBase onClick={() => go(parentOf(path))} sx={{ ...rowSx, borderTop: "none", color: "text.secondary" }}>
              <CornerLeftUp size={16} /> Up one folder
            </ButtonBase>
          )}
          {loading ? (
            <Box sx={{ display: "grid", placeItems: "center", py: 6 }}>
              <CircularProgress size={22} color="inherit" aria-label="Loading folder" />
            </Box>
          ) : result?.error ? (
            <Box sx={{ px: 2, py: 4, textAlign: "center" }}>
              <Typography sx={{ fontSize: "0.8125rem", fontWeight: 600 }}>Couldn&apos;t open this folder</Typography>
              <Typography sx={{ fontSize: "0.75rem", color: "text.secondary", mt: 0.5 }}>{result.error}</Typography>
              <Box sx={{ mt: 1.5, display: "flex", gap: 1, justifyContent: "center" }}>
                <Button size="small" variant="outlined" onClick={() => setAttempt((n) => n + 1)} sx={{ borderColor: "divider", color: "text.primary" }}>
                  Try again
                </Button>
                {path !== "/" && (
                  <Button size="small" onClick={() => go("/")} sx={{ color: "text.primary" }}>
                    Go to the top
                  </Button>
                )}
              </Box>
            </Box>
          ) : entries.length === 0 ? (
            <Typography sx={{ px: 2, py: 4, textAlign: "center", fontSize: "0.8125rem", color: "text.secondary" }}>This folder is empty.</Typography>
          ) : (
            entries.map((e) =>
              e.dir ? (
                <ButtonBase key={e.name} onClick={() => go(join(path, e.name))} sx={{ ...rowSx, "&:hover": { backgroundColor: "action.hover" } }}>
                  <Folder size={16} aria-hidden />
                  <Box component="span" sx={{ flex: 1, minWidth: 0, fontWeight: 500, wordBreak: "break-all" }}>
                    {e.name}
                  </Box>
                  <ChevronRight size={14} aria-hidden />
                </ButtonBase>
              ) : (
                <Box key={e.name} sx={{ ...rowSx, color: "text.secondary" }}>
                  <File size={16} aria-hidden />
                  <Box component="span" sx={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", color: "text.primary" }} title={e.name}>
                    {e.name}
                  </Box>
                  <Box component="span" sx={{ fontVariantNumeric: "tabular-nums", flexShrink: 0 }}>{e.bytes !== null ? megabytes(e.bytes) : ""}</Box>
                  <Box component="span" sx={{ fontVariantNumeric: "tabular-nums", flexShrink: 0, display: { xs: "none", sm: "inline" } }}>
                    {e.modified ? istStamp(new Date(e.modified).getTime()) : ""}
                  </Box>
                </Box>
              )
            )
          )}
        </Box>

        <Typography sx={{ mt: 1, fontSize: "0.75rem", color: "text.secondary" }}>
          {path === "/" ? "Open a district folder first." : loading || result?.error ? " " : `${fileCount} ${fileCount === 1 ? "file" : "files"} in this folder.`}
        </Typography>
          </>
        )}
        {saveError && (
          <Typography role="alert" sx={{ mt: 0.5, fontSize: "0.8125rem", color: "error.main" }}>
            {saveError}
          </Typography>
        )}
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2.5, flexWrap: "wrap", gap: 1 }}>
        {current && (
          <Button onClick={() => save(null)} disabled={saving} sx={{ color: "text.primary", mr: "auto" }}>
            Clear folder
          </Button>
        )}
        <Button onClick={onClose} sx={{ color: "text.primary" }}>
          Cancel
        </Button>
        {mode === "browse" && (
          <Button variant="contained" onClick={() => save(path)} disabled={saving || loading || !!result?.error || path === "/" || holdingFile}>
            {saving ? "Saving" : "Use this folder"}
          </Button>
        )}
      </DialogActions>
    </Dialog>
  );
}
