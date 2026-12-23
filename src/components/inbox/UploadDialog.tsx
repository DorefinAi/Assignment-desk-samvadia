"use client";

// Upload pop-up of New story: choose or drop local files, review the list, then add them to the draft.
// Nothing is sent here; the files upload when the story goes to Octopus.
import React, { useRef, useState } from "react";
import { Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, IconButton, Typography } from "@mui/material";
import { Trash2, UploadCloud } from "lucide-react";
import { fileSize, isAllowedFile, refusedFilesMessage, UPLOAD_ACCEPT } from "@/lib/uploads";

const keyOf = (file: File) => `${file.name}:${file.size}:${file.lastModified}`;

export default function UploadDialog({ onAdd, onClose }: { onAdd: (files: File[]) => void; onClose: () => void }) {
  const [files, setFiles] = useState<File[]>([]);
  const [refused, setRefused] = useState<string | null>(null);
  const [over, setOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  const take = (list: FileList | File[] | null) => {
    const incoming = Array.from(list ?? []);
    setRefused(refusedFilesMessage(incoming.filter((file) => !isAllowedFile(file.name)).map((file) => file.name)));
    setFiles((current) => {
      const seen = new Set(current.map(keyOf));
      return [...current, ...incoming.filter((file) => isAllowedFile(file.name) && !seen.has(keyOf(file)) && !!seen.add(keyOf(file)))];
    });
  };
  // React events bubble through the portal to the New story drop area: keep these drops in the pop-up
  const stop = (event: React.DragEvent) => { event.preventDefault(); event.stopPropagation(); };

  return (
    <Dialog open onClose={(_, reason) => { if (reason !== "backdropClick" || !files.length) onClose(); }} fullWidth maxWidth="sm" aria-labelledby="upload-title" onDragOver={stop} onDrop={stop}>
      <DialogTitle id="upload-title">Upload files</DialogTitle>
      <DialogContent sx={{ display: "flex", flexDirection: "column", gap: 1.5 }}>
        <Box
          onDragOver={(event) => { stop(event); setOver(true); }}
          onDragLeave={() => setOver(false)}
          onDrop={(event) => { stop(event); setOver(false); take(event.dataTransfer.files); }}
          sx={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 1, px: 2, py: 3, textAlign: "center", border: "1px dashed", borderColor: over ? "text.primary" : "divider", borderRadius: "12px", backgroundColor: over ? "action.hover" : "transparent" }}
        >
          <UploadCloud size={26} aria-hidden />
          <Typography sx={{ fontSize: "0.875rem", fontWeight: 600 }}>Drop photos, videos, audio or PDFs here</Typography>
          <Typography sx={{ fontSize: "0.75rem", color: "text.secondary" }}>They are added to this story and upload when you send it to Octopus.</Typography>
          <input ref={input} type="file" multiple hidden accept={UPLOAD_ACCEPT} data-testid="upload-input" onChange={(event) => { take(event.target.files); event.target.value = ""; }} />
          <Button variant="outlined" onClick={() => input.current?.click()} sx={{ borderColor: "divider", color: "text.primary" }}>Choose files</Button>
        </Box>
        {refused && <Typography role="alert" sx={{ fontSize: "0.75rem", color: "error.main" }}>{refused}</Typography>}
        {files.length > 0 && (
          <Box component="ul" aria-label="Chosen files" sx={{ listStyle: "none", m: 0, p: 0, display: "flex", flexDirection: "column", gap: 0.5, maxHeight: 240, overflowY: "auto" }}>
            {files.map((file) => (
              <Box component="li" key={keyOf(file)} sx={{ display: "flex", alignItems: "center", gap: 1, px: 1, py: 0.5, border: "1px solid", borderColor: "divider", borderRadius: "8px" }}>
                <Typography noWrap title={file.name} sx={{ flex: 1, minWidth: 0, fontSize: "0.8125rem" }}>{file.name}</Typography>
                <Typography sx={{ flexShrink: 0, fontSize: "0.75rem", color: "text.secondary", fontVariantNumeric: "tabular-nums" }}>{fileSize(file.size)}</Typography>
                <IconButton size="small" aria-label={`Remove ${file.name}`} onClick={() => setFiles((current) => current.filter((f) => f !== file))}><Trash2 size={14} /></IconButton>
              </Box>
            ))}
          </Box>
        )}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} sx={{ color: "text.primary" }}>Cancel</Button>
        <Button variant="contained" disabled={files.length === 0} onClick={() => { onAdd(files); onClose(); }}>{files.length === 0 ? "Add files" : `Add ${files.length} ${files.length === 1 ? "file" : "files"}`}</Button>
      </DialogActions>
    </Dialog>
  );
}
