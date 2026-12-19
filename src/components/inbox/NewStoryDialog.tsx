"use client";

// New story (owner, 19 Dec 2026): for stories from a WhatsApp group the API cannot read. The desk types or pastes the
// story, picks the reporter, adds the files (Attach, or drop them on the dialog) and/or points at the footage folder
// on the newsroom drive (Pick folder). Create makes the story (POST /desk/items, one client_id per open dialog so a
// double click never makes two), opens an upload record for every file at once, then sends the files in parts
// (lib/uploads.ts), one file at a time, with progress.
// The story exists once Create succeeds: a file that fails can be retried or removed, and closing while files are on
// their way asks first. The dialog lives in NewStoryProvider on the inbox page, not in the toolbar, so switching
// between the computer and phone toolbars never closes it or stops an upload. Same dialog conventions as
// FtpPickerDialog and RejectDialog.
import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { Alert, Autocomplete, Box, Button, CircularProgress, Dialog, DialogActions, DialogContent, DialogContentText, DialogTitle, IconButton, LinearProgress, MenuItem, TextField, Tooltip, Typography, useMediaQuery, useTheme } from "@mui/material";
import { FolderOpen, Paperclip, Plus, RotateCcw, Upload, X } from "lucide-react";
import { AttachmentKind, Priority } from "@/types/desk";
import { useDesk } from "@/providers/DeskProvider";
import { ReporterOption } from "@/providers/deskContext";
import { useCan } from "@/hooks/useCan";
import { CATEGORIES, LOCATIONS, normaliseSlug, slugError } from "@/lib/slug";
import { cancelUpload, cancelUploadsQuietly, fileExtension, fileSize, isAllowedFile, refusedFilesMessage, startUpload, UPLOAD_ACCEPT, UploadAborted, uploadFile, UploadInfo } from "@/lib/uploads";
import { deskUploadHttp } from "@/lib/deskUploadHttp";
import { KIND_ICON, MONO, PRIORITY_LABEL } from "@/components/common/shared";
import { FootagePickerDialog } from "./FtpPickerDialog";
import { plural } from "./threadModel";

// ─── Where the dialog lives ──────────────────────────────────────────────────

/** open(), or null when this person can't make stories (no Approve permission, or demo data) */
const NewStoryContext = createContext<(() => void) | null>(null);

/** Holds the New story dialog for the inbox page. Both toolbar buttons only call open(), so the dialog and its
 *  uploads outlive the toolbar switching layout at the md breakpoint. */
export function NewStoryProvider({ onCreated, children }: { onCreated: (id: string) => void; children: React.ReactNode }) {
  const { live } = useDesk();
  const canReview = useCan("intake.review");
  // Each opening is a new dialog (fresh fields, a new client_id)
  const [session, setSession] = useState(0);
  const [open, setOpen] = useState(false);
  const isOpen = useRef(false);
  const created = useRef(onCreated);
  useEffect(() => {
    created.current = onCreated;
  }, [onCreated]);
  const show = useCallback(() => {
    if (isOpen.current) return;
    isOpen.current = true;
    setSession((n) => n + 1);
    setOpen(true);
  }, []);
  const close = useCallback(() => {
    isOpen.current = false;
    setOpen(false);
  }, []);
  const opened = useCallback((id: string) => created.current(id), []);
  return (
    <NewStoryContext.Provider value={canReview && live ? show : null}>
      {children}
      {open && <NewStoryDialog key={session} onClose={close} onCreated={opened} />}
    </NewStoryContext.Provider>
  );
}

/** "+ New story" in the inbox header, for people who can approve. compact: an icon button (phones). */
export function NewStoryButton({ compact = false }: { compact?: boolean }) {
  const open = useContext(NewStoryContext);
  if (!open) return null;
  return compact ? (
    <Tooltip title="New story">
      <IconButton onClick={open} aria-label="New story" aria-haspopup="dialog" sx={{ width: 40, height: 40, flexShrink: 0, borderRadius: "12px", backgroundColor: "primary.main", color: "primary.contrastText", "&:hover": { backgroundColor: "primary.dark" } }}>
        <Plus size={18} aria-hidden />
      </IconButton>
    </Tooltip>
  ) : (
    <Button variant="contained" onClick={open} aria-haspopup="dialog" startIcon={<Plus size={16} aria-hidden />} sx={{ height: 40, px: 1.75, borderRadius: "12px", fontWeight: 700, flexShrink: 0, whiteSpace: "nowrap", boxShadow: "none" }}>
      New story
    </Button>
  );
}

// ─── The dialog ──────────────────────────────────────────────────────────────

type FileState = "waiting" | "sending" | "joining" | "sent" | "failed";

interface FileRow {
  key: string;
  file: File;
  state: FileState;
  /** Bytes the backend has */
  sent: number;
  error: string | null;
  /** Kept after a failure, so Retry sends only the missing parts and Remove can cancel it on the backend */
  uploadId: string | null;
  /** The record opened at Create, used once for the first send (no second request for it) */
  record: UploadInfo | null;
  /** Said under the file, e.g. why Remove left it ("already on the story") */
  note: string | null;
  removing: boolean;
}

const VIDEO = new Set(["mp4", "mov", "m4v", "3gp", "mkv", "avi", "webm", "mts"]);
const AUDIO = new Set(["mp3", "m4a", "aac", "wav", "ogg", "opus", "amr"]);
const kindOf = (name: string): AttachmentKind => {
  const ext = fileExtension(name);
  return VIDEO.has(ext) ? "video" : AUDIO.has(ext) ? "audio" : "image";
};

/** crypto.randomUUID needs a secure page (https or localhost); a desk opened over plain http on the LAN gets the same
 *  shape from getRandomValues */
function newClientId(): string {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

const fileKey = (f: File) => `${f.name}|${f.size}|${f.lastModified}`;
const errorText = (err: unknown, fallback: string) => (err instanceof Error && err.message ? err.message : fallback);
/** Still on its way: closing now would leave it half sent */
const inFlight = (r: FileRow) => r.state === "sending" || r.state === "joining";

interface NewStoryDialogProps {
  onClose: () => void;
  /** The story was made: open it in the inbox */
  onCreated: (id: string) => void;
}

type Confirm = "stop" | "discard" | null;

export default function NewStoryDialog({ onClose, onCreated }: NewStoryDialogProps) {
  const desk = useDesk();
  const theme = useTheme();
  const phone = useMediaQuery(theme.breakpoints.down("sm"), { noSsr: true });

  const [clientId] = useState(newClientId);
  const [reporter, setReporter] = useState<ReporterOption | null>(null);
  const [headline, setHeadline] = useState("");
  const [body, setBody] = useState("");
  const [district, setDistrict] = useState("");
  const [category, setCategory] = useState("");
  const [priority, setPriority] = useState<Priority>("normal");
  const [slug, setSlug] = useState("");
  const [footagePath, setFootagePath] = useState<string | null>(null);
  // Required-field messages show once the desk has tried to create (not in red the moment the dialog opens)
  const [tried, setTried] = useState(false);

  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [itemId, setItemId] = useState<string | null>(null);
  const itemIdRef = useRef<string | null>(null);

  const [rows, setRowsState] = useState<FileRow[]>([]);
  const rowsRef = useRef<FileRow[]>([]);
  const setRows = useCallback((fn: (rows: FileRow[]) => FileRow[]) => {
    rowsRef.current = fn(rowsRef.current);
    setRowsState(rowsRef.current);
  }, []);
  const patchRow = useCallback((key: string, patch: Partial<FileRow>) => setRows((list) => list.map((r) => (r.key === key ? { ...r, ...patch } : r))), [setRows]);

  const [refused, setRefused] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [picking, setPicking] = useState(false);
  const [confirm, setConfirm] = useState<Confirm>(null);

  const fileInput = useRef<HTMLInputElement>(null);
  const reporterInput = useRef<HTMLInputElement>(null);
  const headlineInput = useRef<HTMLTextAreaElement>(null);
  /** One for the dialog's life: closing it stops the file on its way */
  const abort = useRef(new AbortController());
  const busy = useRef(false);
  const done = useRef(false);
  useEffect(() => {
    const ctl = abort.current;
    return () => ctl.abort();
  }, []);

  const districtOptions = desk.districts.length > 0 ? desk.districts.map((d) => ({ code: d.code, name: d.name })) : LOCATIONS;
  const reporterError = tried && !reporter ? "Pick the reporter to build the slug." : null;
  const headlineError = tried && !headline.trim() ? "A headline is needed before approval." : null;
  const slugProblem = slug ? slugError(slug, district) : null;
  const created = itemId !== null;
  // A Create that failed may still have saved the story: the fields stay as sent, so "Try again" (same client_id)
  // either makes it or opens the one already saved, and an edit can never be silently ignored
  const createFailed = !created && createError !== null;
  const locked = created || creating || createFailed;

  const failedCount = rows.filter((r) => r.state === "failed").length;
  const sentCount = rows.filter((r) => r.state === "sent").length;
  const moving = rows.some((r) => inFlight(r) || (created && r.state === "waiting"));
  const dirty = !!reporter || !!headline.trim() || !!body.trim() || !!district || !!category || priority !== "normal" || !!slug || !!footagePath || rows.length > 0;

  /** Close and open the story in the inbox, with the desk's notice. Unfinished uploads are freed on the server. */
  const finish = useCallback(
    (id: string) => {
      if (done.current) return;
      done.current = true;
      abort.current.abort();
      const unfinished = rowsRef.current.filter((r) => r.state !== "sent");
      cancelUploadsQuietly(deskUploadHttp, unfinished.flatMap((r) => (r.uploadId ? [r.uploadId] : [])));
      const notSent = unfinished.length;
      desk.announce(notSent ? `Story created. The story is saved; ${plural(notSent, "file")} not sent.` : "Story created", notSent ? "warning" : "success");
      onCreated(id);
      onClose();
    },
    [desk, onCreated, onClose]
  );

  /** Every file sent: close. A failed one keeps the dialog open for Retry or Remove. */
  const settle = useCallback(() => {
    const id = itemIdRef.current;
    if (!id || busy.current) return;
    const list = rowsRef.current;
    if (list.some((r) => r.state === "waiting" || inFlight(r) || r.removing)) return;
    if (list.every((r) => r.state === "sent")) finish(id);
  }, [finish]);

  /** One loop does all the talking to the backend, so nothing races: first an upload record for every file that has
   *  none (at Create that is all of them, before any part goes up), then the next waiting file's parts. Repeats until
   *  no file is waiting. */
  const pump = useCallback(async () => {
    const id = itemIdRef.current;
    if (!id || busy.current || done.current) return;
    busy.current = true;
    const signal = abort.current.signal;
    try {
      for (;;) {
        for (const r of rowsRef.current.filter((x) => x.state === "waiting" && !x.uploadId && !x.removing)) {
          if (done.current) return;
          try {
            const info = await startUpload(deskUploadHttp, id, r.file);
            if (rowsRef.current.some((x) => x.key === r.key)) patchRow(r.key, { uploadId: info.upload_id, record: info });
            else cancelUploadsQuietly(deskUploadHttp, [info.upload_id]); // removed while its record was being opened
          } catch (err) {
            if (signal.aborted) return;
            patchRow(r.key, { state: "failed", error: errorText(err, "The file could not be registered.") });
          }
        }
        const next = rowsRef.current.find((r) => r.state === "waiting" && !r.removing);
        if (!next || done.current) break;
        patchRow(next.key, { state: "sending", error: null, note: null });
        try {
          await uploadFile(deskUploadHttp, id, next.file, signal, next.record ?? next.uploadId, {
            onProgress: (sent) => patchRow(next.key, { sent }),
            onUploadId: (uploadId) => patchRow(next.key, { uploadId, record: null }),
            onPhase: (phase) => patchRow(next.key, { state: phase === "joining" ? "joining" : "sending" }),
          });
          patchRow(next.key, { state: "sent", sent: next.file.size, record: null });
        } catch (err) {
          if (err instanceof UploadAborted || signal.aborted) return;
          patchRow(next.key, { state: "failed", record: null, error: errorText(err, "The file could not be sent.") });
        }
      }
    } finally {
      busy.current = false;
    }
    settle();
  }, [patchRow, settle]);

  const addFiles = (list: FileList | File[] | null) => {
    if (!list) return;
    const files = Array.from(list);
    const bad = files.filter((f) => !isAllowedFile(f.name)).map((f) => f.name);
    setRefused(refusedFilesMessage(bad));
    const have = new Set(rowsRef.current.map((r) => fileKey(r.file)));
    const fresh = files.filter((f) => isAllowedFile(f.name) && !have.has(fileKey(f)));
    if (fresh.length === 0) return;
    setRows((rs) => [...rs, ...fresh.map((file) => ({ key: `${fileKey(file)}#${Math.random().toString(36).slice(2, 8)}`, file, state: "waiting" as const, sent: 0, error: null, uploadId: null, record: null, note: null, removing: false }))]);
    // After Create, a file added later goes straight up
    void pump();
  };

  const retry = (key: string) => {
    patchRow(key, { state: "waiting", error: null, note: null });
    void pump();
  };

  const remove = async (row: FileRow) => {
    if (row.state !== "waiting" && row.state !== "failed") return;
    if (!row.uploadId) {
      setRows((rs) => rs.filter((r) => r.key !== row.key));
      settle();
      return;
    }
    patchRow(row.key, { removing: true, note: null });
    const out = await cancelUpload(deskUploadHttp, row.uploadId);
    if (out.removed) setRows((rs) => rs.filter((r) => r.key !== row.key));
    // 409: the file is already on the story. It stays in the list and says so.
    else if (out.onStory) patchRow(row.key, { removing: false, state: "sent", sent: row.file.size, error: null, note: out.message });
    else patchRow(row.key, { removing: false, note: out.message });
    settle();
  };

  const create = async () => {
    setTried(true);
    if (!reporter) {
      reporterInput.current?.focus();
      return;
    }
    if (!headline.trim()) {
      headlineInput.current?.focus();
      return;
    }
    if (slugProblem) return;
    if (itemIdRef.current) {
      void pump();
      return;
    }
    setCreating(true);
    setCreateError(null);
    const res = await desk.createStory({ clientId, reporterId: reporter.id, headline, body, districtCode: district || null, category: category || null, priority, slug: slug ? normaliseSlug(slug) : null, footagePath });
    setCreating(false);
    if (!res.ok) {
      setCreateError(res.error);
      return;
    }
    itemIdRef.current = res.id;
    setItemId(res.id);
    void pump();
  };

  /** Cancel, the X and Close close at once before Create; Escape or a click outside asks first when anything was
   *  typed or attached. After Create, closing opens the story (asking first while files are on their way). */
  const requestClose = (why: "button" | "escapeKeyDown" | "backdropClick") => {
    if (creating) return;
    if (moving) setConfirm("stop");
    else if (itemIdRef.current) finish(itemIdRef.current);
    else if (why !== "button" && dirty) setConfirm("discard");
    else onClose();
  };

  const stopAndClose = () => {
    setConfirm(null);
    abort.current.abort();
    const id = itemIdRef.current;
    if (id) finish(id);
    else onClose();
  };

  // Drag and drop anywhere on the dialog
  const hasFiles = (e: React.DragEvent) => Array.from(e.dataTransfer.types).includes("Files");
  const dragProps = {
    onDragEnter: (e: React.DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      setDragging(true);
    },
    onDragOver: (e: React.DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = "copy";
    },
    onDragLeave: (e: React.DragEvent) => {
      if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false);
    },
    onDrop: (e: React.DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      setDragging(false);
      addFiles(e.dataTransfer.files);
    },
  };

  const showDone = created && !moving && failedCount > 0;
  const primaryLabel = creating ? "Creating story" : createFailed ? "Try again" : !created ? "Create story" : moving ? "Sending files" : showDone ? "Done" : "Create story";

  return (
    <>
      <Dialog
        open
        onClose={(_, why) => requestClose(why)}
        fullWidth
        maxWidth="sm"
        fullScreen={phone}
        aria-labelledby="new-story-title"
        slotProps={{ paper: { sx: { borderRadius: phone ? 0 : "16px", position: "relative" }, ...dragProps } }}
      >
        <DialogTitle id="new-story-title" sx={{ fontSize: "1rem", fontWeight: 700, pb: 0.5, pr: 6 }}>
          New story
          <IconButton onClick={() => requestClose("button")} aria-label="Close" disabled={creating} sx={{ position: "absolute", right: 12, top: 10, color: "text.secondary" }}>
            <X size={18} />
          </IconButton>
        </DialogTitle>
        <DialogContent>
          <Typography sx={{ fontSize: "0.8125rem", color: "text.secondary", mb: 2 }}>
            For a story from a WhatsApp group: type or paste it, then add its files or point at its footage folder.
          </Typography>

          <Box sx={{ display: "flex", flexDirection: "column", gap: 1.75 }}>
            <Autocomplete
              options={desk.reporters}
              value={reporter}
              onChange={(_, r) => setReporter(r)}
              getOptionLabel={(r) => `${r.name} · ${r.cityCode}`}
              isOptionEqualToValue={(a, b) => a.id === b.id}
              disabled={locked}
              noOptionsText={desk.reporters.length ? "No reporter by that name" : "The reporters list has not loaded"}
              renderInput={(params) => <TextField {...params} inputRef={reporterInput} label="Reporter" required size="small" error={!!reporterError} helperText={reporterError ?? undefined} />}
            />
            <TextField
              label="Headline"
              required
              value={headline}
              onChange={(e) => setHeadline(e.target.value)}
              inputRef={headlineInput}
              fullWidth
              multiline
              maxRows={3}
              disabled={locked}
              error={!!headlineError}
              helperText={headlineError ?? undefined}
            />
            <TextField label="Story text" value={body} onChange={(e) => setBody(e.target.value)} fullWidth multiline minRows={phone ? 5 : 6} maxRows={14} disabled={locked} slotProps={{ htmlInput: { style: { lineHeight: 1.65 } } }} />
            <TextField select size="small" label="Location" value={district} onChange={(e) => setDistrict(e.target.value)} disabled={locked}>
              <MenuItem value="">
                <Box component="span" sx={{ color: "text.secondary" }}>Not set</Box>
              </MenuItem>
              {districtOptions.map((l) => (
                <MenuItem key={l.code} value={l.code}>
                  {l.code} · {l.name}
                </MenuItem>
              ))}
            </TextField>
            <Box sx={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 1.5 }}>
              <TextField select size="small" label="Category" value={category} onChange={(e) => setCategory(e.target.value)} disabled={locked}>
                <MenuItem value="">
                  <Box component="span" sx={{ color: "text.secondary" }}>Not set</Box>
                </MenuItem>
                {CATEGORIES.map((c) => (
                  <MenuItem key={c} value={c}>
                    {c}
                  </MenuItem>
                ))}
              </TextField>
              <TextField select size="small" label="Priority" value={priority} onChange={(e) => setPriority(e.target.value as Priority)} disabled={locked}>
                {(Object.keys(PRIORITY_LABEL) as Priority[]).map((p) => (
                  <MenuItem key={p} value={p}>
                    {PRIORITY_LABEL[p]}
                  </MenuItem>
                ))}
              </TextField>
            </Box>
            <TextField
              size="small"
              label="Slug"
              value={slug}
              disabled={locked}
              onChange={(e) => setSlug(e.target.value.toUpperCase().replace(/[^A-Z0-9_]/g, "_"))}
              onBlur={() => slug && slug !== normaliseSlug(slug) && setSlug(normaliseSlug(slug))}
              error={!!slugProblem}
              helperText={slugProblem ?? (slug ? undefined : "Left empty, the slug is built from the reporter, place and headline.")}
              slotProps={{ htmlInput: { style: { fontFamily: MONO, fontWeight: 600 }, spellCheck: false } }}
            />
          </Box>

          {/* Files: Attach from the PC, or drop them on the dialog; or the footage folder on the newsroom drive */}
          <Box component="section" aria-labelledby="new-story-files" sx={{ mt: 2.5 }}>
            <Box sx={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: 1, mb: 1 }}>
              <Typography id="new-story-files" component="h3" sx={{ fontSize: "0.8125rem", fontWeight: 600, mr: "auto" }}>
                Files
              </Typography>
              <Button size="small" variant="outlined" startIcon={<Paperclip size={14} aria-hidden />} onClick={() => fileInput.current?.click()} sx={{ minHeight: 36, borderColor: "divider", color: "text.primary" }}>
                Attach
              </Button>
              <Button size="small" variant="outlined" startIcon={<FolderOpen size={14} aria-hidden />} onClick={() => setPicking(true)} disabled={locked} aria-haspopup="dialog" sx={{ minHeight: 36, borderColor: "divider", color: "text.primary" }}>
                Pick folder
              </Button>
              <input ref={fileInput} type="file" multiple accept={UPLOAD_ACCEPT} hidden onChange={(e) => { addFiles(e.target.files); e.target.value = ""; }} />
            </Box>

            {footagePath && (
              <Box sx={{ display: "flex", alignItems: "center", gap: 1, mb: 1, px: 1.25, py: 0.75, borderRadius: "8px", border: "1px solid", borderColor: "divider" }}>
                <FolderOpen size={15} aria-hidden style={{ flexShrink: 0 }} />
                <Typography sx={{ flex: 1, minWidth: 0, fontFamily: MONO, fontSize: "0.75rem", wordBreak: "break-all" }}>
                  <Box component="span" sx={{ position: "absolute", width: "1px", height: "1px", overflow: "hidden", clip: "rect(0 0 0 0)" }}>Footage folder: </Box>
                  {footagePath}
                </Typography>
                {!locked && (
                  <Button size="small" onClick={() => setFootagePath(null)} aria-label="Clear the footage folder" sx={{ flexShrink: 0, color: "text.primary" }}>
                    Clear
                  </Button>
                )}
              </Box>
            )}

            {refused && (
              <Alert severity="warning" onClose={() => setRefused(null)} sx={{ mb: 1, fontSize: "0.8125rem" }}>
                {refused}
              </Alert>
            )}

            {rows.length === 0 ? (
              <Box
                component="button"
                type="button"
                onClick={() => fileInput.current?.click()}
                sx={{ width: "100%", display: "flex", flexDirection: "column", alignItems: "center", gap: 0.5, py: 2.5, px: 2, border: "1.5px dashed", borderColor: "divider", borderRadius: "10px", background: "none", fontFamily: "inherit", color: "text.secondary", cursor: "pointer", "&:hover": { borderColor: "text.secondary" }, "&:focus-visible": { outline: "2px solid", outlineColor: "primary.main", outlineOffset: 2 } }}
              >
                <Upload size={18} aria-hidden />
                <Box component="span" sx={{ fontSize: "0.8125rem", fontWeight: 600, color: "text.primary" }}>Drop photos, videos or audio here</Box>
                <Box component="span" sx={{ fontSize: "0.75rem" }}>or click to choose them on this PC</Box>
              </Box>
            ) : (
              <Box component="ul" aria-label="Attached files" sx={{ listStyle: "none", m: 0, p: 0, border: "1px solid", borderColor: "divider", borderRadius: "10px", overflow: "hidden" }}>
                {rows.map((r) => (
                  <FileLine key={r.key} row={r} created={created} onRetry={() => retry(r.key)} onRemove={() => void remove(r)} />
                ))}
              </Box>
            )}
            {rows.length > 0 && (
              <Typography role="status" sx={{ mt: 0.75, fontSize: "0.75rem", color: "text.secondary" }}>
                {created ? `${sentCount} of ${plural(rows.length, "file")} sent.` : `${plural(rows.length, "file")} will be sent after Create.`}
              </Typography>
            )}
          </Box>

          {createError && (
            <Alert severity="error" role="alert" sx={{ mt: 2, fontSize: "0.8125rem" }}>
              {createError}
              <Box component="span" sx={{ display: "block", mt: 0.5 }}>If the story was saved, trying again opens it.</Box>
            </Alert>
          )}
          {showDone && (
            <Alert severity="warning" role="alert" sx={{ mt: 2, fontSize: "0.8125rem" }}>
              The story is saved; {plural(failedCount, "file")} not sent. Retry or remove {failedCount === 1 ? "it" : "them"}, or press Done to open the story.
            </Alert>
          )}
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2.5, gap: 1 }}>
          <Button onClick={() => requestClose("button")} disabled={creating} sx={{ color: "text.primary" }}>
            {created ? "Close" : "Cancel"}
          </Button>
          <Button
            variant="contained"
            onClick={showDone ? () => finish(itemIdRef.current as string) : create}
            disabled={creating || moving || !!slugProblem}
            startIcon={creating || moving ? <CircularProgress size={14} color="inherit" aria-hidden /> : undefined}
          >
            {primaryLabel}
          </Button>
        </DialogActions>

        {dragging && (
          <Box aria-hidden sx={{ position: "absolute", inset: 8, zIndex: 2, display: "grid", placeItems: "center", borderRadius: "12px", border: "2px dashed", borderColor: "primary.main", backgroundColor: (t) => (t.palette.mode === "dark" ? "rgba(0,0,0,0.75)" : "rgba(255,255,255,0.9)"), pointerEvents: "none" }}>
            <Box sx={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 0.75 }}>
              <Upload size={26} />
              <Typography sx={{ fontWeight: 700, fontSize: "0.9375rem" }}>Drop to attach</Typography>
              <Typography sx={{ fontSize: "0.75rem", color: "text.secondary" }}>Photos, videos and audio</Typography>
            </Box>
          </Box>
        )}
      </Dialog>

      {picking && (
        <FootagePickerDialog
          searchKey="new"
          ownDistrict={district}
          current={footagePath}
          search={desk.searchFootageNew}
          intro="Find the folder or file on the newsroom drive that holds this story's footage, then use it. The drive is only read, never changed."
          onSave={async (path) => {
            setFootagePath(path);
            return null;
          }}
          onClose={() => setPicking(false)}
        />
      )}

      <Dialog open={confirm !== null} onClose={() => setConfirm(null)} maxWidth="xs" aria-labelledby="new-story-confirm">
        <DialogTitle id="new-story-confirm" sx={{ fontSize: "1rem", fontWeight: 700 }}>
          {confirm === "discard" ? "Discard this story?" : "Stop sending files?"}
        </DialogTitle>
        <DialogContent>
          <DialogContentText sx={{ fontSize: "0.875rem" }}>
            {confirm === "discard" ? "What you typed and the files you attached will be lost." : "The story is saved. Files not sent yet will not be added to it."}
          </DialogContentText>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button onClick={() => setConfirm(null)} autoFocus sx={{ color: "text.primary" }}>
            {confirm === "discard" ? "Keep editing" : "Keep sending"}
          </Button>
          <Button variant="contained" color="error" onClick={stopAndClose}>
            {confirm === "discard" ? "Discard" : "Stop and close"}
          </Button>
        </DialogActions>
      </Dialog>
    </>
  );
}

const STATE_TEXT: Record<FileState, string> = { waiting: "Waiting", sending: "Sending", joining: "Joining…", sent: "Sent", failed: "Failed" };

function FileLine({ row, created, onRetry, onRemove }: { row: FileRow; created: boolean; onRetry: () => void; onRemove: () => void }) {
  const Icon = KIND_ICON[kindOf(row.file.name)];
  const total = row.file.size || 1;
  const pct = row.state === "sent" || row.state === "joining" ? 100 : Math.min(100, Math.round((row.sent / total) * 100));
  const stateColor = row.state === "failed" ? "error.main" : row.state === "sent" ? "success.main" : "text.secondary";
  const stateText = row.removing ? "Removing…" : row.state === "sending" ? `Sending ${pct}%` : row.state === "waiting" && !created ? "Waiting for Create" : STATE_TEXT[row.state];
  return (
    <Box component="li" sx={{ display: "flex", alignItems: "center", gap: 1.25, px: 1.5, py: 1, "& + li": { borderTop: "1px solid", borderColor: "divider" } }}>
      <Icon size={16} aria-hidden style={{ flexShrink: 0 }} />
      <Box sx={{ flex: 1, minWidth: 0 }}>
        <Box sx={{ display: "flex", alignItems: "baseline", gap: 1, minWidth: 0 }}>
          <Typography noWrap title={row.file.name} sx={{ flex: 1, minWidth: 0, fontSize: "0.8125rem", fontWeight: 500 }}>
            {row.file.name}
          </Typography>
          <Typography sx={{ flexShrink: 0, fontSize: "0.6875rem", color: "text.secondary", fontVariantNumeric: "tabular-nums" }}>{fileSize(row.file.size)}</Typography>
        </Box>
        {/* Joining: every byte is there and the server is putting the parts together; how long it takes is unknown */}
        <LinearProgress
          variant={row.state === "joining" ? "indeterminate" : "determinate"}
          value={pct}
          color={row.state === "failed" ? "error" : row.state === "sent" ? "success" : "primary"}
          aria-label={`${row.file.name}: ${stateText}`}
          sx={{ mt: 0.5, height: 4, borderRadius: 2 }}
        />
        <Typography sx={{ mt: 0.25, fontSize: "0.6875rem", color: stateColor, fontWeight: 600, fontVariantNumeric: "tabular-nums", wordBreak: "break-word" }}>
          {stateText}
          {row.state === "failed" && row.error ? `: ${row.error}` : ""}
        </Typography>
        {row.note && <Typography sx={{ fontSize: "0.6875rem", color: "text.secondary", wordBreak: "break-word" }}>{row.note}</Typography>}
      </Box>
      {row.state === "failed" && !row.removing && (
        <Button size="small" onClick={onRetry} startIcon={<RotateCcw size={13} aria-hidden />} aria-label={`Retry ${row.file.name}`} sx={{ flexShrink: 0, minHeight: 36, color: "text.primary" }}>
          Retry
        </Button>
      )}
      {(row.state === "waiting" || row.state === "failed") && (
        <Tooltip title="Remove" describeChild>
          <span>
            <IconButton onClick={onRemove} disabled={row.removing} aria-label={`Remove ${row.file.name}`} sx={{ flexShrink: 0, width: 36, height: 36, color: "text.secondary" }}>
              <X size={16} />
            </IconButton>
          </span>
        </Tooltip>
      )}
    </Box>
  );
}
