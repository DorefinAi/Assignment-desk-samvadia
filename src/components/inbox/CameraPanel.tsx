"use client";

// Camera footage: the story's videos on the camera ingest drive. Exact names attach by themselves on the server; the rest
// are suggestions the desk confirms with Use, or picks in CameraPickerDialog. Only links are saved: the drive is never changed.
import React, { useEffect, useRef, useState } from "react";
import { Box, Button, CircularProgress, IconButton, Tooltip, Typography } from "@mui/material";
import { Check, Copy, Video, X } from "lucide-react";
import { CameraLook, CameraVideo, IntakeItem } from "@/types/desk";
import { useDesk } from "@/providers/DeskProvider";
import CameraStill from "./CameraStill";
import CameraPickerDialog from "./CameraPickerDialog";
import { cameraDetails, MATCH_LABEL } from "./cameraMeta";

/** Nothing found, or the drive did not answer: looked at again this often while the story is on screen */
const LOOK_AGAIN_MS = 30_000;

interface CameraPanelProps {
  item: IntakeItem;
  meta: string;
  canEdit: boolean;
  /** False while the chat is off screen: nothing is asked then */
  visible: boolean;
}

export default function CameraPanel({ item, meta, canEdit, visible }: CameraPanelProps) {
  const { cameraLook, setCamera } = useDesk();
  const links = item.camera ?? [];
  const [look, setLook] = useState<CameraLook | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [lookError, setLookError] = useState<string | null>(null);
  const [looking, setLooking] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);
  const [near, setNear] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const asking = useRef(false); // a look still on its way: the next turn waits for it
  const linkKey = links.map((l) => l.path).join("|");
  // One look per story, only when it is on screen and there is something to say: a note about ingest, or links to check
  const wanted = visible && near && (!!item.cameraNote || links.length > 0);

  useEffect(() => {
    const el = box.current;
    if (!el || near) return;
    const seen = new IntersectionObserver((e) => e.some((x) => x.isIntersecting) && setNear(true), { rootMargin: "200px" });
    seen.observe(el);
    return () => seen.disconnect();
  }, [near]);

  useEffect(() => {
    if (!wanted) return;
    let live = true;
    asking.current = true;
    const answered = () => { asking.current = false; setLooking(false); };
    cameraLook(item.id).then(
      (found) => { if (live) { setLook(found); setLookError(null); answered(); } },
      (err: unknown) => { if (live) { setLookError(err instanceof Error ? err.message : "Could not read the camera drive."); answered(); } }
    );
    return () => { live = false; asking.current = false; };
  }, [wanted, cameraLook, item.id, linkKey, attempt]);

  const notFound = !!look && links.length === 0 && look.suggestions.length === 0;
  const lookAgain = wanted && !picking && (!!lookError || notFound);
  useEffect(() => {
    if (!lookAgain) return;
    const timer = setInterval(() => {
      const at = box.current?.getBoundingClientRect();
      // Only for a story someone can see: not in a hidden tab, not scrolled away
      if (asking.current || document.hidden || !at || at.bottom < 0 || at.top > window.innerHeight) return;
      setAttempt((n) => n + 1);
    }, LOOK_AGAIN_MS);
    return () => clearInterval(timer);
  }, [lookAgain]);

  const retry = () => { if (looking) return; setLooking(true); setAttempt((n) => n + 1); };

  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(null), 1500);
    return () => clearTimeout(t);
  }, [copied]);

  const change = async (path: string, on: boolean) => {
    setBusy(path);
    setError(await setCamera(item.id, path, on));
    setBusy(null);
  };

  const linked = new Set(links.map((l) => l.path));
  const suggestions = (look?.suggestions ?? []).filter((v) => !linked.has(v.path));
  const missing = new Set(look?.missing ?? []);
  const again = (label: string) => (
    <Button size="small" aria-disabled={looking} onClick={retry} sx={{ ml: 0.5, minHeight: 24, py: 0, color: "text.primary" }}>{looking ? "Looking…" : label}</Button>
  );
  const quiet = { borderColor: "divider", color: "text.primary", flexShrink: 0 };
  const row = (v: CameraVideo, details: string, actions: React.ReactNode, warn?: string) => (
    <Box component="li" key={v.path} sx={{ display: "flex", alignItems: "center", gap: 1.25, py: 0.75 }}>
      <CameraStill video={v} width={88} />
      <Box sx={{ flex: 1, minWidth: 0 }}>
        <Typography sx={{ fontSize: "0.8125rem", fontWeight: 600, wordBreak: "break-word" }}>{v.name}</Typography>
        <Typography sx={{ fontSize: "0.75rem", color: meta }}>{details}</Typography>
        {warn && <Typography sx={{ fontSize: "0.75rem", color: "error.main" }}>{warn}</Typography>}
      </Box>
      {actions}
    </Box>
  );

  return (
    <Box ref={box} component="section" aria-label="Camera footage" sx={{ px: 1.75, py: 1 }}>
      <Box sx={{ display: "flex", alignItems: "center", gap: 1, flexWrap: "wrap" }}>
        <Video size={15} aria-hidden />
        <Typography component="h3" sx={{ fontSize: "0.8125rem", fontWeight: 600 }}>Camera footage</Typography>
        {links.length > 0 && <Typography sx={{ fontSize: "0.75rem", color: meta }}>{links.length} {links.length === 1 ? "video" : "videos"}</Typography>}
        {canEdit && <Button size="small" variant="outlined" onClick={() => setPicking(true)} aria-haspopup="dialog" sx={{ ...quiet, ml: "auto" }}>Pick from camera ingest</Button>}
      </Box>

      {links.length > 0 && (
        <Box component="ul" aria-label="Videos on this story" sx={{ listStyle: "none", m: 0, p: 0 }}>
          {links.map((v) => row(v, [v.how === "desk" ? "Picked by the desk" : "Attached by itself", cameraDetails(v)].filter(Boolean).join(" · "), (
            <>
              <Tooltip title={copied === v.path ? "Copied" : "Copy path"}>
                <IconButton size="small" aria-label={`Copy the path of ${v.name}`} onClick={() => navigator.clipboard?.writeText(v.shownPath).then(() => setCopied(v.path), () => undefined)}>
                  {copied === v.path ? <Check size={15} /> : <Copy size={15} />}
                </IconButton>
              </Tooltip>
              {canEdit && <Tooltip title="Take off this story"><span>
                <IconButton size="small" aria-label={`Take ${v.name} off this story`} disabled={busy !== null} onClick={() => change(v.path, false)}><X size={15} /></IconButton>
              </span></Tooltip>}
            </>
          ), missing.has(v.path) ? "Not on the camera drive any more" : undefined))}
        </Box>
      )}

      {suggestions.length > 0 && (
        <>
          <Typography sx={{ mt: 0.75, fontSize: "0.75rem", fontWeight: 600, color: meta }}>Could be this story&apos;s</Typography>
          <Box component="ul" aria-label="Suggested videos" sx={{ listStyle: "none", m: 0, p: 0 }}>
            {suggestions.map((v) => row(v, [v.match ? MATCH_LABEL[v.match] : "", cameraDetails(v)].filter(Boolean).join(" · "), canEdit ? (
              <Button size="small" variant="outlined" disabled={busy !== null} aria-label={`Use ${v.name}`} onClick={() => change(v.path, true)} sx={quiet}>
                {busy === v.path ? <CircularProgress size={14} color="inherit" /> : "Use"}
              </Button>
            ) : null, v.usedBy.length ? `Already on ${v.usedBy.join(", ")}` : undefined))}
          </Box>
        </>
      )}

      {item.cameraNote && !links.length && !suggestions.length && !lookError && (
        <Typography sx={{ mt: 0.5, fontSize: "0.75rem", color: meta }}>
          {look ? "The message says camera ingest, but no video matches yet." : "Looking on the camera drive…"}
          {look && again("Look again")}
        </Typography>
      )}
      {item.stage === "published" && canEdit && links.length > 0 && (
        <Typography sx={{ mt: 0.5, fontSize: "0.75rem", color: meta }}>Changed after sending? Press Send update to put it in Octopus.</Typography>
      )}
      {wanted && lookError && (
        <Box sx={{ display: "flex", alignItems: "center", flexWrap: "wrap", mt: 0.5 }}>
          <Typography role="alert" sx={{ fontSize: "0.75rem", color: "error.main" }}>{lookError}</Typography>
          {again("Try again")}
        </Box>
      )}
      {error && <Typography role="alert" sx={{ mt: 0.5, fontSize: "0.75rem", color: "error.main" }}>{error}</Typography>}
      {picking && <CameraPickerDialog item={item} onClose={() => setPicking(false)} />}
    </Box>
  );
}
