"use client";

// A document, audio file or other non-album file in a pop-up. A PDF is read here, any other document is downloaded;
// without a link the pop-up says so and gives the FTP path instead of pretending.
import React, { useEffect, useState } from "react";
import { Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, IconButton, LinearProgress, Typography } from "@mui/material";
import { Download, ExternalLink, X } from "lucide-react";
import { Attachment } from "@/types/desk";
import { MONO } from "@/components/common/shared";
import { fileExt, sizeLabel } from "./threadModel";

/** Is the PDF really there? Asked before it is shown, so a missing one gets words and not the server's error page */
function useReachable(src: string | null): "asking" | "yes" | "no" {
  const [state, setState] = useState<"asking" | "yes" | "no">("asking");
  useEffect(() => {
    if (!src) return;
    const ask = new AbortController();
    fetch(src, { credentials: "include", signal: ask.signal })
      .then((res) => { setState(res.ok ? "yes" : "no"); ask.abort(); }) // the answer is enough, the frame loads the file
      .catch(() => { if (!ask.signal.aborted) setState("no"); });
    return () => ask.abort();
  }, [src]);
  return state;
}

export default function FileViewerDialog({ file, onClose }: { file: Attachment; onClose: () => void }) {
  const ext = fileExt(file.fileName);
  const src = file.previewUrl ?? file.fileUrl ?? (file.kind === "image" ? (file.thumbUrl ?? null) : null);
  const details = [file.sizeMb > 0 ? sizeLabel(file.sizeMb) : "", ext].filter(Boolean).join(" · ");
  const pdf = ext === "PDF";
  const download = !pdf && !!file.fileUrl && src === file.fileUrl;
  const reachable = useReachable(pdf ? src : null);
  return (
    <Dialog open onClose={onClose} fullWidth maxWidth={src && (pdf || file.kind === "image" || file.kind === "video") ? "md" : "sm"} aria-labelledby="file-viewer-title">
      <DialogTitle id="file-viewer-title" sx={{ display: "flex", alignItems: "flex-start", gap: 1, pr: 1.5 }}>
        <Box sx={{ minWidth: 0, flex: 1 }}>
          <Typography component="span" sx={{ display: "block", fontSize: "0.9375rem", fontWeight: 700, overflowWrap: "anywhere" }}>{file.fileName}</Typography>
          {details && <Typography component="span" sx={{ display: "block", fontSize: "0.75rem", color: "text.secondary" }}>{details}</Typography>}
        </Box>
        <IconButton onClick={onClose} aria-label="Close file"><X size={18} /></IconButton>
      </DialogTitle>
      <DialogContent dividers sx={{ p: src && pdf ? 0 : 2 }}>
        {!src ? (
          <Box role="note">
            <Typography sx={{ fontSize: "0.875rem", fontWeight: 600 }}>This file can{"\u2019"}t be shown here yet.</Typography>
            <Typography sx={{ fontSize: "0.8125rem", color: "text.secondary", mt: 0.5 }}>Samvadia has not provided a viewable copy of it. {file.ftpPath ? "The original is on the FTP at:" : "The original is not on the FTP yet."}</Typography>
            {file.ftpPath && <Typography sx={{ mt: 1, fontFamily: MONO, fontSize: "0.75rem", fontWeight: 600, userSelect: "all", overflowWrap: "anywhere" }}>{file.ftpPath}</Typography>}
          </Box>
        ) : pdf && reachable === "asking" ? (
          <LinearProgress aria-label={`Opening ${file.fileName}`} />
        ) : pdf && reachable === "no" ? (
          <Typography role="alert" sx={{ p: 2, fontSize: "0.875rem" }}>This PDF didn{"\u2019"}t open. Close it and try again{file.ftpPath ? `, or open it from ${file.ftpPath}` : ""}.</Typography>
        ) : pdf ? (
          <Box component="iframe" src={src} title={file.fileName} sx={{ display: "block", width: "100%", height: "72vh", border: 0 }} />
        ) : file.kind === "audio" ? (
          <Box component="audio" controls src={src} aria-label={file.fileName} sx={{ display: "block", width: "100%" }} />
        ) : file.kind === "video" ? (
          <Box component="video" controls playsInline preload="metadata" src={src} aria-label={file.fileName} sx={{ display: "block", width: "100%", maxHeight: "72vh" }} />
        ) : file.kind === "image" ? (
          <Box component="img" src={src} alt={file.fileName} sx={{ display: "block", maxWidth: "100%", maxHeight: "72vh", mx: "auto" }} />
        ) : (
          <Typography sx={{ fontSize: "0.8125rem", color: "text.secondary" }}>This type of file can{"\u2019"}t be shown inside the desk. {download ? "Download it to read it." : "Open it in a new tab to read it."}</Typography>
        )}
      </DialogContent>
      <DialogActions>
        {src && <Button component="a" href={src} target="_blank" rel="noopener noreferrer" startIcon={download ? <Download size={15} /> : <ExternalLink size={15} />} sx={{ color: "text.primary" }}>{download ? "Download" : "Open in new tab"}</Button>}
        <Button variant="contained" onClick={onClose}>Close</Button>
      </DialogActions>
    </Dialog>
  );
}
