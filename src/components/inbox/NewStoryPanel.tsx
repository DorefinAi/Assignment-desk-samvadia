"use client";


// Always-mounted Intake editor. A dropped message contributes its whole story and every visual, but no
// server write happens until Send to Octopus. The saved target and reporter survive retries. Send keeps the rules the
// Approve popup had: only changed fields are saved, a colleague's change stops it, and a slug Samvadia changed
// is shown first and needs a second press. The slug is the reporter's own; without one the desk presses Generate.
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Box, Button, Chip, CircularProgress, Dialog, DialogActions, DialogContent, DialogContentText, DialogTitle, Checkbox, FormControlLabel, IconButton, InputAdornment, LinearProgress, MenuItem, TextField, Tooltip, Typography } from "@mui/material";
import { ArrowLeft, Check, FolderSearch, Plus, Sparkles, Trash2, Undo2, Upload, X } from "lucide-react";
import { deskUploadHttp } from "@/lib/deskUploadHttp";
import { cancelUpload, cancelUploadsQuietly, isAllowedFile, refusedFilesMessage, UploadAborted, uploadFile } from "@/lib/uploads";
import { Attachment, CameraVideo, District, Footage, FootageHit, IntakeItem, SendWarning } from "@/types/desk";
import { useDesk } from "@/providers/DeskProvider";
import { useCan } from "@/hooks/useCan";
import { CATEGORIES, cleanSlug, slugError, typedSlugText } from "@/lib/slug";
import { districtPlaces, DistrictPlaces, sendCheck } from "@/lib/sendCheck";
import HintMark from "./HintMark";
import { generateSlug, MadeSlug, rebuildSlug } from "@/lib/generateSlug";
import { KIND_ICON, MONO } from "@/components/common/shared";
import { headlineFromStory, reporterCode, STORY_MAX, storyEntryProblem, storyPatch, storyTooLong, slugWithTypes, typeList, TYPES_MAX, typesPicked, VISUAL_TYPES } from "@/lib/storyEntry";
import { withoutEmoji } from "@/lib/storyText";
import { isShortStory } from "@/lib/storyText";
import { NamedReporter, namedReporter } from "@/lib/reporterNames";
import { contactKey } from "@/lib/contacts";
import { duration, isTile, sizeLabel } from "./threadModel";
import { FileRows, MediaTile } from "./MediaGrid";
import MediaViewer, { ViewerEntry } from "./MediaViewer";
import { asAttachment, kindOf, missingNote } from "./FootagePanel";
import CopyTextButton from "./CopyTextButton";
import { LiveAlsoWorking } from "@/components/live/LivePeople";
import { liveAction, setLiveDraft } from "@/lib/liveClient";
import UploadDialog from "./UploadDialog";
import { istStamp } from "@/lib/ist";
import ReporterPicker from "./ReporterPicker";
import SubDistrictField from "@/components/reporters/SubDistrictField";
import { CameraSide, FootagePickerDialog } from "./FtpPickerDialog";
import CameraStill from "./CameraStill";
import { cameraDetails } from "./cameraMeta";
import { reviewPatch, reviewTarget, sameStory, selectionProblem } from "./selectionReview";
import { DRAFT_REMOVE, KeptDraft, keepDraft, keptDraft } from "./draftKeep";
import { inDraftSx, setStoriesInDraft } from "./storiesInDraft";
import { useChatColors } from "./chatTheme";
import { saveFolder } from "./saveFolder";
import { putBack, cameraToLink, cameraToTakeOff, EditedField, EMPTY_NEW_STORY, filesToLeaveOut, fillFromMessages, footageToLeaveOut, isFootageOff, isLeftOut, missingParts, NewStoryDraftState, mergedAs, refill, sameSender, sendProblem, slugAfterReporter, SlugParts, slugOutdated, slugText, takeLatest, unchanged, wantedDraft } from "./newStoryDraft";

type UploadState = "pending" | "uploading" | "done" | "failed";
/** `again`: one of the files that had to be attached again. Taken off, it is owed again */
type Row = { key: string; file: File; state: UploadState; progress: number; message?: string; uploadId: string | null; removing?: boolean; again?: boolean };

function UploadRow({ row, disabled, onRetry, onRemove }: { row: Row; disabled: boolean; onRetry: () => void; onRemove: () => void }) {
  const Icon = KIND_ICON[fileKind(row.file.name)];
  return (
    <Box sx={{ display: "flex", alignItems: "center", gap: 1, px: 1, py: 0.75, border: "1px solid", borderColor: row.state === "failed" ? "error.main" : "divider", borderRadius: "8px" }}>
      <Icon size={16} aria-hidden style={{ flexShrink: 0 }} />
      <Box sx={{ minWidth: 0, flex: 1 }}>
        <Typography noWrap sx={{ fontSize: "0.75rem" }}>{row.file.name}</Typography>
        {row.state === "uploading" && <LinearProgress variant="determinate" value={row.progress} aria-label={`Uploading ${row.file.name}`} sx={{ mt: 0.5, height: 3 }} />}
        {(row.state === "done" || row.state === "failed") && <Typography sx={{ fontSize: "0.6875rem", color: row.state === "failed" ? "error.main" : "text.secondary" }}>{row.state === "done" ? "Uploaded" : row.message}</Typography>}
      </Box>
      {row.state === "failed" && <Button size="small" disabled={disabled} onClick={onRetry}>Retry</Button>}
      <Tooltip title={row.state === "done" ? "Already on the story, so it cannot be removed here" : "Remove file"}><span><IconButton size="small" aria-label={`Remove ${row.file.name}`} disabled={disabled || row.removing || row.state === "done"} onClick={onRemove}><Trash2 size={14} /></IconButton></span></Tooltip>
    </Box>
  );
}

function fileKind(name: string): Attachment["kind"] {
  const ext = name.split(".").pop()?.toLowerCase() ?? "";
  if (["jpg", "jpeg", "png", "gif", "webp", "heic", "heif"].includes(ext)) return "image";
  if (["mp4", "mov", "m4v", "webm"].includes(ext)) return "video";
  if (["mp3", "wav", "m4a", "aac", "ogg", "opus"].includes(ext)) return "audio";
  return "document";
}

/** crypto.randomUUID needs a secure page; a desk opened over plain http on the office network gets the same shape */
function newClientId(): string {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const h = Array.from(crypto.getRandomValues(new Uint8Array(16)), (x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20)}`;
}

const NO_FOOTAGE: Footage = { status: "not_checked", path: null, files: [], bytes: 0, checkedAt: null, waitUntil: null };
/** A browser says only "Failed to fetch" when there is no answer */
const readable = (cause: unknown, other: string) => cause instanceof TypeError ? "No answer from Samvadia. Your draft is kept; try again." : cause instanceof Error ? cause.message : other;
const CHANGED = "This story changed while you were working on it. Nothing was sent. The latest version is shown now: check it, then press Send to Octopus.";
const STORY_DRAG = "application/x-samvadia-story";
/** Only a story card or files are for the panel; text dragged into a field goes to that field */
const forPanel = (types: readonly string[]) => types.includes(STORY_DRAG) || types.includes("Files");

/** The toast about a Send that failed after the desk left the page. Outlives the panel: the next try takes it down */
let awayToast = 0;
const fileKey = (file: File) => `${file.name}:${file.size}:${file.lastModified}`;

export default function NewStoryPanel({ incoming, onCreated, onBack, backLabel = "Back to reporters" }: { /** A story sent here by its Add button; n makes a second press count */ incoming?: { id: string; n: number } | null; onCreated: (id: string) => void; onBack?: () => void; backLabel?: string }) {
  const desk = useDesk();
  const { items, reporters, live, ensureReporter, createStory, readStory, saveStory, districts, setFootage, setDistrict, approve, districtChoices, searchFootageNew, announce, reviewer } = desk;
  const mayReview = useCan("intake.review");
  const allowed = mayReview && live;
  const [draft, setDraft] = useState<NewStoryDraftState>(EMPTY_NEW_STORY);
  const [dropped, setDropped] = useState<IntakeItem[]>([]);
  const [rows, setRows] = useState<Row[]>([]);
  const [picker, setPicker] = useState(false);
  const [typesOpen, setTypesOpen] = useState(false);
  /** What Samvadia says to look at before this story goes, and the warnings already read for it */
  const [ask, setAsk] = useState<{ problems: SendWarning[]; confirmed: string[] } | null>(null);
  const [uploading, setUploading] = useState(false);
  const [viewing, setViewing] = useState<string | null>(null);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [sending, setSending] = useState(false);
  const [failed, setFailed] = useState<{ text: string } | null>(null);
  const error = failed?.text ?? null;
  const setError = useCallback((text: string | null) => setFailed(text ? { text } : null), []);
  const [serverAttached, setServerAttached] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [choices, setChoices] = useState<District[]>([]);
  const [filingDistrict, setFilingDistrict] = useState("");
  const mayHaveNone = desk.districtFlags?.noDistrict !== false;
  const [noDistrictPicked, setNoDistrict] = useState(false);
  const noDistrict = mayHaveNone && noDistrictPicked; // a draft kept from before the rule changed is asked again
  const [suggestions, setSuggestions] = useState<FootageHit[]>([]);
  const [searchingFtp, setSearchingFtp] = useState(false);
  const [check, setCheckNote] = useState<{ text: string } | null>(null);
  const setCheck = useCallback((text: string | null) => setCheckNote(text ? { text } : null), []);
  /** Why a dropped message was not taken. `next`: the story to start afresh with */
  const [refused, setRefusal] = useState<{ text: string; next?: IntakeItem; done?: boolean } | null>(null);
  // Everything the panel has to say is a toast (owner, 28 Dec 2026). Only a question with buttons stays in the panel.
  // An error or a check goes with its toast: put right, or the panel left, and the toast goes too.
  const { dismissNotice } = desk;
  useEffect(() => {
    if (!failed) return;
    const id = announce(failed.text, "error");
    return () => dismissNotice(id);
  }, [failed, announce, dismissNotice]);
  useEffect(() => {
    if (!check) return;
    const id = announce(check.text, "attention");
    return () => dismissNotice(id);
  }, [check, announce, dismissNotice]);
  /** Files of a draft read back that are still to be attached again: kept with the draft until they are */
  const [owed, setOwed] = useState(0);
  useEffect(() => {
    if (!owed) return;
    const id = announce(`Your draft is back. ${owed === 1 ? "One attached file" : `${owed} attached files`} must be attached again.`, "attention");
    return () => dismissNotice(id);
  }, [owed, announce, dismissNotice]);
  useEffect(() => { if (refused && !refused.next) announce(refused.text, refused.done ? "success" : "warning"); }, [refused, announce]);
  /** The slug Generate made, while it is the one shown: a changed reporter, location or type changes that part of it */
  const [made, setMade] = useState<(MadeSlug & { parts: SlugParts }) | null>(null);
  const [generating, setGenerating] = useState(false);
  /** Said under the Slug field while that is the slug shown: why it was cleared, or stays */
  const [slugNote, setSlugNote] = useState<{ slug: string; text: string } | null>(null);
  /** Generate was pressed without these: their fields are red */
  const [needed, setNeeded] = useState(false);
  /** The reporter a dropped message names, set here or to be picked by the desk */
  const [named, setNamed] = useState<NamedReporter | null>(null);
  /** Save an unknown sender's number or address for the reporter chosen here, when the story is sent */
  const [linkSender, setLinkSender] = useState(true);
  const tried = useRef<string[]>([]);
  /** Counts up when the draft is emptied or a slug is asked for: an answer to an older question is dropped */
  const slugAsk = useRef(0);
  /** The slug in the field right now, for an answer that comes later */
  const slugShown = useRef("");
  useEffect(() => { slugShown.current = draft.slug; }, [draft.slug]);
  /** targetId for drawing the panel */
  const [target, setTarget] = useState<string | null>(null);
  const [edited, setEdited] = useState<ReadonlySet<EditedField>>(new Set());
  /** The desk's own text, when a change by someone else took its place */
  const [mine, setMine] = useState<string | null>(null);
  /** The target as last read back; null until then (and right after a merge) */
  const seen = useRef<IntakeItem | null>(null);
  /** The story whose approval was asked for, in case its answer never arrives */
  const approving = useRef<string | null>(null);
  /** Files uploaded from here since `seen` was read */
  const ownFiles = useRef(0);
  /** The folder was fixed by Send, not picked by hand: another reporter picked later still changes it */
  const pinned = useRef(false);
  /** Counts up when the draft is emptied: the reporter field starts afresh */
  const [pickerRound, setPickerRound] = useState(0);
  const createdReporter = useRef<{ id: string } | null>(null);
  const targetId = useRef<string | null>(null);
  const clientId = useRef("");
  const sendingLock = useRef(false);
  const fileSeq = useRef(0);
  const abort = useRef(new AbortController());
  useEffect(() => {
    const controller = new AbortController();
    abort.current = controller;
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (!allowed) return;
    let liveRequest = true;
    districtChoices().then((list) => { if (liveRequest) setChoices(list ?? []); }).catch(() => undefined);
    return () => { liveRequest = false; };
  }, [allowed, districtChoices]);

  // What the dropped messages bring, as the centre shows it: each message's own photos and videos, then the
  // FTP footage found for it. Every one opens in the same viewer; nothing is copied or changed.
  const footagePath = draft.footagePath;
  const { footageOf } = desk;
  /** The folder picked here, when no dropped message brings it: its files, asked again while previews are being made */
  const [pickedFootage, setPickedFootage] = useState<{ path: string; footage?: Footage; error?: string } | null>(null);
  const brought = !!footagePath && dropped.some((item) => item.footage?.path === footagePath);
  const [look, setLook] = useState(0);
  useEffect(() => {
    if (!footagePath || brought) return;
    let live = true;
    let timer: number | undefined;
    let tries = 0;
    const read = () => footageOf(footagePath, tries === 0).then(
      (footage) => {
        if (!live) return;
        setPickedFootage({ path: footagePath, footage });
        if (tries++ < 40 && footage.files.some((f) => f.previewState === "pending")) timer = window.setTimeout(read, 5000);
      },
      (err: unknown) => {
        if (!live) return;
        const error = err instanceof Error ? err.message : "Could not read the folder.";
        // Files already shown stay: one missed answer while the previews are made is asked again
        setPickedFootage((last) => (last?.path === footagePath && last.footage ? last : { path: footagePath, error }));
        if (tries > 0 && tries++ < 40) timer = window.setTimeout(read, 10_000);
      }
    );
    void read();
    return () => { live = false; window.clearTimeout(timer); };
  }, [footagePath, brought, footageOf, look]);
  const picked = footagePath && !brought && pickedFootage?.path === footagePath ? pickedFootage : null;
  const cameraPicks = draft.camera ?? [];
  const cameraShown = [...dropped.flatMap((item) => item.camera ?? []).filter((v) => !draft.cameraOff?.includes(v.path)), ...cameraPicks].filter((v, i, all) => all.findIndex((x) => x.path === v.path) === i);

  const { leftOut, footageOff } = draft;
  /** A dropped message's files as they are now: one that failed may have been downloaded since, or have its preview */
  const fileNow = useMemo(() => {
    const ids = new Set(dropped.map((item) => item.id));
    return new Map(items.filter((item) => ids.has(item.id) || item.id === target).flatMap((item) => item.attachments.map((file) => [file.id, { file, itemId: item.id }] as const)));
  }, [items, dropped, target]);
  const ownFolder = edited.has("footagePath");
  const visuals = useMemo(() => {
    const seen = new Set<string>();
    let footageFiles = 0;
    const entries: ViewerEntry[] = [];
    const takenOff: { id: string; name: string; back: () => void }[] = []; // with their message or in the folder, not in the story
    const others: Attachment[] = []; // PDFs, audio, and files with no picture: listed by name, sent like the rest
    const unseen: { id: string; name: string; note: string; off: () => void }[] = []; // footage with no picture (yet): by name
    const offs = new Map<string, () => void>(); // the cross on each tile
    let files = 0;
    const sources = dropped.map((item) => ({ id: item.id, attachments: item.attachments, sender: item.sender, receivedAt: item.receivedAt, footage: item.footage }));
    if (picked?.footage) sources.push({ id: "picked", attachments: [], sender: { name: "", contact: "", role: "Reporter" }, receivedAt: "", footage: picked.footage });
    for (const item of sources) {
      for (const was of item.attachments) {
        if (seen.has(was.id)) continue;
        seen.add(was.id);
        const file = { ...(fileNow.get(was.id)?.file ?? was), leftOut: was.leftOut };
        const off = (out: boolean) => setDraft((current) => ({ ...current, leftOut: { ...current.leftOut, [file.id]: out } }));
        if (isLeftOut({ leftOut }, file)) { takenOff.push({ id: file.id, name: file.fileName, back: () => off(false) }); continue; }
        files += 1;
        if (isTile(file)) { entries.push({ file: { ...file, leftOut: false }, senderName: item.sender.name, receivedAt: item.receivedAt }); if (!file.ftpPath) offs.set(file.id, () => off(true)); }
        else others.push({ ...file, leftOut: false });
      }
      // The desk's own folder choice, or none: the files of the folder it took off are not in the story
      const footage = ownFolder && item.footage?.path !== footagePath ? null : item.footage;
      for (const raw of footage?.files ?? []) {
        const kind = kindOf(raw);
        const media = asAttachment(raw, kind, footage?.path ?? null);
        const id = `footage:${item.id}:${media.id}`;
        if (seen.has(id)) continue;
        seen.add(id);
        const off = (out: boolean) => setDraft((current) => ({ ...current, footageOff: { ...current.footageOff, [media.ftpPath ?? raw.name]: out } }));
        if (footage && isFootageOff({ footageOff }, footage, raw.name)) { takenOff.push({ id, name: raw.name, back: () => off(false) }); continue; }
        footageFiles += 1;
        offs.set(id, () => off(true));
        if (kind === "other" || !(media.thumbUrl || media.previewUrl)) {
          unseen.push({ id, name: raw.name, note: kind === "other" ? "" : raw.previewState === "pending" ? "Making the preview…" : missingNote(raw), off: () => off(true) });
          continue;
        }
        entries.push({
          file: { ...media, id },
          senderName: raw.name,
          receivedAt: raw.modified ?? "",
          meta: [raw.bytes > 0 ? sizeLabel(media.sizeMb) : "", duration(raw.durationSec), raw.modified ? istStamp(new Date(raw.modified).getTime()) : ""].filter(Boolean).join(" · "),
          missingNote: missingNote(raw),
        });
      }
    }
    return { entries, others, unseen, files, footageFiles, takenOff, offs };
  }, [dropped, picked, leftOut, footageOff, ownFolder, footagePath, fileNow]);
  const takeOff = (file: Attachment, off: boolean) => patch({ leftOut: { ...draft.leftOut, [file.id]: off } });
  // Off this story for good: without noFootage the server would look again on Send and could bring the same folder back
  const clearFolder = () => { mark("footagePath"); patch({ footagePath: null, noFootage: true }); };
  const chosenFiles = (picked?.footage ?? dropped.find((item) => item.footage?.path === footagePath)?.footage)?.files ?? [];
  const pickedFile = footagePath && chosenFiles.length === 1 ? chosenFiles[0].name : null;
  const footageCount = visuals.footageFiles + cameraShown.length;
  // Drive 20 and message files are all files; "footage" is only what came from the camera ingest (owner, 28 Dec 2026)
  const fileCount = visuals.files + visuals.footageFiles + rows.length;
  const plain = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
  const hasCamera = desk.hasCamera;
  /** One that came with a message is noted as taken off: Send takes it off the story. Picked again, it is linked again
   *  if an earlier try had already taken it off (cameraToLink skips the ones still there). */
  const setCameraVideo = (video: CameraVideo, on: boolean) => {
    const came = dropped.some((item) => item.camera?.some((link) => link.path === video.path));
    const off = (draft.cameraOff ?? []).filter((path) => path !== video.path);
    const picks = cameraPicks.filter((x) => x.path !== video.path);
    patch({ camera: on ? [...picks, video] : picks, cameraOff: came && !on ? [...off, video.path] : off });
  };
  const cameraSide: CameraSide | undefined = hasCamera ? {
    search: desk.cameraVideosNew,
    linked: new Set(cameraShown.map((v) => v.path)),
    onChange: async (video, on) => {
      setCameraVideo(video, on);
      return null;
    },
    first: !footagePath && (cameraShown.length > 0 || dropped.some((item) => item.cameraNote)),
  } : undefined;
  const viewIndex = viewing === null ? -1 : visuals.entries.findIndex((entry) => entry.file.id === viewing);
  // The open visual left the draft: close the viewer
  if (viewing !== null && viewIndex < 0) setViewing(null);

  // The dropped stories as the desk has them now: someone else may have edited or decided one meanwhile. One the list
  // no longer shows may only be hidden by a filter, so it stays as it was; Send reads it from the server first.
  const latest = dropped.map((item) => items.find((candidate) => candidate.id === item.id) ?? item);
  const newName = draft.newName.trim();
  // The district folder, before Send: the desk's pick, a changed Location, the story's own, then the reporter's
  const source = target ? items.find((item) => item.id === target) ?? dropped[0] : latest.find((item) => item.district) ?? latest[0];
  const reporterDistrict = reporters.find((reporter) => reporter.id === draft.reporterId)?.cityCode ?? "";
  const folders: District[] = choices.length ? choices : districts;
  const known = (code: string) => (folders.some((district) => district.code === code) ? code : "");
  const chosenFolder = saveFolder({
    picked: filingDistrict, location: "", story: source?.district,
    cleared: edited.has("reporter") && !draft.reporterId && !newName,
    reporterChanged: !!newName || (!!source && draft.reporterId !== (source.reporterId ?? "")),
    reporter: newName ? "" : known(reporterDistrict),
  });
  const folder = { ...chosenFolder, picked: !!filingDistrict };
  const folderName = folders.find((district) => district.code === folder.code)?.name ?? folder.code;
  // The district's places, or its tehsil folders on the drive (Jaipur Rural): asked when the folder changes
  const [placesOf, setPlacesOf] = useState<(DistrictPlaces & { code: string }) | null>(null);
  useEffect(() => {
    if (!folder.code || !allowed) return;
    let current = true;
    districtPlaces(folder.code).then((found) => { if (current) setPlacesOf({ ...found, code: folder.code }); }).catch(() => undefined);
    return () => { current = false; };
  }, [folder.code, allowed]);
  const fetchedPlaces = placesOf?.code === folder.code ? placesOf : null;
  const folderPlaces = fetchedPlaces?.places ?? districts.find((district) => district.code === folder.code)?.places ?? [];
  const byTehsil = !!fetchedPlaces?.tehsil;
  // The place picked for this district; nothing for another one
  const place = draft.place?.district === folder.code && folderPlaces.some((p) => p.folder === draft.place?.folder) ? draft.place.folder : "";
  const placeName = folderPlaces.find((p) => p.folder === place)?.name ?? "";
  // Of the reporter being added, in the district they are saved with
  const subDistrict = draft.subDistrict?.district === folder.code ? draft.subDistrict.name : "";
  const districtMissing = !folder.code && (!noDistrict || !!newName) && (!!draft.reporterId || !!newName);
  const guess = !folder.code && !noDistrict ? source?.districtSuggestion ?? null : null;
  const folderOptions = !folder.code || folders.some((district) => district.code === folder.code) ? folders : [{ code: folder.code, name: folder.code }, ...folders];

  // A slug enables read-only FTP suggestions. No folder is chosen automatically and no FTP file changes.
  const slug = draft.slug.trim();
  const location = folder.code || draft.location;
  const noFootage = !!draft.noFootage && !footagePath;
  useEffect(() => {
    let active = true;
    const timer = window.setTimeout(() => {
      if (!slug || !allowed) { setSuggestions([]); setSearchingFtp(false); return; }
      setSearchingFtp(true);
      searchFootageNew({ q: slug, days: 0, district: location || null }).then((found) => {
        if (active) { setSuggestions(found.results.slice(0, 3)); setSearchingFtp(false); }
      }).catch(() => { if (active) { setSuggestions([]); setSearchingFtp(false); } });
    }, 500);
    return () => { active = false; window.clearTimeout(timer); };
  }, [slug, location, allowed, searchFootageNew]);

  // The draft survives a reload of this tab. Read back once, before anything is written over it or typed. Nothing is
  // asked from the server: the stories are as the desk last saw them, so a change made since shows like any other.
  const [restored, setRestored] = useState(false);
  const linkedHere = useRef<string[]>([]); // drive 19 videos this panel has put on the story being sent
  const kept = useRef<KeptDraft | null>(null);
  const keep = useCallback((next: KeptDraft | null) => { kept.current = next; keepDraft(next); }, []);
  /** Kept at once, not at the next drawing: Send goes on when the desk has left this page */
  const keepMore = (more: Partial<KeptDraft>) => { if (kept.current) keep({ ...kept.current, ...more }); };
  useEffect(() => {
    if (!allowed || restored) return;
    const back = keptDraft(reviewer);
    /* eslint-disable react-hooks/set-state-in-effect -- sessionStorage exists only in the browser, after hydration */
    if (back) {
      setDraft(back.draft);
      setEdited(new Set(back.edited));
      setDropped(back.dropped);
      setMade(back.made);
      setFilingDistrict(back.filing);
      pinned.current = back.pinned;
      setMine(back.mine);
      setNoDistrict(back.noDistrict);
      setNamed(back.named ?? null);
      setLinkSender(back.linkSender ?? true);
      clientId.current = back.clientId;
      seen.current = back.seen;
      ownFiles.current = back.ownFiles;
      linkedHere.current = back.linkedHere;
      approving.current = back.approving;
      if (back.target) { targetId.current = back.target; setTarget(back.target); setServerAttached(true); }
      setOwed(back.files);
    }
    setRestored(true);
    /* eslint-enable react-hooks/set-state-in-effect */
  }, [allowed, restored, reviewer]);

  /** The desk changed a field: the old error is about the story as it was (owner, 26 Dec 2026) */
  const mark = (field: EditedField, byHand = true) => { if (byHand && field !== "footagePath") liveAction("edit_story"); setError(null); setEdited((current) => new Set(current).add(field)); };
  const patch = (next: Partial<NewStoryDraftState>) => setDraft((current) => ({ ...current, ...next }));

  // The purple border, here and on the cards in the chat (owner, 30 Dec 2026)
  const c = useChatColors();
  const hasNews = dropped.length > 0 || !!target;
  useEffect(() => {
    setStoriesInDraft([...new Set([...dropped.map((item) => item.id), ...(target ? [target] : [])])]);
  }, [dropped, target]);
  useEffect(() => () => setStoriesInDraft([]), []);

  // Colleagues see on this story's card that somebody works on it; leaving Intake takes that off
  const liveStory = target ?? dropped[0]?.id ?? null;
  useEffect(() => {
    setLiveDraft(liveStory);
    return () => setLiveDraft(null);
  }, [liveStory]);

  /** Goes up when the editor is emptied: an answer still on its way is about the story before */
  const round = useRef(0);
  const clear = useCallback(() => {
    round.current += 1;
    linkedHere.current = [];
    setAsk(null);
    setDraft(EMPTY_NEW_STORY);
    setDropped([]);
    setRows([]);
    setOwed(0);
    setSuggestions([]);
    setError(null);
    setServerAttached(false);
    setFilingDistrict("");
    pinned.current = false;
    setPickerRound((n) => n + 1);
    setNoDistrict(false);
    setEdited(new Set());
    createdReporter.current = null;
    targetId.current = null;
    setTarget(null);
    clientId.current = "";
    seen.current = null;
    approving.current = null;
    ownFiles.current = 0;
    setCheck(null);
    setRefusal(null);
    setMine(null);
    setMade(null);
    setSlugNote(null);
    setNeeded(false);
    setNamed(null);
    setLinkSender(true);
    setGenerating(false);
    tried.current = [];
    slugAsk.current += 1;
  }, [setCheck, setError]);

  // The story the slug is asked for; the day in it is today
  const slugItem = [...dropped].sort((a, b) => (Date.parse(a.receivedAt) || 0) - (Date.parse(b.receivedAt) || 0))[0]?.id ?? target;
  // A reporter being added has no code saved yet: the one they will get. The district in the slug is always the folder's
  const newReporter = newName ? reporterCode(newName, reporters) : "";
  const slugLocation = folder.code;
  /** Neither the message's own slug nor a generated one */
  const slugTyped = !!draft.slug && edited.has("slug") && made?.slug !== draft.slug;
  const clearSlug = (text: string) => { slugAsk.current += 1; setGenerating(false); setMade(null); mark("slug"); setSlugNote({ slug: "", text }); };
  /** Another reporter, a new name, or none: the slug follows the rule in slugAfterReporter */
  const changeReporter = (reporterId: string, name = "") => {
    const none = !reporterId && !name;
    const same = none ? !draft.reporterId && !draft.newName : reporterId ? reporterId === draft.reporterId : name === draft.newName;
    mark("reporter");
    createdReporter.current = null;
    setNamed(null);
    if (none || pinned.current) { pinned.current = false; setFilingDistrict(""); }
    // Without a reporter the folder goes too, wherever it came from
    if (none) { setNoDistrict(false); setEdited((current) => new Set([...current].filter((field) => field !== "location"))); }
    const slug = same ? draft.slug : slugAfterReporter(draft.slug, slugTyped, !none);
    if (slug !== draft.slug) clearSlug(none ? "Cleared with the reporter. Choose a reporter, then press Generate." : "Cleared: the reporter changed. Press Generate for a new one.");
    else if (!same && slug) setSlugNote({ slug, text: "You typed this slug, so it stays. Check the reporter's name in it." });
    patch({ reporterId, newName: name, slug, ...(name ? {} : { subDistrict: undefined }), ...(none ? { place: undefined, location: "" } : {}) });
  };
  /** The types picked, like tags. A slug Generate made is made again with them; any other has its type part changed here (owner, 28 Dec 2026) */
  const setTypes = (visualType: string) => {
    mark("visualType");
    const follows = !!made && made.slug === draft.slug;
    const reporter = reporters.find((r) => r.id === draft.reporterId);
    const next = follows ? draft.slug : slugWithTypes(draft.slug, draft.visualType, visualType, [newName || reporter?.name || "", newReporter || reporter?.slugCode || ""]);
    if (next !== draft.slug) { mark("slug"); setSlugNote({ slug: next, text: visualType === "NONE" ? "No Visuals: the type was taken out of the slug." : "The type in the slug was changed too." }); }
    patch({ visualType, slug: next });
  };
  const generate = async () => {
    if (!allowed || sending || generating) return;
    const missing = [!draft.story.trim() && "add the Story text", !draft.reporterId && !newName && "add the reporter name from the dropdown", !draft.visualType && "select the visual type"].filter(Boolean);
    if (missing.length) { setNeeded(true); setError(null); announce(`Before Generate: ${missing.join(", ")}.`, "warning"); return; }
    setNeeded(false);
    const ask = ++slugAsk.current;
    const parts = { reporterId: draft.reporterId, location: slugLocation, visualType: draft.visualType, newReporter, newName };
    setGenerating(true);
    liveAction("generate_slug");
    setError(null); setCheck(null);
    try {
      const next = await generateSlug({ ...parts, text: slugText(dropped, draft), itemId: slugItem }, draft.slug ? [...tried.current, draft.slug] : tried.current);
      // Discarded meanwhile, or a message brought its reporter's own slug: that one stays
      if (ask !== slugAsk.current || slugShown.current !== draft.slug) return;
      tried.current.push(next.slug);
      setMade({ ...next, parts });
      setSlugNote(null);
      mark("slug", false);
      patch({ slug: next.slug });
    } catch (cause) {
      if (ask === slugAsk.current) setError(readable(cause, "The slug could not be made. Press Generate again, or type it."));
    } finally {
      if (ask === slugAsk.current) setGenerating(false);
    }
  };
  // The reporter, location or type is another one now, however it changed: the slug Generate made follows, same words
  // With no type picked (one taken off to pick another) the slug waits as it is
  const behind = !sending && slugOutdated(made, { ...draft, location: slugLocation, newReporter, newName });
  const outdated = behind && !!draft.visualType;
  const { reporterId: slugReporter, visualType: slugType } = draft;
  useEffect(() => {
    if (!outdated || !made) return;
    let current = true;
    const parts = { reporterId: slugReporter, location: slugLocation, visualType: slugType, newReporter, newName };
    // A moment later: a new name is typed letter by letter
    const timer = window.setTimeout(() => rebuildSlug({ ...parts, text: "", itemId: slugItem }, made.subject).then((again) => {
      if (!current) return;
      if (!again) throw new Error();
      setMade({ ...again, model: made.model, parts });
      setDraft((now) => (now.slug === made.slug ? { ...now, slug: again.slug } : now));
    }).catch(() => {
      if (!current) return;
      setMade(null);
      setDraft((now) => (now.slug === made.slug ? { ...now, slug: "" } : now));
      setError("The slug could not follow the new reporter, location or type. Press Generate again.");
    }), 400);
    return () => { current = false; window.clearTimeout(timer); };
  }, [outdated, made, slugReporter, slugLocation, newReporter, newName, slugType, slugItem, setError]);

  const namedIn = (from: IntakeItem[], own: ReadonlySet<EditedField>) => (own.has("reporter") && (draft.reporterId || draft.newName) ? null : from.map((one) => namedReporter(one, reporters, one.district?.code ?? "")).find(Boolean) ?? null);
  /** The fields from these messages. A message that names its reporter sets that one; the chat stays with who sent it */
  const fill = (from: NewStoryDraftState, next: IntakeItem[], own: ReadonlySet<EditedField>, added: IntakeItem) => {
    const filled = fillFromMessages(from, next, own, added);
    const found = namedIn(next, own);
    setNamed(found);
    const reporterId = found ? found.reporter?.id ?? "" : filled.reporterId;
    // A slug made here for another reporter goes, as when the desk changes the reporter
    const old = !!made && made.slug === filled.slug && !!from.reporterId && reporterId !== from.reporterId;
    if (old) { setMade(null); setSlugNote({ slug: "", text: "Cleared: the reporter changed. Press Generate for a new one." }); }
    setDraft({ ...filled, reporterId, ...(old ? { slug: "" } : {}) });
  };
  // A message that is not taken always says why, at the top of the panel: a drop that did nothing looked like a broken
  // drag (owner, 23 Dec 2026)
  const addMessage = (item: IntakeItem) => {
    if (!allowed) return;
    if (!restored || sending) { setRefusal({ text: sending ? "The story here is still being worked on. Add this one when it is done." : "New story is still loading. Try again." }); return; }
    if (dropped.some((existing) => existing.id === item.id) || target === item.id) {
      const back = putBack(draft, item, dropped.find((existing) => existing.id === item.id));
      if (back.count) { setError(null); setDraft(back.draft); }
      setRefusal(back.count ? { text: back.count === 1 ? "The item you took off is back in the story." : `The ${back.count} items you took off are back in the story.`, done: true } : { text: "This message is already added." });
      return;
    }
    const alone = selectionProblem([item]);
    if (alone) { setRefusal({ text: alone }); return; }
    if (serverAttached) { setRefusal({ text: "The story here is already saved in Samvadia, so nothing can be added to it.", next: item }); return; }
    const next = [...dropped, item];
    if (!sameSender(next)) {
      const contact = (one: IntakeItem) => (one.sender.contact ?? "").trim().toLowerCase();
      const samePerson = !!contact(item) && dropped.some((one) => contact(one) === contact(item));
      setRefusal({ text: samePerson ? "This message is not linked to the same reporter as the story here, so they cannot become one story." : `This message is from ${item.sender.name || "another sender"}. One story can only hold messages from one sender.`, next: item });
      return;
    }
    const blocked = selectionProblem(next);
    if (blocked) { setRefusal({ text: blocked, next: item }); return; }
    setError(null); setCheck(null); setRefusal(null);
    setDropped(next);
    fill(draft, next, edited, item);
    liveAction("add_story");
  };
  // The Add button on a story does what a drop does (adjusted during render, not in an effect)
  const [taken, setTaken] = useState(0);
  if (incoming && restored && incoming.n !== taken) {
    setTaken(incoming.n);
    const item = items.find((candidate) => candidate.id === incoming.id);
    if (item) addMessage(item);
  }

  const lost = !serverAttached && !sending && latest.some((now) => now.stage !== "new" || !!now.mergedInto);
  const changed = !serverAttached && !sending && !lost && latest.some((now, n) => !sameStory(dropped[n], now));
  const waiting = (target ? [items.find((candidate) => candidate.id === target)] : latest).some((now) => !!now?.attachments.some((file) => file.state === "downloading"));
  /** Show these messages as they are now; the desk's own text is kept, in place or aside */
  const takeMessages = (now: IntakeItem[]) => {
    const next = now.filter((item) => item.stage === "new" && !item.mergedInto);
    // A slug made here was made from the old text: it goes, with its note. The message's own comes back, unless the desk
    // has changed the reporter since
    const old = !!made && made.slug === draft.slug;
    const own = old && !edited.has("reporter") ? new Set([...edited].filter((field) => field !== "slug")) : edited;
    const merged = refill(old ? { ...draft, slug: "" } : draft, dropped, next, own);
    setDropped(next);
    const found = namedIn(next, own);
    setNamed(found);
    setDraft(found ? { ...merged.draft, reporterId: found.reporter?.id ?? "" } : merged.draft);
    if (old) {
      setMade(null);
      setEdited(own);
      setSlugNote(next.length && !merged.draft.slug ? { slug: "", text: "Cleared: the story changed. Press Generate for a new one." } : null);
    }
    if (!next.length) setSlugNote(null);
    setMine((aside) => merged.mine ?? aside);
  };
  /** Read from the server: a story joined to another has left the list, and must not be counted twice */
  const showLatest = async () => {
    if (sendingLock.current) return;
    sendingLock.current = true;
    setSending(true);
    setError(null); setCheck(null);
    try {
      takeMessages((await Promise.all(dropped.map((item) => readStory(item.id)))).map((copy) => copy.item));
    } catch (cause) {
      setError(readable(cause, "The latest version could not be read. Try again; your draft is kept."));
    } finally {
      sendingLock.current = false;
      setSending(false);
    }
  };

  const addFiles = (list: FileList | File[]) => {
    if (!allowed) return;
    if (sending) { setRefusal({ text: "The story here is still being worked on. Attach the files when it is done." }); return; }
    const files = Array.from(list);
    const wrongType = refusedFilesMessage(files.filter((file) => !isAllowedFile(file.name)).map((file) => file.name));
    if (wrongType) setRefusal({ text: wrongType });
    const here = new Set(rows.map((row) => fileKey(row.file)));
    const came = new Set(files.filter((file) => isAllowedFile(file.name)).map(fileKey).filter((key) => !here.has(key))).size;
    if (came) liveAction("attach_files");
    const paid = Math.min(owed, came);
    if (paid) setOwed(owed - paid);
    setRows((current) => {
      const next = [...current];
      let again = paid;
      const existing = new Set(next.map((row) => fileKey(row.file)));
      for (const file of files) {
        const key = fileKey(file);
        if (isAllowedFile(file.name) && !existing.has(key)) {
          next.push({ key: `${++fileSeq.current}-${key}`, file, state: "pending", progress: 0, uploadId: null, again: again-- > 0 });
          existing.add(key);
        }
      }
      return next;
    });
  };

  const uploadRows = async (itemId: string) => {
    const pending = rows.filter((row) => row.state !== "done");
    for (const row of pending) {
      setRows((current) => current.map((r) => r.key === row.key ? { ...r, state: "uploading", progress: 0, message: undefined } : r));
      try {
        await uploadFile(deskUploadHttp, itemId, row.file, abort.current.signal, row.uploadId, {
          onProgress: (sent, total) => setRows((current) => current.map((r) => r.key === row.key ? { ...r, progress: total ? Math.round((sent / total) * 100) : 100 } : r)),
          onUploadId: (uploadId) => setRows((current) => current.map((r) => r.key === row.key ? { ...r, uploadId } : r)),
        });
        setRows((current) => current.map((r) => r.key === row.key ? { ...r, state: "done", progress: 100 } : r));
        ownFiles.current += 1;
      } catch (cause) {
        if (cause instanceof UploadAborted) throw cause;
        const message = cause instanceof Error ? cause.message : "Upload failed.";
        setRows((current) => current.map((r) => r.key === row.key ? { ...r, state: "failed", message } : r));
        throw new Error(`${row.file.name} was not uploaded. Retry Send to Octopus; completed parts and your draft are kept.`);
      }
    }
  };

  const removeRow = async (row: Row) => {
    if (row.state === "done" || row.removing) return;
    const here = round.current;
    if (row.uploadId) {
      setRows((current) => current.map((r) => r.key === row.key ? { ...r, removing: true } : r));
      const out = await cancelUpload(deskUploadHttp, row.uploadId);
      if (!out.removed) {
        setRows((current) => current.map((r) => r.key === row.key ? { ...r, removing: false, ...(out.onStory ? { state: "done" as const, progress: 100 } : {}), message: out.message } : r));
        return;
      }
    }
    setRows((current) => current.filter((r) => r.key !== row.key));
    if (row.again && here === round.current) setOwed((n) => n + 1);
  };
  const discard = () => {
    cancelUploadsQuietly(deskUploadHttp, rows.flatMap((row) => (row.uploadId && row.state !== "done" ? [row.uploadId] : [])));
    clear();
  };
  /** Leave the draft here and begin again with the message that could not join it */
  const startWith = (item: IntakeItem) => {
    if (sending || removing) return;
    const now = items.find((candidate) => candidate.id === item.id) ?? item;
    const blocked = selectionProblem([now]);
    if (blocked) { setRefusal({ text: blocked }); return; }
    discard();
    setDropped([now]);
    fill(EMPTY_NEW_STORY, [now], new Set(), now);
  };
  // A message rejected in Intake leaves the draft with it (RejectDialog said so)
  const removeMessage = useRef<(id: string) => void>(() => undefined);
  useEffect(() => {
    removeMessage.current = (id) => {
      if (sending || !dropped.some((item) => item.id === id) && target !== id) return;
      const rest = latest.filter((item) => item.id !== id);
      // The last message rejected: nothing of it stays, not its folder, reporter or text (owner, 26 Dec 2026)
      if (target === id || !rest.length) { discard(); return; }
      if (target) return;
      const gone = latest.find((item) => item.id === id);
      const its = gone ? withoutEmoji(gone.draft.body).trim() : "";
      takeMessages(rest);
      if (its && edited.has("story")) setDraft((now) => (now.story.includes(its) ? { ...now, story: now.story.replace(its, "").replace(/\n{3,}/g, "\n\n").trim() } : now));
    };
  });
  useEffect(() => {
    const heard = (event: Event) => removeMessage.current((event as CustomEvent<string>).detail);
    window.addEventListener(DRAFT_REMOVE, heard);
    return () => window.removeEventListener(DRAFT_REMOVE, heard);
  }, []);

  /** Someone else, or the reporter, changed the story: show their copy and send nothing */
  const showChanged = (was: IntakeItem, now: IntakeItem): never => {
    const next = takeLatest(draft, was, now);
    seen.current = now;
    ownFiles.current = 0;
    if (dropped.length) setDropped([now]); // its files are shown as well
    setDraft(next.draft);
    setMine((aside) => next.mine ?? aside);
    throw new Error(CHANGED);
  };
  /** From here on it is this one story in Samvadia: every retry goes on with it */
  const hold = (id: string) => { keepMore({ target: id, seen: seen.current, ownFiles: ownFiles.current }); targetId.current = id; setTarget(id); setServerAttached(true); };
  /** The desk went to another page while this was sending: said there too, or a story not sent would go unnoticed */
  const tellAway = (why: string, tone: "attention" | "error" = "attention") => { if (!abort.current.signal.aborted) return; if (awayToast) dismissNotice(awayToast); awayToast = announce(`The new story did not finish sending. ${why} Open Intake to finish it.`, tone); };
  const sent = (id: string, storySlug: string, more = "") => { keep(null); if (awayToast) dismissNotice(awayToast); awayToast = 0; announce(`Sent ${storySlug} to Octopus.${more}`, more.includes("not saved") ? "attention" : "success"); clear(); onCreated(id); };

  /** The desk typed a location; one only filled in follows the story's district, wherever that ends up */
  const asked = edited.has("location") ? draft : { ...draft, location: "" };
  /** The message's number or address is nobody's in the reporter list: ticked, it is saved for the reporter chosen here */
  const unknown = dropped.find((item) => (item.source === "whatsapp" || item.source === "outlook") && !!item.sender.contact && !item.sentBy?.id
    && !reporters.some((r) => r.contacts?.includes(contactKey(item.sender.contact))));
  const chosenReporter = reporters.find((r) => r.id === draft.reporterId);
  const chosenName = newName || chosenReporter?.name || "";
  /** After the story is sent, so it never holds the story back. Resolves to what to add to the notice */
  const saveUnknown = async (reporterId: string): Promise<string> => {
    if (!unknown || !linkSender) return "";
    const what = unknown.source === "outlook" ? "address" : "number";
    const why = await desk.saveSender({ itemId: unknown.id, reporterId, name: chosenName, districtCode: folder.code, subDistrict: "", quiet: true });
    if (!why) return ` ${unknown.sender.contact} is saved for ${chosenName}.`;
    // A cameraman's or a colleague's number is known, only not as a reporter's: nothing to do
    return /^This number is saved as /.test(why) ? "" : ` The ${what} was not saved: ${why}`;
  };

  /** confirmed: the warnings the desk has just read and sends anyway */
  const send = async (confirmed: string[] = []) => {
    if (sendingLock.current || removing) return;
    const problem = sendProblem(draft);
    if (problem) { setError(problem); return; }
    if (districtMissing) { setError(draft.newName.trim() ? "Choose the new reporter's district in Save in folder." : mayHaveNone ? "Choose the district in Save in folder, or No district." : "Choose the district in Save in folder."); return; }
    if (lost || changed) { setError("A story here changed after you added it. Press Use latest first."); return; }
    const visualProblem = storyEntryProblem(draft.visualType);
    if (visualProblem) { setError(visualProblem); return; }
    sendingLock.current = true;
    liveAction("send");
    setSending(true);
    setError(null); setCheck(null);
    // The story's own number before anything is asked: a draft opened again meanwhile finds this same story
    if (!targetId.current && !dropped.length) { clientId.current ||= newClientId(); keepMore({ clientId: clientId.current }); }
    try {
      // Asked first: a refused Send makes no story and combines no messages (owner, 26 Dec 2026)
      if (!approving.current) {
        const stop = await sendCheck({ slug: draft.slug.trim(), itemIds: [...dropped.map((item) => item.id), ...(targetId.current ? [targetId.current] : [])],
          districtCode: folder.code, place, footagePath: draft.footagePath, files: rows.length > 0 || visuals.files > 0 });
        if (stop) throw new Error(stop);
      }
      // The folder on screen now stays, whatever the first tries save: a second press never files it somewhere else
      if (folder.code && !filingDistrict) { pinned.current = true; setFilingDistrict(folder.code); keepMore({ filing: folder.code, pinned: true }); }
      let reporterId = createdReporter.current?.id || draft.reporterId;
      if (!reporterId && draft.newName.trim()) {
        const added = await ensureReporter(draft.newName.trim(), folder.code, subDistrict);
        createdReporter.current = added;
        reporterId = added.id;
        setDraft((current) => ({ ...current, reporterId: added.id, newName: "", subDistrict: undefined }));
        keepMore({ draft: { ...draft, reporterId: added.id, newName: "", subDistrict: undefined } });
      }
      if (!reporterId) throw new Error("Choose a reporter or use + Add reporter. Samvadia needs a saved reporter before it can file this story; your draft is unchanged.");

      const had = targetId.current;
      let id = had;
      if (!id && !dropped.length) {
        const created = await createStory({
          clientId: clientId.current,
          reporterId,
          visualType: draft.visualType || null,
          ...storyPatch(draft.story),
          districtCode: folder.picked ? folder.code : null,
          category: draft.category || null,
          priority: draft.priority,
          slug: draft.slug.trim() || null,
          footagePath: draft.footagePath,
          noFootage,
        });
        if (!created.ok) {
          if (created.id) hold(created.id);
          throw new Error(created.error);
        }
        id = created.id;
      } else if (!id) {
        const blocked = selectionProblem(dropped);
        if (blocked) throw new Error(blocked);
        if (dropped.length > 1) {
          // Combining cannot be taken back lightly: only on the messages as the desk sees them. An earlier try whose
          // answer was lost shows here too, as one story already joined to the other.
          const now = (await Promise.all(dropped.map((item) => readStory(item.id)))).map((copy) => copy.item);
          if (now.some((item, n) => !unchanged(dropped[n], item))) { takeMessages(now); throw new Error(CHANGED); }
        }
        id = await reviewTarget(desk, dropped, null, hold);
      }
      // One dropped story is not ours yet: until something is saved on it, the draft can still take more messages
      if (!dropped.length) hold(id);

      // What is there now decides, not what this page last heard
      const first = await readStory(id);
      const read = first.item;
      if (approving.current === id && read.reviewState === "approved") {
        // The earlier press did get through; only its answer was lost. Anything added after it is not in the story
        const leftOut = Object.keys(reviewPatch(read.draft, wantedDraft(read.draft, asked))).length > 0 || rows.some((row) => row.state !== "done")
          || reporterId !== (read.reporterId ?? "") || draft.visualType !== (read.visualType ?? "")
          || ((edited.has("footagePath") || !!draft.footagePath) && draft.footagePath !== (read.footage?.path ?? null))
          || cameraToLink(draft, read).length > 0 || cameraToTakeOff(draft, read).length > 0 || filesToLeaveOut(draft, read) !== null || footageToLeaveOut(draft, read.footage) !== null;
        if (leftOut) throw new Error("This story has already gone to Octopus. What you changed or added after that is not in it. Do not send it again; discard this draft.");
        sent(id, read.draft.slug, await saveUnknown(reporterId));
        return;
      }
      if (read.stage !== "new" || read.mergedInto) throw new Error("Someone else has already decided this story. Nothing was changed. Discard this draft.");
      const known = had ? seen.current : dropped.length === 1 ? dropped[0] : null;
      if (known) {
        if (!unchanged(known, read, ownFiles.current)) showChanged(known, read);
      } else if (dropped.length) {
        // Just combined: its text must be the pieces the desk read, with nothing newer in it
        const pieces = mergedAs(dropped, read);
        if (!unchanged(pieces, read)) showChanged(pieces, read);
      }
      seen.current = read;
      ownFiles.current = 0;

      // Only what the desk changed is saved: an unchanged slug sent along would count as typed by hand
      const changes = reviewPatch(read.draft, wantedDraft(read.draft, asked));
      const newReporter = reporterId !== (read.reporterId ?? "") ? reporterId : undefined;
      const newType = draft.visualType !== (read.visualType ?? "") && (draft.visualType || edited.has("visualType")) ? draft.visualType || null : undefined;
      // Samvadia builds its own slug again for another reporter, type or place: the one on screen is the one to keep
      if ((newReporter || newType !== undefined || changes.locationCode !== undefined) && draft.slug.trim()) changes.slug = draft.slug.trim();
      const dirtyNow = Object.keys(changes).length > 0 || !!newReporter || newType !== undefined;
      let now = dirtyNow ? (await saveStory(id, first.version, changes, { reporterId: newReporter, visualType: newType })).item : read;
      if (dirtyNow) {
        seen.current = now;
        hold(id);
        // A message that came in between does not stop the save, and may not be in the text just saved
        if ((now.messages?.length ?? 0) !== (read.messages?.length ?? 0) || now.attachments.length !== read.attachments.length) showChanged(read, now);
      }
      // The folder on screen goes first: the server drops footage it found in another district, and takes a pick only
      // from the story's own
      const moving = !!folder.code && folder.code !== (now.district?.code ?? "");
      if (moving) {
        const districtError = await setDistrict(id, folder.code);
        if (districtError) throw new Error(districtError);
        const moved = (await readStory(id)).item;
        if (!unchanged({ ...now, footage: moved.footage, draft: { ...now.draft, slug: moved.draft.slug, locationCode: moved.draft.locationCode } }, moved)) showChanged(now, moved);
        now = moved;
        seen.current = moved;
        hold(id);
      }
      const saved = now;
      const shownSlug = draft.slug.trim();
      setDraft((current) => ({ ...current, slug: saved.draft.slug }));
      const footage = now.footage?.path ?? null;
      const saidNone = now.footage?.status === "none";
      const newFootage = noFootage !== saidNone && !draft.footagePath ? noFootage || edited.has("footagePath")
        : draft.footagePath !== footage && (edited.has("footagePath") || (!!draft.footagePath && !footage && !moving));
      if (newFootage) {
        hold(id);
        const footageError = await setFootage(id, draft.footagePath, noFootage);
        if (footageError) throw new Error(`The story was saved, but the FTP selection was not: ${footageError}`);
      }
      // The desk's own folder choice is not a change by someone else
      const held: IntakeItem = newFootage ? { ...now, footage: { ...(now.footage ?? NO_FOOTAGE), path: draft.footagePath, leftOut: [], status: noFootage ? "none" : now.footage?.status === "none" ? "not_checked" : now.footage?.status ?? "not_checked" } } : now;
      seen.current = held;
      const footageFolder = held.footage?.path ?? null;
      if (footageFolder !== draft.footagePath) {
        // Combining keeps one folder, and it may not be the one shown: the desk sees it before it goes
        setDraft((current) => ({ ...current, footagePath: footageFolder }));
        tellAway("Check its FTP folder.");
        setCheck(!footageFolder ? "Saved, not sent yet. The FTP footage was from another district and is no longer attached. Pick it again if you need it, then press Send to Octopus." : "Saved, not sent yet. The FTP folder shown now is the one that goes with this story: check it and the slug, then press Send to Octopus.");
        return;
      }
      if (!now.draft.slug) throw new Error("Saved, but it has no slug yet. Press Generate or type one, then press Send to Octopus.");
      if (now.draft.slug !== shownSlug) { tellAway("Its slug is new."); setCheck("Saved, not sent yet. The slug is new: check it, then press Send to Octopus."); return; }
      if (rows.some((row) => row.state !== "done")) {
        hold(id);
        await uploadRows(id);
      }
      const videos = cameraToLink(draft, now);
      // One an earlier try linked, and the desk took off here since
      const dropped19 = linkedHere.current.filter((path) => !draft.camera?.some((video) => video.path === path) && now.camera?.some((link) => link.path === path));
      if (videos.length || dropped19.length) hold(id);
      for (const path of dropped19) {
        const cameraError = await desk.setCamera(id, path, false);
        if (cameraError) throw new Error(`The story was saved, but a drive 19 video was not taken off: ${cameraError}`);
        linkedHere.current = linkedHere.current.filter((x) => x !== path);
        keepMore({ linkedHere: linkedHere.current });
      }
      for (const video of videos) {
        // Noted first: when the answer is lost, the video may be on the story all the same
        if (!linkedHere.current.includes(video.path)) linkedHere.current = [...linkedHere.current, video.path];
        keepMore({ linkedHere: linkedHere.current });
        const cameraError = await desk.setCamera(id, video.path, true);
        if (cameraError) throw new Error(`The story was saved, but the drive 19 video ${video.name} was not added: ${cameraError}`);
      }
      const cameToo = cameraToTakeOff(draft, now);
      const staysOut = filesToLeaveOut(draft, now);
      if (cameToo.length || staysOut) hold(id);
      for (const path of cameToo) {
        const cameraError = await desk.setCamera(id, path, false);
        if (cameraError) throw new Error(`The story was saved, but a drive 19 video was not taken off: ${cameraError}`);
      }
      if (staysOut) {
        const mediaError = await desk.leaveOut(id, staysOut);
        if (mediaError) throw new Error(`The story was saved, but the files taken off here are still on it: ${mediaError}`);
      }
      const footageOut = footageToLeaveOut(draft, held.footage);
      if (footageOut && footageFolder) {
        hold(id);
        const footageError = await desk.leaveOutFootage(id, footageFolder, footageOut);
        if (footageError) throw new Error(`The story was saved, but the footage taken off here is still on it: ${footageError}`);
      }
      // Uploads can take minutes: approve only what the desk has seen
      const copy = await readStory(id);
      const last = copy.item;
      if (last.stage !== "new" || last.mergedInto) throw new Error("Someone else has already decided this story. Discard this draft.");
      if (!unchanged(held, last, ownFiles.current)) showChanged(held, last);
      seen.current = last;
      ownFiles.current = 0;
      // The folder on screen is the one used. Sent only when Samvadia would choose another: a district sent along counts
      // as picked by hand
      const choice = folder.code ? (folder.code !== (last.district?.code ?? "") ? { code: folder.code } : undefined) : noDistrict && !last.district ? { noDistrict: true as const } : undefined;
      if (!folder.code && last.district) {
        setFilingDistrict(last.district.code);
        setNoDistrict(false);
        tellAway("Check the folder it is saved in.");
        setCheck(`Saved, not sent yet. It will be saved in the ${last.district.name} folder: check it, then press Send to Octopus.`);
        return;
      }
      hold(id);
      approving.current = id;
      keepMore({ approving: id });
      const result = await approve(id, choice, { place: place || null, confirmed, version: copy.version });
      if (result.status === "district_needed") {
        approving.current = null;
        keepMore({ approving: null });
        throw new Error(`${result.message} Change Save in folder, then press Send to Octopus.`);
      }
      if (result.status === "check_first") {
        approving.current = null;
        keepMore({ approving: null });
        tellAway(result.problems.map((p) => p.message).join(" "));
        setAsk({ problems: result.problems, confirmed: [...confirmed, ...result.problems.map((p) => p.code)] });
        return;
      }
      if (result.status !== "done") {
        // No answer is not a no: ask what became of it before saying so
        const after = await readStory(id).catch(() => null);
        if (after?.item.reviewState !== "approved") throw new Error(after && result.status === "failed" && result.message ? `The story was saved in Samvadia but was not sent to Octopus. ${result.message}` : after ? "The story was saved in Samvadia but was not sent to Octopus. Retry Send to Octopus; it will reuse the same story." : "No answer from Samvadia, so the story may or may not have been sent. Press Send to Octopus again; it checks first and never sends it twice.");
      }
      sent(id, now.draft.slug, await saveUnknown(reporterId));
    } catch (cause) {
      if (cause instanceof UploadAborted) { tellAway("Its files were still uploading.", "error"); return; }
      const why = readable(cause, "The story was not sent. Your draft is unchanged; retry Send to Octopus.");
      tellAway(why, "error");
      setError(why);
    } finally {
      sendingLock.current = false;
      setSending(false);
    }
  };

  const dirty = dropped.length > 0 || rows.length > 0 || owed > 0 || !!draft.slug || !!draft.story || !!draft.reporterId || !!draft.newName || !!draft.footagePath || !!draft.camera?.length
    || !!draft.visualType || !!draft.location || !!draft.category || draft.priority !== "normal";
  const disabled = sending || !allowed || !restored;
  const refusal = refused?.next ? refused : null;
  const removing = rows.some((row) => row.removing);
  const slugProblem = draft.slug ? slugError(draft.slug, folder.code || draft.location) : null;
  const hasReporter = !!draft.reporterId || !!newName;
  /** What Send still waits for: listed beside the button, and red in its field once the story is begun */
  const begun = edited.size > 0 || needed || rows.length > 0 || !!error;
  const missing = dirty && begun && allowed && restored && !sending ? missingParts(draft, !districtMissing) : [];
  /** What Send still waits for, behind the mark beside it */
  const toDo = [missing.length ? `Still needed: ${missing.join(", ")}.` : "", storyTooLong(draft.story) ? "The story is too long." : ""].filter(Boolean).join(" ");
  const slugMissing = missing.includes("Slug") && !generating;
  const tooLong = storyTooLong(draft.story);
  // A file dropped beside the panel is not opened by the browser in place of the desk
  useEffect(() => {
    const stop = (event: DragEvent) => {
      if (event.defaultPrevented || !event.dataTransfer?.types.includes("Files")) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = "none";
    };
    window.addEventListener("dragover", stop);
    window.addEventListener("drop", stop);
    return () => { window.removeEventListener("dragover", stop); window.removeEventListener("drop", stop); };
  }, []);

  // Kept for a reload of this tab, once the earlier one has been read back
  const waitingFiles = rows.filter((row) => row.state !== "done").length;
  useEffect(() => {
    if (!restored) return;
    keep(dirty ? { who: reviewer, draft, edited: [...edited], dropped, seen: seen.current, ownFiles: ownFiles.current, linkedHere: linkedHere.current, approving: approving.current, made, target, clientId: clientId.current, filing: filingDistrict, pinned: pinned.current, mine, noDistrict, named, linkSender, files: waitingFiles + owed } : null);
  }, [restored, keep, dirty, reviewer, draft, edited, dropped, made, target, filingDistrict, mine, noDistrict, named, linkSender, waitingFiles, owed]);

  return (
    <Box
      component="section"
      aria-label="New story"
      onDragOver={(event) => { if (allowed && forPanel(event.dataTransfer.types)) { event.preventDefault(); event.dataTransfer.dropEffect = "copy"; setDragging(true); } }}
      onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false); }}
      onDrop={(event) => {
        setDragging(false);
        if (!forPanel(event.dataTransfer.types)) return;
        event.preventDefault();
        const storyId = event.dataTransfer.getData(STORY_DRAG);
        if (storyId) {
          const item = items.find((candidate) => candidate.id === storyId);
          if (item) addMessage(item); else setRefusal({ text: "That message is no longer in the loaded news. Reload and try again." });
        } else if (event.dataTransfer.files.length) addFiles(event.dataTransfer.files);
      }}
      sx={{ display: "flex", flexDirection: "column", height: "100%", minHeight: 0, backgroundColor: "background.paper", outline: dragging ? "2px solid" : "none", outlineColor: "primary.main", outlineOffset: -2 }}
    >
      <Box sx={{ display: "flex", alignItems: "center", gap: 1, minHeight: 65, px: 2, py: 1.25, borderBottom: "1px solid", borderColor: "divider", flexShrink: 0 }}>
        {onBack && <IconButton onClick={onBack} aria-label={backLabel}><ArrowLeft size={18} /></IconButton>}
        <Box><Typography sx={{ fontSize: "0.9375rem", fontWeight: 700 }}>New story</Typography><Typography sx={{ fontSize: "0.75rem", color: "text.secondary" }}>Drag a message here or press Add on it, or start typing.</Typography></Box>
      </Box>

      <LiveAlsoWorking itemIds={[...dropped.map((item) => item.id), ...(target ? [target] : [])]} />

      {/* Above the scrolling part, so it is always in view */}
      {refusal && <Box role="alert" sx={{ mx: 2, mt: 1.5, p: 1.25, border: "1px solid", borderColor: "warning.main", borderRadius: "8px", flexShrink: 0 }}>
        <Typography sx={{ fontSize: "0.8125rem", fontWeight: 600, color: "warning.main", overflowWrap: "anywhere" }}>{refusal.text}</Typography>
        <Typography sx={{ mt: 0.5, fontSize: "0.75rem", color: "text.secondary" }}>{serverAttached ? "Starting a new story only clears this editor. The saved story stays in Samvadia." : "Starting a new story removes the draft here. Its messages stay in Intake."}{edited.size > 0 || waitingFiles > 0 ? ` You will lose ${[edited.size > 0 ? "what you changed here" : "", waitingFiles > 0 ? `${waitingFiles} attached ${waitingFiles === 1 ? "file" : "files"}` : ""].filter(Boolean).join(" and ")}.` : ""}</Typography>
        <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1, mt: 1 }}>
          <Button size="small" variant="contained" disabled={disabled || removing} onClick={() => { if (refusal.next) startWith(refusal.next); }}>Start new story with it</Button>
          <Button size="small" variant="outlined" onClick={() => setRefusal(null)}>Keep this draft</Button>
        </Box>
      </Box>}

      <Box data-testid="new-story-scroll" sx={{ flex: 1, minHeight: 0, overflowY: "auto", px: 2, py: 2, display: "flex", flexDirection: "column", gap: 1.75, "& > *": { flexShrink: 0 } }}>
        {!allowed && <Box role="note" sx={{ p: 1.25, border: "1px solid", borderColor: "divider", borderRadius: "8px", color: "text.secondary", fontSize: "0.8125rem" }}>Your role can read Intake but cannot create or approve stories.</Box>}
        {(lost || changed) && <Box role="alert" sx={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: 1, p: 1.25, border: "1px solid", borderColor: "warning.main", borderRadius: "8px" }}>
          <Typography sx={{ flex: "1 1 180px", fontSize: "0.75rem", color: "warning.main" }}>{lost ? "A story here is no longer waiting for review." : "Something changed in a story here after you added it."} What you typed yourself stays.</Typography>
          <Button size="small" variant="outlined" onClick={showLatest}>Use latest</Button>
        </Box>}

        <Box sx={{ display: "flex", alignItems: "flex-start", gap: 1 }}>
          <TextField
            fullWidth size="small" label="Slug" value={draft.slug} disabled={disabled || generating} required error={!!slugProblem || slugMissing}
            onChange={(event) => {
              mark("slug");
              const { slug: typed, dropped: other } = typedSlugText(event.target.value);
              setSlugNote(other ? { slug: /[a-z]/.test(draft.slug) ? typed : typed.toUpperCase(), text: "Only English letters, numbers and _ can be in a slug." } : null);
              patch({ slug: /[a-z]/.test(draft.slug) ? typed : typed.toUpperCase() });
            }}
            onBlur={() => { const clean = cleanSlug(draft.slug); if (clean !== draft.slug) patch({ slug: clean }); }}
            helperText={slugProblem ?? (behind && !draft.visualType ? "Pick a visual type: the slug follows." : generating ? "Making the slug…" : slugNote?.slug === draft.slug ? slugNote.text : !draft.slug ? (!hasReporter ? "Add the reporter name from the dropdown, then press Generate." : !draft.visualType ? "Select the visual type, then press Generate. Or type a slug." : "Press Generate, or type one.") : made?.slug === draft.slug && !made.model ? "Made with the rules only: the model did not answer." : undefined)}
            slotProps={{ input: { sx: { fontFamily: MONO, fontWeight: 600 }, endAdornment: draft.slug
              ? <InputAdornment position="end"><IconButton size="small" aria-label="Clear the slug" title="Clear the slug" disabled={disabled || generating} onClick={() => { mark("slug"); setMade(null); setSlugNote(null); patch({ slug: "" }); }}><X size={16} /></IconButton></InputAdornment> : undefined } }}
          />
          <Button variant="outlined" disabled={disabled || generating || outdated} onClick={() => void generate()} startIcon={generating ? <CircularProgress size={14} color="inherit" /> : <Sparkles size={15} />} sx={{ height: 40, flexShrink: 0 }}>Generate</Button>
        </Box>

        <Box component="section" aria-label="Story and visuals" sx={{ border: "1px solid", borderColor: "divider", borderRadius: "12px", backgroundColor: "background.paper", overflow: "hidden", ...(hasNews ? inDraftSx(c) : {}) }}>
          <Box sx={{ position: "relative", px: 1.25, pt: 1, pb: 1.25 }}>
            <TextField
              fullWidth multiline minRows={6} maxRows={14} size="small" variant="standard" label="Story" required value={draft.story} disabled={disabled} error={!!tooLong || missing.includes("Story")}
              onChange={(event) => { mark("story"); patch({ story: event.target.value }); }}
              helperText={tooLong ? `${draft.story.length.toLocaleString("en-IN")} / ${STORY_MAX.toLocaleString("en-IN")} · ${tooLong}` : `${headlineFromStory(draft.story) ? "First line becomes the internal headline. " : ""}${draft.story.length.toLocaleString("en-IN")} / ${STORY_MAX.toLocaleString("en-IN")} · Text-only stories are valid; visuals alone are not.`}
              slotProps={{ input: { disableUnderline: true, sx: { pr: 4.5 } } }}
            />
            {isShortStory(draft.story) && <Typography role="status" sx={{ mt: 0.75, fontSize: "0.75rem", fontWeight: 600, color: "warning.main" }}>This story is very short. Check that nothing is missing before you send it.</Typography>}
            {draft.story.trim() !== "" && <CopyTextButton text={draft.story} label="Copy story text" sx={{ position: "absolute", top: 6, right: 6 }} />}
          </Box>

          <Box sx={{ borderTop: "1px solid", borderColor: "divider", p: 1.25 }}>
            <Box sx={{ display: "flex", alignItems: "center", gap: 1, mb: 1 }}>
              <Typography sx={{ fontSize: "0.8125rem", fontWeight: 600, flex: 1 }}>Visuals</Typography>
              <Button size="small" variant="outlined" startIcon={<FolderSearch size={14} />} disabled={disabled} aria-haspopup="dialog" onClick={() => setPicker(true)}>Pick folder</Button>
            </Box>
            {(dropped.length > 0 || footageCount > 0) && <Typography sx={{ fontSize: "0.75rem", color: "text.secondary", mb: 1 }}><strong>{[fileCount > 0 || !cameraShown.length ? plain(fileCount, "file") : "", cameraShown.length > 0 ? plain(cameraShown.length, "footage", "footage") : ""].filter(Boolean).join(" · ")}</strong>{dropped.length > 0 ? ` · from ${plain(dropped.length, "message")}` : ""}</Typography>}
            {footagePath && !brought && !picked && <Typography role="status" sx={{ fontSize: "0.75rem", color: "text.secondary", mb: 1 }}>Opening the picked folder…</Typography>}
            {picked?.error && <Box role="alert" sx={{ fontSize: "0.75rem", color: "error.main", mb: 1 }}>{picked.error} <Button size="small" onClick={() => setLook((n) => n + 1)}>Try again</Button></Box>}
            {visuals.entries.length > 0 && (
              <Box component="ul" tabIndex={0} aria-label="Dropped visuals" sx={{ listStyle: "none", m: 0, p: 0, mb: 1, display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(96px, 1fr))", gap: "6px", maxHeight: 380, overflowY: "auto", overscrollBehavior: "contain", scrollbarGutter: "stable" }}>
                {visuals.entries.map((entry) => (
                  <Box component="li" key={entry.file.id} sx={{ position: "relative", minWidth: 0 }}>
                    {visuals.offs.has(entry.file.id) && <IconButton size="small" disabled={disabled} aria-label={`Take ${entry.file.fileName} off this story`} title="Take off this story" onClick={visuals.offs.get(entry.file.id)} sx={{ position: "absolute", top: 4, right: 4, zIndex: 2, p: 0.5, color: "#fff", backgroundColor: "rgba(0, 0, 0, 0.65)", "&:hover": { backgroundColor: "rgba(0, 0, 0, 0.85)" }, "&.Mui-focusVisible": { outline: "2px solid", outlineColor: "primary.main" } }}><X size={14} /></IconButton>}
                    <MediaTile file={entry.file} aspect="4 / 3" onOpen={() => setViewing(entry.file.id)} />
                    <Typography aria-hidden sx={{ mt: 0.25, px: 0.25, overflowWrap: "anywhere", fontSize: "0.6875rem", lineHeight: 1.4, color: "text.secondary" }}>{entry.file.fileName}</Typography>
                  </Box>
                ))}
              </Box>
            )}
            {cameraShown.length > 0 && (
              <Box component="ul" aria-label="Drive 19 videos" sx={{ listStyle: "none", m: 0, p: 0, mb: 1 }}>
                {cameraShown.map((v) => (
                  <Box component="li" key={v.path} sx={{ display: "flex", alignItems: "center", gap: 1, py: 0.5 }}>
                    <CameraStill video={v} width={96} />
                    <Box sx={{ flex: 1, minWidth: 0 }}>
                      <Typography sx={{ fontSize: "0.75rem", fontWeight: 600, overflowWrap: "anywhere" }}>{v.name}</Typography>
                      <Typography sx={{ fontSize: "0.6875rem", color: "text.secondary" }}>Drive 19 · {cameraDetails(v)}</Typography>
                    </Box>
                    <IconButton size="small" disabled={disabled} aria-label={`Take ${v.name} off this story`} title="Take off this story" onClick={() => setCameraVideo(v, false)}><X size={14} /></IconButton>
                  </Box>
                ))}
              </Box>
            )}
            {visuals.others.map((file) => (
              <Box key={file.id} sx={{ display: "flex", alignItems: "center", gap: 0.5, mb: 0.5 }}>
                <Box sx={{ flex: 1, minWidth: 0 }}><FileRows files={[file]} onRetry={disabled || !fileNow.has(file.id) ? undefined : (id) => desk.retryDownload(fileNow.get(id)!.itemId, id)} /></Box>
                {!file.ftpPath && <IconButton size="small" disabled={disabled} aria-label={`Take ${file.fileName} off this story`} title="Take off this story" onClick={() => takeOff(file, true)}><X size={14} /></IconButton>}
              </Box>
            ))}
            {visuals.takenOff.length > 0 && (
              <Box component="ul" aria-label="Taken off this story" sx={{ listStyle: "none", m: 0, p: 0, mb: 1, maxHeight: 160, overflowY: "auto" }}>
                {visuals.takenOff.map((file) => (
                  <Box component="li" key={file.id} sx={{ display: "flex", alignItems: "center", gap: 1, fontSize: "0.75rem", color: "text.secondary" }}>
                    <Box component="span" sx={{ flex: 1, minWidth: 0, overflowWrap: "anywhere" }}>Taken off: {file.name}</Box>
                    <Button size="small" disabled={disabled} aria-label={`Put ${file.name} back`} startIcon={<Undo2 size={13} />} onClick={file.back} sx={{ color: "text.primary" }}>Put back</Button>
                  </Box>
                ))}
              </Box>
            )}
            {visuals.unseen.length > 0 && (
              <Box component="ul" tabIndex={0} aria-label="Footage without a picture" sx={{ listStyle: "none", m: 0, p: 0, mb: 1, maxHeight: 160, overflowY: "auto" }}>
                {visuals.unseen.map((f) => (
                  <Box component="li" key={f.id} sx={{ display: "flex", alignItems: "center", gap: 0.5, fontSize: "0.75rem", py: 0.25 }}>
                    <Box sx={{ flex: 1, minWidth: 0, overflowWrap: "anywhere" }}>{f.name}{f.note && <Box component="span" sx={{ color: "text.secondary" }}> · {f.note}</Box>}</Box>
                    <IconButton size="small" disabled={disabled} aria-label={`Take ${f.name} off this story`} title="Take off this story" onClick={f.off}><X size={14} /></IconButton>
                  </Box>
                ))}
              </Box>
            )}
            {draft.footagePath && (
              <Box sx={{ display: "flex", alignItems: "center", gap: 0.5, mb: 1 }}>
                <Typography sx={{ flex: 1, minWidth: 0, fontFamily: MONO, fontSize: "0.6875rem", overflowWrap: "anywhere" }}><Box component="span" sx={{ color: "text.secondary" }}>Drive 20 </Box>{draft.footagePath}</Typography>
                <IconButton size="small" disabled={disabled} aria-label="Take the drive 20 folder off this story" title="Take the folder off this story" onClick={clearFolder}><X size={14} /></IconButton>
              </Box>
            )}
            {searchingFtp && <Typography role="status" sx={{ fontSize: "0.75rem", color: "text.secondary", mb: 0.75 }}>Looking for matching FTP visuals…</Typography>}
            {!searchingFtp && suggestions.length > 0 && (
              <Box sx={{ mb: 1 }}>
                <Typography sx={{ fontSize: "0.75rem", fontWeight: 600, mb: 0.5 }}>Suggested from FTP</Typography>
                {suggestions.map((hit) => <Button key={hit.path} size="small" disabled={disabled} onClick={() => { liveAction("pick_folder"); mark("footagePath"); patch({ footagePath: hit.path, noFootage: undefined }); }} sx={{ display: "block", maxWidth: "100%", textTransform: "none", color: "text.primary", fontFamily: MONO, fontSize: "0.6875rem", overflowWrap: "anywhere" }}>{hit.name}</Button>)}
              </Box>
            )}
            {!visuals.files && !cameraShown.length && !draft.footagePath && !searchingFtp && !suggestions.length && <Typography sx={{ fontSize: "0.75rem", color: "text.secondary", mb: 1 }}>Dropped visuals and FTP matches appear here.</Typography>}
            <Button size="small" startIcon={<Plus size={14} />} disabled={disabled} onClick={() => setUploading(true)} sx={{ color: "text.primary" }}>Attach local files</Button>
            <Box sx={{ display: "flex", flexDirection: "column", gap: 0.75, mt: rows.length ? 1 : 0 }}>
              {rows.map((row) => <UploadRow key={row.key} row={row} disabled={disabled} onRetry={() => void send()} onRemove={() => void removeRow(row)} />)}
            </Box>
          </Box>
        </Box>

        <Box>
          <ReporterPicker key={pickerRound} newName={draft.newName} reporters={reporters} value={draft.reporterId} disabled={disabled} required
            error={(missing.includes("Reporter") || (needed && !hasReporter)) ? (named && !named.reporter ? `Several reporters are called ${named.name}. Pick the right one.` : "Add the reporter name from the dropdown.") : null}
            onReporter={(id) => changeReporter(id)} onCancelName={() => changeReporter("")}
            onName={(name) => { if (name) changeReporter("", name); else patch({ newName: "", reporterId: "" }); }} />
          {named?.reporter && named.reporter.id === draft.reporterId && <Typography role="note" sx={{ mt: 0.5, fontSize: "0.75rem", color: "text.secondary" }}>The message names {named.reporter.name}, so it is set here. The chat stays with {dropped[0]?.sender.name || "its sender"}.</Typography>}
          {unknown && hasReporter && <FormControlLabel sx={{ mt: 0.25, alignItems: "flex-start" }} slotProps={{ typography: { sx: { pt: 0.75, fontSize: "0.75rem", overflowWrap: "anywhere" } } }}
            control={<Checkbox size="small" checked={linkSender} disabled={disabled} onChange={(event) => setLinkSender(event.target.checked)} />}
            label={`Save ${unknown.sender.contact} for ${chosenName}, so their next messages carry this name.${!newName && chosenReporter && !chosenReporter.cityCode && folder.code ? ` Their district will be ${folderName}.` : ""}`} />}
        </Box>
        <Box>
          <TextField select fullWidth size="small" label="Save in folder" value={folder.code || (noDistrict ? "none" : "")} disabled={disabled} required error={missing.includes("Save in folder")}
            onChange={(event) => { const code = event.target.value; pinned.current = false; setError(null); setNoDistrict(code === "none"); setFilingDistrict(code === "none" ? "" : code); }}
            helperText={folder.code ? folder.why : noDistrict ? "The files go to Vartamaan_DND." : draft.newName.trim() ? "Choose the new reporter's district." : draft.reporterId ? "This reporter has no district yet. Choose the folder." : "Shown once a reporter is chosen."}>
            <MenuItem value="">Choose a district</MenuItem>
            {folderOptions.map((district) => <MenuItem key={district.code} value={district.code}>{district.name}</MenuItem>)}
            {mayHaveNone && !source?.district && !draft.newName.trim() && <MenuItem value="none">No district (Vartamaan_DND)</MenuItem>}
          </TextField>
          {folderPlaces.length > 0 && (
            <TextField select fullWidth size="small" label={byTehsil ? "Tehsil" : "Place"} value={place} disabled={disabled} sx={{ mt: 1.5 }}
              onChange={(event) => { setError(null); patch({ place: event.target.value ? { district: folder.code, folder: event.target.value } : undefined }); }}
              helperText={place ? `The files from the messages go in the ${placeName} folder inside ${folderName}. Footage already on the drive stays where it is.`
                : byTehsil ? `${folderName} keeps its stories by tehsil. Pick the tehsil, unless the slug names it.` : `Pick a place if the story is from there. Now it goes in the main ${folderName} folder.`}
              slotProps={{ select: { displayEmpty: true }, inputLabel: { shrink: true } }}>
              <MenuItem value="">{byTehsil ? "The tehsil the slug names" : `${folderName} (main folder)`}</MenuItem>
              {folderPlaces.map((p) => <MenuItem key={p.folder} value={p.folder}>{p.name}</MenuItem>)}
            </TextField>
          )}
          {guess && <Button size="small" variant="outlined" disabled={disabled} onClick={() => { pinned.current = false; setFilingDistrict(guess.code); }} sx={{ mt: 0.75, textTransform: "none" }}>Use {guess.name}? {guess.reason}</Button>}
          {newName && <Box sx={{ mt: 1.5 }}><SubDistrictField district={folder.code} value={subDistrict} disabled={disabled} onChange={(name) => patch({ subDistrict: name ? { district: folder.code, name } : undefined })} /></Box>}
        </Box>
        <Box sx={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 1 }}>
          <TextField select fullWidth size="small" label="Add Visual Type" value={typeList(draft.visualType)} disabled={disabled} error={needed && !draft.visualType} sx={{ gridColumn: "1 / -1" }}
            // One pick closes the list; another type is another click (owner, 2 Jan 2027). While it fades out its rows still take
            // clicks: the second half of a double click must not change the pick
            onChange={(event) => { if (!typesOpen) return; setTypes(typesPicked(draft.visualType, event.target.value as unknown as string[])); setTypesOpen(false); }}
            slotProps={{ select: { multiple: true, open: typesOpen, onOpen: () => setTypesOpen(true), onClose: () => setTypesOpen(false), renderValue: (value) => (
              <Box sx={{ display: "flex", flexWrap: "wrap", gap: 0.5 }}>
                {(value as string[]).map((type) => <Chip key={type} size="small" label={type === "NONE" ? "No Visuals" : type} disabled={disabled}
                  onDelete={() => setTypes(typeList(draft.visualType).filter((one) => one !== type).join("_"))}
                  // The cross takes the type off; it must not open the list
                  deleteIcon={<X size={14} aria-label={`Take ${type} off`} onMouseDown={(event) => event.stopPropagation()} />} />)}
              </Box>
            ) } }}>
            {VISUAL_TYPES.map((type) => {
              const on = typeList(draft.visualType).includes(type.value);
              return <MenuItem key={type.value} value={type.value} disabled={!on && type.value !== "NONE" && typeList(draft.visualType).length >= TYPES_MAX}>
                <Box component="span" sx={{ flex: 1 }}>{type.label}</Box>{on && <Check size={16} aria-hidden />}
              </MenuItem>;
            })}
          </TextField>
          <TextField select fullWidth size="small" label="Category" value={draft.category} disabled={disabled} onChange={(event) => { mark("category"); patch({ category: event.target.value }); }}>
            <MenuItem value="">Not set</MenuItem>{CATEGORIES.map((category) => <MenuItem key={category} value={category}>{category}</MenuItem>)}
          </TextField>
          <TextField select fullWidth size="small" label="Priority" value={draft.priority} disabled={disabled} onChange={(event) => { mark("priority"); patch({ priority: event.target.value as NewStoryDraftState["priority"] }); }}>
            <MenuItem value="normal">Normal</MenuItem><MenuItem value="high">High</MenuItem><MenuItem value="breaking">Breaking</MenuItem>
          </TextField>
        </Box>
      </Box>

      {/* Beside the buttons, not in the scrolling part: always in view */}
      {waiting && !sending && <Box role="status" sx={{ px: 2, pt: 1.25, flexShrink: 0, fontSize: "0.75rem", color: "text.secondary" }}>Waiting for files to download.</Box>}
      {mine && <Box sx={{ display: "flex", flexDirection: "column", gap: 1, px: 2, pt: 1.5, flexShrink: 0, maxHeight: "40%", overflowY: "auto" }}>
        <Box sx={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: 1 }}>
          <Typography sx={{ flex: "1 1 160px", fontSize: "0.75rem", color: "text.secondary" }}>Your own text is kept.</Typography>
          <Button size="small" variant="outlined" disabled={disabled} onClick={() => { mark("story"); patch({ story: mine }); setMine(null); }}>Put my text back</Button>
        </Box>
      </Box>}
      <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 1, px: 2, py: 1.5, borderTop: "1px solid", borderColor: "divider", flexShrink: 0 }}>
        <Button color="error" variant="outlined" disabled={!dirty || sending || !restored || !mayReview} startIcon={!restored && allowed ? <CircularProgress size={15} color="inherit" /> : <Trash2 size={15} />} onClick={() => setConfirmDiscard(true)}>{!restored && allowed ? "Loading…" : "Discard"}</Button>
        <Box sx={{ flex: 1 }} />
        {toDo && <HintMark text={toDo} label="Before you can send" color={missing.length || tooLong ? "error.main" : "text.secondary"} />}
        <Button variant="contained" disabled={disabled || !!sendProblem(draft) || !!slugProblem || lost || changed || waiting || removing || generating || behind || districtMissing} onClick={() => void send()} startIcon={sending ? <CircularProgress size={15} color="inherit" /> : <Upload size={15} />}>{sending ? "Sending…" : "Send to Octopus"}</Button>
      </Box>

      {picker && <FootagePickerDialog currentFile={pickedFile} camera={cameraSide} searchKey={slug || "new-story"} ownDistrict={folder.code || draft.location} current={draft.footagePath} search={searchFootageNew} onClose={() => setPicker(false)} onSave={async (path) => { if (path) liveAction("pick_folder"); mark("footagePath"); patch({ footagePath: path, noFootage: undefined }); setPicker(false); return null; }} intro="Choose the drive, then the footage. Nothing on either drive is changed, moved or copied." />}
      {uploading && <UploadDialog onAdd={addFiles} onClose={() => setUploading(false)} />}
      <MediaViewer entries={visuals.entries} index={viewIndex < 0 ? null : viewIndex} onIndex={(n) => setViewing(visuals.entries[n]?.file.id ?? null)} onClose={() => setViewing(null)} />
      {ask && (
        <Dialog open onClose={() => setAsk(null)} fullWidth maxWidth="xs" aria-labelledby="check-first-title">
          <DialogTitle id="check-first-title" sx={{ fontSize: "1rem", fontWeight: 700 }}>Check before sending</DialogTitle>
          <DialogContent>
            <Box component="ul" sx={{ m: 0, pl: 2.25, display: "flex", flexDirection: "column", gap: 1 }}>
              {ask.problems.map((problem) => <Typography component="li" key={problem.code} sx={{ fontSize: "0.875rem", overflowWrap: "anywhere" }}>{problem.message}</Typography>)}
            </Box>
            <DialogContentText sx={{ mt: 1.5, fontSize: "0.8125rem" }}>Nothing has been sent yet.</DialogContentText>
          </DialogContent>
          <DialogActions>
            <Button autoFocus variant="contained" onClick={() => setAsk(null)}>Go back</Button>
            <Button variant="outlined" color="error" onClick={() => { const { confirmed } = ask; setAsk(null); void send(confirmed); }}>Send anyway</Button>
          </DialogActions>
        </Dialog>
      )}
      {confirmDiscard && (
        <Dialog open onClose={() => setConfirmDiscard(false)} fullWidth maxWidth="xs">
          <DialogTitle>Discard this draft?</DialogTitle>
          <DialogContent><DialogContentText>{serverAttached ? "Samvadia already has this story. This clears only the editor; it does not delete or undo the saved story." : "Your typed details, dropped messages and local files will be removed from this editor. Nothing has been sent to Octopus."}</DialogContentText></DialogContent>
          <DialogActions><Button onClick={() => setConfirmDiscard(false)} sx={{ color: "text.primary" }}>Keep editing</Button><Button color="error" variant="contained" onClick={() => { setConfirmDiscard(false); discard(); }}>Discard draft</Button></DialogActions>
        </Dialog>
      )}
    </Box>
  );
}
