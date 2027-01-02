"use client";

import React, { ReactNode } from "react";
import { Alert, Box, Button, CircularProgress } from "@mui/material";

/** The wait, the error with Try again, or the page. What was read before stays while it is read again. */
export default function Loaded({ ready, error, onRetry, label, children }: { ready: boolean; error: string | null; onRetry: () => void; label: string; children: ReactNode }) {
  return (
    <>
      {error && <Alert severity="error" sx={{ mb: 2 }} action={<Button color="inherit" size="small" onClick={onRetry}>Try again</Button>}>{error}</Alert>}
      {ready ? children : !error && <Box sx={{ display: "grid", placeItems: "center", py: 6 }}><CircularProgress size={22} color="inherit" aria-label={label} /></Box>}
    </>
  );
}
