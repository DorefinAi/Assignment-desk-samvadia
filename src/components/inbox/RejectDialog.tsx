"use client";

import React, { useState } from "react";
import { Button, Checkbox, Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel, Radio, RadioGroup, TextField, Typography } from "@mui/material";

const REASONS = ["Duplicate of another story", "Not news / advertising", "Already covered", "Can't verify", "Visuals not usable", "Other"];

/** Same shape as the digital desk's reject dialog: pick one reason, add an optional note ("Other" needs the note).
 *  withTags: the story has brain tags, so the desk can say they are right; a rejected story is a training label too. */
export default function RejectDialog({ headline, onReject, onClose, withTags = false, busy = false, inDraft = false }: { headline: string; onReject: (reason: string, note: string, tagsConfirmed: boolean) => void; onClose: () => void; withTags?: boolean; /** The message is in the open New story draft: rejecting takes it out of there */ inDraft?: boolean; busy?: boolean }) {
  const [reason, setReason] = useState("");
  const [note, setNote] = useState("");
  const [tagsRight, setTagsRight] = useState(false);
  const ready = reason !== "" && (reason !== "Other" || note.trim() !== "");
  return (
    <Dialog open onClose={busy ? undefined : onClose} fullWidth maxWidth="xs" slotProps={{ paper: { sx: { borderRadius: "16px" } } }}>
      <DialogTitle sx={{ fontSize: "1rem", fontWeight: 700, pb: 0.5 }}>Reject this story</DialogTitle>
      <DialogContent>
        <Typography sx={{ fontSize: "0.8125rem", color: "text.secondary", mb: 1.5, display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden" }}>{headline}</Typography>
        {inDraft && <Typography role="alert" sx={{ mb: 1.5, p: 1, border: "1px solid", borderColor: "warning.main", borderRadius: "8px", fontSize: "0.8125rem", color: "warning.main" }}>This message is in your open New story draft. If you reject it, it is also removed from the draft.</Typography>}
        <RadioGroup value={reason} onChange={(e) => setReason(e.target.value)} sx={{ mb: 1.5 }}>
          {REASONS.map((r) => (
            <FormControlLabel key={r} value={r} control={<Radio size="small" />} label={r} slotProps={{ typography: { sx: { fontSize: "0.875rem" } } }} />
          ))}
        </RadioGroup>
        <TextField
          size="small"
          multiline
          minRows={2}
          placeholder={reason === "Other" ? "Why? (needed for Other)" : "Note for the team (optional)"}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          fullWidth
          helperText="Kept with the story so the reporter can be told why."
        />
        {withTags && (
          <FormControlLabel
            sx={{ mt: 1 }}
            control={<Checkbox size="small" checked={tagsRight} onChange={(e) => setTagsRight(e.target.checked)} />}
            label="Tags are right"
            slotProps={{ typography: { sx: { fontSize: "0.875rem" } } }}
          />
        )}
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2.5 }}>
        <Button disabled={busy} onClick={onClose} sx={{ color: "text.primary" }}>
          Cancel
        </Button>
        <Button variant="contained" color="error" onClick={() => onReject(reason, note.trim(), withTags && tagsRight)} disabled={!ready || busy}>
          Reject
        </Button>
      </DialogActions>
    </Dialog>
  );
}
