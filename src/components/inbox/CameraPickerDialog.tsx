"use client";

// Pick a story's video from the camera ingest drive: opens on the story's day, best matches first. The drive is only read.
import React, { useEffect, useRef, useState } from "react";
import { Box, Button, Checkbox, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel, IconButton, MenuItem, TextField, Typography } from "@mui/material";
import { ChevronLeft, ChevronRight, Search } from "lucide-react";
import { CameraList, IntakeItem } from "@/types/desk";
import { useDesk } from "@/providers/DeskProvider";
import CameraStill from "./CameraStill";
import { cameraDetails, MATCH_LABEL, otherDay } from "./cameraMeta";

const TYPING_PAUSE_MS = 400;
const isDay = (v: string) => /^20\d\d-\d\d-\d\d$/.test(v);

export default function CameraPickerDialog({ item, onClose }: { item: IntakeItem; onClose: () => void }) {
  const { cameraVideos, setCamera } = useDesk();
  const [text, setText] = useState("");
  const [q, setQ] = useState("");
  const [day, setDay] = useState<string | null>(null); // null: the story's own day, which the server knows
  const [days, setDays] = useState(0);
  const [unused, setUnused] = useState(false);
  const [retry, setRetry] = useState(0);
  const [result, setResult] = useState<{ key: string; found?: CameraList; error?: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const linked = new Set((item.camera ?? []).map((l) => l.path));

  useEffect(() => {
    const t = setTimeout(() => setQ(text.trim()), TYPING_PAUSE_MS);
    return () => clearTimeout(t);
  }, [text]);

  const key = JSON.stringify([item.id, q, day, days, unused, retry]);
  const freshFor = useRef(0); // "Look again" reads the drive once, not on every later keystroke
  useEffect(() => {
    let live = true;
    const fresh = retry !== freshFor.current;
    freshFor.current = retry;
    cameraVideos(item.id, { q, day, days, unused, fresh }).then(
      (found) => live && setResult({ key, found }),
      (err: unknown) => live && setResult({ key, error: err instanceof Error ? err.message : "Could not read the camera drive." })
    );
    return () => { live = false; };
  }, [cameraVideos, item.id, q, day, days, unused, retry, key]);

  const loading = result?.key !== key;
  const shownDay = day ?? result?.found?.day ?? "";
  const found = result?.found;

  const change = async (path: string, on: boolean) => {
    setBusy(path);
    setSaveError(await setCamera(item.id, path, on));
    setBusy(null);
  };

  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="md" slotProps={{ paper: { sx: { borderRadius: "16px" } } }}>
      <DialogTitle sx={{ fontSize: "1rem", fontWeight: 700, pb: 0.5 }}>Pick from camera ingest</DialogTitle>
      <DialogContent>
        <Typography sx={{ fontSize: "0.8125rem", color: "text.secondary", mb: 1.5 }}>The video stays on the camera drive. The story keeps a link to it.</Typography>
        <Box sx={{ display: "flex", gap: 1, flexWrap: "wrap", alignItems: "center" }}>
          <TextField size="small" autoFocus label="Search name, reporter or word" value={text} onChange={(e) => setText(e.target.value)} sx={{ flex: 1, minWidth: 220 }}
            slotProps={{ input: { startAdornment: <Search size={15} aria-hidden style={{ marginRight: 8, flexShrink: 0 }} /> }, htmlInput: { maxLength: 200 } }} />
          <Box sx={{ display: "flex", alignItems: "center" }}>
            <IconButton size="small" aria-label="Day before" disabled={!shownDay} onClick={() => setDay(otherDay(shownDay, -1))}><ChevronLeft size={17} /></IconButton>
            <TextField size="small" type="date" label="Day" value={shownDay} onChange={(e) => isDay(e.target.value) && setDay(e.target.value)} slotProps={{ inputLabel: { shrink: true } }} />
            <IconButton size="small" aria-label="Day after" disabled={!shownDay} onClick={() => setDay(otherDay(shownDay, 1))}><ChevronRight size={17} /></IconButton>
          </Box>
          <TextField select size="small" label="Dates" value={days} onChange={(e) => setDays(Number(e.target.value))} sx={{ minWidth: 150 }}>
            {[0, 1, 3, 7].map((n) => <MenuItem key={n} value={n}>{n === 0 ? "This day" : n === 1 ? "1 day either side" : `${n} days either side`}</MenuItem>)}
          </TextField>
          <FormControlLabel control={<Checkbox size="small" checked={unused} onChange={(e) => setUnused(e.target.checked)} />} label="Not used yet" slotProps={{ typography: { sx: { fontSize: "0.8125rem" } } }} />
        </Box>

        <Box aria-busy={loading} sx={{ mt: 1.5, border: "1px solid", borderColor: "divider", borderRadius: "8px", height: { xs: 320, sm: 420 }, overflowY: "auto" }}>
          {loading ? (
            <Box sx={{ display: "grid", placeItems: "center", py: 8 }}><CircularProgress size={22} color="inherit" aria-label="Reading the camera drive" /></Box>
          ) : result?.error || !found?.results.length ? (
            <Box role={result?.error ? "alert" : undefined} sx={{ px: 2, py: 6, textAlign: "center" }}>
              <Typography sx={{ fontSize: "0.8125rem", fontWeight: 600 }}>{result?.error ?? (q ? "No video has all those words" : "No videos for this day")}</Typography>
              {!result?.error && <Typography sx={{ mt: 0.5, fontSize: "0.75rem", color: "text.secondary" }}>Try fewer words, another day or more dates.</Typography>}
              <Button size="small" variant="outlined" onClick={() => setRetry((n) => n + 1)} sx={{ mt: 1.5, borderColor: "divider", color: "text.primary" }}>Look again</Button>
            </Box>
          ) : (
            <Box component="ul" aria-label="Camera videos" sx={{ listStyle: "none", m: 0, p: 0 }}>
              {found.results.map((v) => {
                const on = linked.has(v.path);
                return (
                  <Box component="li" key={v.path} sx={{ display: "flex", alignItems: "center", gap: 1.5, px: 1.5, py: 1, borderBottom: "1px solid", borderColor: "divider" }}>
                    <CameraStill video={v} />
                    <Box sx={{ flex: 1, minWidth: 0 }}>
                      <Typography sx={{ fontSize: "0.8125rem", fontWeight: 600, wordBreak: "break-word" }}>{v.name}</Typography>
                      <Typography sx={{ fontSize: "0.75rem", color: "text.secondary" }}>{cameraDetails(v)}</Typography>
                      {v.match && v.match !== "maybe" && <Typography sx={{ fontSize: "0.75rem", fontWeight: 600, color: "success.main" }}>{MATCH_LABEL[v.match]}</Typography>}
                      {v.usedBy.length > 0 && <Typography sx={{ fontSize: "0.75rem", color: "#C2410C", wordBreak: "break-word" }}>Already on {v.usedBy.join(", ")}</Typography>}
                    </Box>
                    <Button size="small" variant={on ? "contained" : "outlined"} disabled={busy !== null} aria-label={on ? `Take ${v.name} off this story` : `Use ${v.name}`} onClick={() => change(v.path, !on)} sx={on ? { flexShrink: 0 } : { flexShrink: 0, borderColor: "divider", color: "text.primary" }}>
                      {busy === v.path ? <CircularProgress size={14} color="inherit" /> : on ? "Take off" : "Use"}
                    </Button>
                  </Box>
                );
              })}
            </Box>
          )}
        </Box>
        <Typography role="status" sx={{ mt: 1, fontSize: "0.75rem", color: "text.secondary" }}>
          {loading || !found ? " " : found.total > found.results.length ? `Showing ${found.results.length} of ${found.total}. Type a word to narrow it.` : `${found.total} ${found.total === 1 ? "video" : "videos"}.`}
        </Typography>
        {saveError && <Typography role="alert" sx={{ mt: 0.5, fontSize: "0.8125rem", color: "error.main" }}>{saveError}</Typography>}
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2.5 }}><Button variant="contained" onClick={onClose}>Done</Button></DialogActions>
    </Dialog>
  );
}
