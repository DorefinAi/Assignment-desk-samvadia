"use client";

// A camera video's picture, made by the server when it comes on screen. Pressing it plays the first 20 seconds.
import React, { useEffect, useRef, useState } from "react";
import { Box, ButtonBase, Dialog, IconButton, Typography } from "@mui/material";
import { Play, VideoOff, X } from "lucide-react";
import { API_URL } from "@/lib/api";
import { CameraVideo } from "@/types/desk";
import { takeTurn } from "./cameraMeta";

const url = (kind: "still" | "clip", path: string) => `${API_URL}/desk/camera/${kind}?${new URLSearchParams({ path })}`;

export default function CameraStill({ video, width = 112 }: { video: CameraVideo; width?: number }) {
  const [src, setSrc] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [clipFailed, setClipFailed] = useState(false);
  const box = useRef<HTMLButtonElement>(null);
  const done = useRef<() => void>(() => {});

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    let cancel = () => {};
    const seen = new IntersectionObserver((entries) => {
      if (!entries.some((e) => e.isIntersecting)) return;
      seen.disconnect();
      cancel = takeTurn((release) => { done.current = release; setSrc(url("still", video.path)); });
    });
    seen.observe(el);
    return () => { seen.disconnect(); cancel(); };
  }, [video.path]);

  return (
    <>
      <ButtonBase ref={box} onClick={() => { setClipFailed(false); setPlaying(true); }} aria-label={`Play the start of ${video.name}`}
        sx={{ position: "relative", width, aspectRatio: "16 / 9", flexShrink: 0, borderRadius: "6px", overflow: "hidden", backgroundColor: "#1f2937", color: "#fff" }}>
        {src && !failed && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={src} alt="" onLoad={() => done.current()} onError={() => { done.current(); setFailed(true); }} style={{ width: "100%", height: "100%", objectFit: "cover" }} />
        )}
        <Box component="span" aria-hidden sx={{ position: "absolute", inset: 0, display: "grid", placeItems: "center" }}>
          {failed ? <VideoOff size={16} /> : <Play size={16} fill="currentColor" />}
        </Box>
      </ButtonBase>
      {playing && (
        <Dialog open onClose={() => setPlaying(false)} maxWidth="md" slotProps={{ paper: { "aria-label": video.name } }}>
          <Box sx={{ p: 1.5, width: { xs: "auto", sm: 640 } }}>
            <Box sx={{ display: "flex", justifyContent: "flex-end", mb: 0.5 }}>
              <IconButton size="small" autoFocus aria-label="Close video" onClick={() => setPlaying(false)}><X size={18} /></IconButton>
            </Box>
            {clipFailed ? (
              <Typography role="alert" sx={{ py: 4, textAlign: "center", fontSize: "0.875rem" }}>This video can&apos;t be played here. Open it from the camera drive.</Typography>
            ) : (
              <video src={url("clip", video.path)} controls autoPlay playsInline onError={() => setClipFailed(true)} style={{ width: "100%", borderRadius: 6, background: "#000", aspectRatio: "16 / 9" }} />
            )}
            <Typography sx={{ mt: 1, fontSize: "0.8125rem", fontWeight: 600, wordBreak: "break-word" }}>{video.name}</Typography>
            <Typography sx={{ fontSize: "0.75rem", color: "text.secondary" }}>First 20 seconds, small size</Typography>
          </Box>
        </Dialog>
      )}
    </>
  );
}
