"use client";

// What the backend refused or failed at ("This story is already approved."), shown once at the bottom. A result the desk
// asked for (a merge, an un-merge) shows here too, in green: it lives in the desk layout, so it outlasts the chat.
import React, { useState } from "react";
import { Alert, Snackbar } from "@mui/material";
import { useDesk } from "@/providers/DeskProvider";
import { NoticeTone } from "@/providers/deskContext";

export default function DeskNotice() {
  const { notice, noticeTone, noticeId, dismissNotice } = useDesk();
  // The notice on show. Kept after it is dismissed, so its text and colour stay while it slides out (review F8)
  const [shown, setShown] = useState<{ id: number; text: string; tone: NoticeTone } | null>(null);
  if (notice && noticeId !== shown?.id) setShown({ id: noticeId, text: notice, tone: noticeTone });
  const open = !!notice && shown?.id === noticeId;
  return (
    // Keyed on the notice: a new one (the same text again included) starts its own timer
    <Snackbar key={shown?.id ?? 0} open={open} onClose={(_, why) => why !== "clickaway" && dismissNotice()} autoHideDuration={shown?.tone === "success" ? 5000 : 8000} anchorOrigin={{ vertical: "bottom", horizontal: "center" }}>
      <Alert severity={shown?.tone ?? "warning"} variant="filled" onClose={dismissNotice} sx={{ maxWidth: 560, fontSize: "0.8125rem" }}>
        {shown?.text}
      </Alert>
    </Snackbar>
  );
}
