"use client";

// The story's footage: drive 20 (the FTP, contract sections 1 and 3) and drive 19 (camera ingest): status, folder path, Re-fetch and Pick folder,
// then the files. A backend that makes previews also sends a still and a viewer copy per file: those show as
// chat-style tiles that open the shared MediaViewer, and the plain file list folds away under them.
// Only shown when the backend sends `footage`.
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Box, Button, CircularProgress, IconButton, Tooltip, Typography } from "@mui/material";
import { CircleAlert, Check, ChevronDown, Copy, File, FileImage, FileVideo, FolderSearch, ImageOff, RefreshCw, VideoOff } from "lucide-react";
import { Attachment, Footage, FootageFile, IntakeItem } from "@/types/desk";
import { istClock, istStamp } from "@/lib/ist";
import { MONO } from "@/components/common/shared";
import { FootageTag, megabytes } from "./footageMeta";
import { MediaTile } from "./MediaGrid";
import MediaViewer, { ViewerEntry } from "./MediaViewer";
import { duration, fileExt, sizeLabel } from "./threadModel";

interface FootagePanelProps {
  /** No frame of its own, for use inside a story card */
  flat?: boolean;
  /** One line with its buttons, within a story */
  compact?: boolean;
  /** Drive 19: the story's camera videos and suggestions, under the FTP folder */
  camera?: React.ReactNode;
  cameraCount?: number;
  item: IntakeItem;
  footage: Footage;
  /** Secondary text colour of the surface it sits on */
  meta: string;
  /** Re-fetch and Pick folder; left out for view-only roles */
  onRecheck?: () => Promise<void>;
  onPick?: () => void;
  /** The media viewer covers this element; the whole screen without it */
  viewerContainer?: HTMLElement | null;
  sx?: object;
}

type FootageKind = NonNullable<FootageFile["kind"]>;

const VIDEO_EXT = new Set(["MP4", "MOV", "MXF", "AVI", "MKV", "MTS", "M2TS", "3GP", "WEBM", "M4V", "WMV", "MPG", "MPEG"]);
const IMAGE_EXT = new Set(["JPG", "JPEG", "PNG", "WEBP", "HEIC", "HEIF", "GIF", "BMP", "TIF", "TIFF"]);

/** The backend's kind, or a guess from the extension for an older backend */
export function kindOf(f: FootageFile): FootageKind {
  if (f.kind) return f.kind;
  const ext = fileExt(f.name);
  return VIDEO_EXT.has(ext) ? "video" : IMAGE_EXT.has(ext) ? "image" : "other";
}

const FILE_ICON = { video: FileVideo, image: FileImage, other: File } as const;

/** The preview state, with a clip that was made but is no longer served counted as expired
 *  (for a backend that doesn't send "expired" itself) */
function stateOf(f: FootageFile): FootageFile["previewState"] {
  return f.previewState === "done" && !f.previewUrl ? "expired" : f.previewState;
}

/** Why a file has nothing to play: said on its tile and, for a video, in the viewer */
export function missingNote(f: FootageFile): string {
  switch (stateOf(f)) {
    case "expired":
      return "Preview expired: open it from the FTP.";
    case "skipped":
      return "Too big for a preview: open it from the FTP.";
    case "failed":
      return "No preview could be made: open it from the FTP.";
    default:
      return "Preview not ready.";
  }
}

/** A footage file in the chat's media shape, so it can use the same tile and viewer */
export function asAttachment(f: FootageFile, kind: FootageKind, folder: string | null): Attachment {
  const ftpPath = folder ? `${folder.replace(/\/+$/, "")}/${f.name}` : f.name;
  return {
    // The full path when there is no key: two folders can each hold a "1.mp4"
    id: f.key || ftpPath,
    fileName: f.name,
    kind: kind === "video" ? "video" : "image",
    sizeMb: f.bytes / (1024 * 1024),
    state: "downloaded",
    progress: 100,
    width: f.width ?? null,
    height: f.height ?? null,
    durationSec: f.durationSec ?? null,
    // A photo's viewer copy does as its still when the backend made no thumbnail
    thumbUrl: f.thumbUrl ?? (kind === "image" ? (f.previewUrl ?? null) : null),
    previewUrl: f.previewUrl ?? null,
    ftpPath,
  };
}

interface TileEntry {
  file: FootageFile;
  kind: FootageKind;
  media: Attachment;
  /** Has a still or a viewer copy, so it opens in the viewer */
  viewable: boolean;
}

/** Tiles are at least this wide; the grid fits 4 to 6 across the panel on a desktop */
const TILE_MIN = 132;
const TILE_ASPECT = "4 / 3";

/** A file with nothing to show yet: its type and, while the backend works on it, a small spinner */
function PlaceholderTile({ entry, meta }: { entry: TileEntry; meta: string }) {
  const { file, kind } = entry;
  const pending = kind !== "other" && file.previewState === "pending";
  const Icon = kind === "video" ? (pending ? FileVideo : VideoOff) : kind === "image" ? (pending ? FileImage : ImageOff) : File;
  const why = kind === "other" ? "no preview for this type of file" : pending ? "preview being made" : missingNote(file).replace(/\.$/, "");
  return (
    <Box
      role="img"
      aria-label={`${file.name}: ${why}`}
      title={kind === "other" ? undefined : missingNote(file)}
      sx={{ position: "relative", aspectRatio: TILE_ASPECT, borderRadius: "5px", border: "1px dashed", borderColor: "divider", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 0.5, color: meta, backgroundColor: "rgba(127, 127, 127, 0.08)" }}
    >
      <Icon size={22} strokeWidth={1.6} aria-hidden />
      <Typography component="span" aria-hidden sx={{ fontSize: "0.6875rem", fontWeight: 600 }}>
        {fileExt(file.name) || "File"}
      </Typography>
      {pending && <CircularProgress size={14} thickness={5} color="inherit" aria-hidden sx={{ position: "absolute", top: 8, right: 8 }} />}
    </Box>
  );
}

interface FootageTilesProps {
  tiles: TileEntry[];
  meta: string;
  onOpen: (key: string) => void;
}

/** The folder as tiles, in file order: the chat album's tile, at a fixed shape so nothing moves as stills load */
const FootageTiles = React.memo(function FootageTiles({ tiles, meta, onOpen }: FootageTilesProps) {
  return (
    <Box component="ul" aria-label="Footage previews" sx={{ listStyle: "none", m: 0, p: 0, display: "grid", gridTemplateColumns: `repeat(auto-fill, minmax(${TILE_MIN}px, 1fr))`, gap: "6px" }}>
      {tiles.map((t) => {
        const pending = t.file.previewState === "pending";
        // A video whose clip has expired: its still opens, and says to go to the FTP
        const expired = t.kind === "video" && stateOf(t.file) === "expired";
        const length = duration(t.media.durationSec);
        const label = `${t.kind === "video" ? "Play video" : "Open photo"} ${t.file.name}${length ? `, ${length}` : ""}${pending ? ", preview still being made" : expired ? ", preview expired: open it from the FTP" : ""}`;
        return (
          <Box component="li" key={t.media.id} title={expired ? missingNote(t.file) : undefined} sx={{ minWidth: 0 }}>
            {t.viewable ? (
              <MediaTile file={t.media} aspect={TILE_ASPECT} onOpen={() => onOpen(t.media.id)} label={label}>
                {pending && (
                  <Box aria-hidden sx={{ position: "absolute", top: 6, right: 6, width: 22, height: 22, borderRadius: "50%", display: "grid", placeItems: "center", backgroundColor: "rgba(0, 0, 0, 0.55)", color: "#fff" }}>
                    <CircularProgress size={12} thickness={5} color="inherit" />
                  </Box>
                )}
              </MediaTile>
            ) : (
              <PlaceholderTile entry={t} meta={meta} />
            )}
            <Typography aria-hidden sx={{ mt: 0.375, px: 0.25, fontSize: "0.75rem", lineHeight: 1.4, color: meta, overflowWrap: "anywhere" }}>
              {t.file.name}
            </Typography>
          </Box>
        );
      })}
    </Box>
  );
});

function hint(item: IntakeItem, f: Footage): string | null {
  const until = f.waitUntil ? istClock(f.waitUntil) : null;
  switch (f.status) {
    case "not_checked":
      return !item.reporterSlug || !item.district ? "No slug to search with yet. Pick the folder if there is footage." : "Not checked yet.";
    case "waiting":
      return f.path ? null : `Looking on the FTP for a folder that matches the slug${until ? `. Gives up at ${until}` : ""}.`;
    case "not_found":
      return "No matching folder turned up in time. Re-fetch, or pick the folder by hand.";
    case "none":
      return "The desk marked this story as having no footage. Re-fetch looks for it again.";
    case "found":
      return null;
    default:
      return null;
  }
}

/** A small "!": what the search found and when it last looked, on hover, focus or a click (owner, 28 Dec 2026) */
function AboutButton({ text, color }: { text: string; color: string }) {
  const [open, setOpen] = useState(false);
  return (
    <Tooltip title={text} describeChild open={open} onOpen={() => setOpen(true)} onClose={() => setOpen(false)}>
      <IconButton size="small" aria-label="About this footage" onClick={() => setOpen(true)} sx={{ p: 0.375, color }}>
        <CircleAlert size={16} aria-hidden />
      </IconButton>
    </Tooltip>
  );
}

export default function FootagePanel({ item, footage, meta, onRecheck, onPick, viewerContainer, sx, flat = false, compact = false, camera, cameraCount = 0 }: FootagePanelProps) {
  const [checking, setChecking] = useState(false);
  const [copied, setCopied] = useState(false);
  /** The plain file list under the tiles; folded away until asked for */
  const [listOpen, setListOpen] = useState(false);
  /** The file open in the viewer, by key, so a refetch that adds stills keeps the same file open */
  const [openKey, setOpenKey] = useState<string | null>(null);
  const about = [cameraCount > 0 && !footage.path ? null : hint(item, footage), footage.checkedAt && `Last checked ${istStamp(new Date(footage.checkedAt).getTime())}.`].filter(Boolean).join(" ");

  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(false), 1500);
    return () => clearTimeout(t);
  }, [copied]);

  const recheck = async () => {
    if (!onRecheck) return;
    setChecking(true);
    try {
      await onRecheck();
    } finally {
      setChecking(false);
    }
  };

  const copy = () => {
    if (!footage.path) return;
    navigator.clipboard?.writeText(footage.path).then(() => setCopied(true), () => undefined);
  };

  const { files, path, previews } = footage;
  const tiles: TileEntry[] = useMemo(
    () =>
      files.map((file) => {
        const kind = kindOf(file);
        const media = asAttachment(file, kind, path);
        return { file, kind, media, viewable: kind !== "other" && !!(media.thumbUrl || media.previewUrl) };
      }),
    [files, path]
  );
  // Tiles only when the backend makes previews and at least one file has (or is getting) one.
  // An older backend, or a folder with nothing to preview, keeps the plain list open.
  const tiled = tiles.some((t) => t.viewable || (t.kind !== "other" && t.file.previewState === "pending"));
  const showList = !tiled || listOpen;

  const entries: ViewerEntry[] = useMemo(
    () =>
      tiles
        .filter((t) => t.viewable)
        .map(({ file, media }) => ({
          file: media,
          senderName: file.name,
          receivedAt: file.modified ?? "",
          meta: [file.bytes > 0 ? sizeLabel(media.sizeMb) : "", duration(file.durationSec), file.modified ? istStamp(new Date(file.modified).getTime()) : ""].filter(Boolean).join(" · "),
          missingNote: missingNote(file),
        })),
    [tiles]
  );
  const openIndex = openKey === null ? -1 : entries.findIndex((e) => e.file.id === openKey);
  // The open file left the folder (or lost its still): close the viewer for good, so it can't reopen by
  // itself if the file comes back. Set during render, React's way of adjusting state to new props.
  if (openKey !== null && openIndex < 0) setOpenKey(null);
  const onIndex = useCallback((n: number) => setOpenKey(entries[n]?.file.id ?? null), [entries]);
  const onClose = useCallback(() => setOpenKey(null), []);
  const making = previews && previews.total > 0 && previews.done < previews.total ? previews : null;
  const failedPreviews = files.filter((f) => f.previewState === "failed").length;
  const listId = `footage-files-${item.id}`;

  const quietButton = { borderColor: "divider", color: "text.primary" };

  return (
    <Box component="section" aria-labelledby={`footage-${item.id}`} sx={{ ...(flat ? {} : { borderRadius: "12px", border: "1px solid", borderColor: "divider", backgroundColor: "background.paper" }), color: "text.primary", px: compact ? 1.75 : 2, py: compact ? 1 : 1.5, ...sx }}>
      <Box sx={{ display: "flex", alignItems: "center", gap: 1, flexWrap: "wrap" }}>
        <Typography id={`footage-${item.id}`} component="h3" sx={{ fontSize: compact ? "0.8125rem" : "0.875rem", fontWeight: 600 }}>
          Footage
        </Typography>
        {(cameraCount === 0 || footage.path) && <FootageTag footage={footage} />}
        {(files.length > 0 || cameraCount > 0) && <Typography component="span" sx={{ fontSize: "0.75rem", color: meta }}>
          {[files.length > 0 ? `${files.length} on drive 20` : "", cameraCount > 0 ? `${cameraCount} on drive 19` : ""].filter(Boolean).join(" · ")}
        </Typography>}
        {failedPreviews > 0 && <Typography component="span" sx={{ fontSize: "0.75rem", color: "error.main" }}>{failedPreviews} without a preview</Typography>}
        {about && <AboutButton text={about} color={footage.status === "not_found" ? "warning.main" : meta} />}
        <Box sx={{ flex: 1 }} />
        {onRecheck && (
          <Tooltip title={checking ? "Fetching" : "Re-fetch"}>
            <Box component="span" sx={{ display: "inline-flex" }}>
              <IconButton size="small" onClick={recheck} disabled={checking} aria-label={checking ? "Fetching" : "Re-fetch"} sx={{ width: 32, height: 32, border: "1px solid", borderRadius: "8px", ...quietButton }}>
                {checking ? <CircularProgress size={14} color="inherit" /> : <RefreshCw size={15} />}
              </IconButton>
            </Box>
          </Tooltip>
        )}
        {onPick && (
          <Button size="small" variant="outlined" onClick={onPick} startIcon={<FolderSearch size={14} />} aria-haspopup="dialog" sx={quietButton}>
            Pick folder
          </Button>
        )}
      </Box>

      {footage.path && (
        <Box sx={{ mt: 1, display: "flex", alignItems: "center", gap: 0.5, minWidth: 0 }}>
          <Typography sx={{ fontFamily: MONO, fontSize: "0.8125rem", fontWeight: 600, wordBreak: "break-all", minWidth: 0 }}>{footage.path}</Typography>
          <Tooltip title={copied ? "Copied" : "Copy path"}>
            <IconButton size="small" onClick={copy} aria-label="Copy FTP path" sx={{ color: copied ? "success.main" : meta, flexShrink: 0 }}>
              {copied ? <Check size={15} /> : <Copy size={15} />}
            </IconButton>
          </Tooltip>
        </Box>
      )}

      {files.length > 0 && tiled && (
        <Box sx={{ mt: 1.25 }}>
          {making && (
            <Typography role="status" sx={{ mb: 0.75, display: "flex", alignItems: "center", gap: 0.75, fontSize: "0.75rem", color: meta, fontVariantNumeric: "tabular-nums" }}>
              <CircularProgress size={11} thickness={6} color="inherit" aria-hidden />
              Making previews… {making.done} of {making.total}
            </Typography>
          )}
          <FootageTiles tiles={tiles} meta={meta} onOpen={setOpenKey} />
        </Box>
      )}

      {files.length > 0 && (
        <>
          {showList && (
            <Box component="ul" id={listId} aria-label={`${files.length} footage files`} sx={{ listStyle: "none", m: 0, p: 0, mt: 1.25, borderTop: "1px solid", borderColor: "divider" }}>
              {tiles.map(({ file, kind, media }) => {
                const Icon = FILE_ICON[kind];
                return (
                  <Box component="li" key={media.id} sx={{ display: "grid", gridTemplateColumns: "18px minmax(0, 1fr) auto auto", alignItems: "center", columnGap: 1.25, py: 0.75, borderBottom: "1px solid", borderColor: "divider", fontSize: "0.8125rem" }}>
                    <Box component="span" sx={{ display: "inline-flex", color: meta }} aria-hidden>
                      <Icon size={15} />
                    </Box>
                    <Box component="span" title={file.name} sx={{ overflowWrap: "anywhere", fontWeight: 500 }}>
                      {file.name}
                    </Box>
                    <Box component="span" sx={{ color: meta, fontVariantNumeric: "tabular-nums", textAlign: "right" }}>
                      {megabytes(file.bytes)}
                    </Box>
                    <Box component="time" dateTime={file.modified ?? undefined} sx={{ color: meta, fontVariantNumeric: "tabular-nums", textAlign: "right", display: { xs: "none", sm: "block" } }}>
                      {file.modified ? istStamp(new Date(file.modified).getTime()) : ""}
                    </Box>
                  </Box>
                );
              })}
            </Box>
          )}
          <Box sx={{ mt: 0.75, display: "flex", alignItems: "center", gap: 1, flexWrap: "wrap" }}>
            <Typography sx={{ fontSize: "0.75rem", color: meta, fontVariantNumeric: "tabular-nums" }}>
              {files.length} {files.length === 1 ? "file" : "files"}, {megabytes(footage.bytes)} in all
            </Typography>
            {tiled && (
              <Button
                size="small"
                onClick={() => setListOpen((v) => !v)}
                aria-expanded={listOpen}
                aria-controls={listOpen ? listId : undefined}
                endIcon={<ChevronDown size={14} aria-hidden style={{ transform: listOpen ? "rotate(180deg)" : undefined }} />}
                sx={{ ml: "auto", minHeight: 30, px: 1, color: "text.primary", fontSize: "0.75rem", fontWeight: 600 }}
              >
                {listOpen ? "Hide file list" : "Show file list"}
              </Button>
            )}
          </Box>
        </>
      )}

      {camera}
      {entries.length > 0 && <MediaViewer entries={entries} index={openIndex < 0 ? null : openIndex} onIndex={onIndex} onClose={onClose} container={viewerContainer} />}
    </Box>
  );
}
