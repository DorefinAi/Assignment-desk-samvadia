"use client";

// A document, audio file or other non-album file in a pop-up. Samvadia serves a viewer copy for some files
// only; without one the pop-up says so and gives the FTP path instead of pretending.
import React from "react";
import { Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, IconButton, Typography } from "@mui/material";
import { ExternalLink, X } from "lucide-react";
import { Attachment } from "@/types/desk";
import { MONO } from "@/components/common/shared";
import { fileExt, sizeLabel } from "./threadModel";

export default function FileViewerDialog({ file, onClose }: { file: Attachment; onClose: () => void }) {
  const ext = fileExt(file.fileName);
  const src = file.previewUrl ?? (file.kind === "image" ? (file.thumbUrl ?? null) : null);
  const details = [file.sizeMb > 0 ? sizeLabel(file.sizeMb) : "", ext].filter(Boolean).join(" · ");
  const pdf = ext === "PDF";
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
        ) : pdf ? (
          <Box component="iframe" src={src} title={file.fileName} sx={{ display: "block", width: "100%", height: "72vh", border: 0 }} />
        ) : file.kind === "audio" ? (
          <Box component="audio" controls src={src} aria-label={file.fileName} sx={{ display: "block", width: "100%" }} />
        ) : file.kind === "video" ? (
          <Box component="video" controls playsInline preload="metadata" src={src} aria-label={file.fileName} sx={{ display: "block", width: "100%", maxHeight: "72vh" }} />
        ) : file.kind === "image" ? (
          <Box component="img" src={src} alt={file.fileName} sx={{ display: "block", maxWidth: "100%", maxHeight: "72vh", mx: "auto" }} />
        ) : (
          <Typography sx={{ fontSize: "0.8125rem", color: "text.secondary" }}>This type of file can{"\u2019"}t be shown inside the desk. Open it in a new tab to read it.</Typography>
        )}
      </DialogContent>
      <DialogActions>
        {src && <Button component="a" href={src} target="_blank" rel="noopener noreferrer" startIcon={<ExternalLink size={15} />} sx={{ color: "text.primary" }}>Open in new tab</Button>}
        <Button variant="contained" onClick={onClose}>Close</Button>
      </DialogActions>
    </Dialog>
  );
}
