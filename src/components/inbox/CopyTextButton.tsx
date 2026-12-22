"use client";

// A small copy icon for the corner of a text box: copies the whole text and says so for a moment.
import React, { useEffect, useState } from "react";
import { IconButton, Tooltip } from "@mui/material";
import { Check, Copy } from "lucide-react";

type State = "idle" | "copied" | "failed";

export default function CopyTextButton({ text, label = "Copy text", sx }: { text: string; label?: string; sx?: object }) {
  const [state, setState] = useState<State>("idle");
  useEffect(() => {
    if (state === "idle") return;
    const t = setTimeout(() => setState("idle"), 1500);
    return () => clearTimeout(t);
  }, [state]);
  const copy = async (event: React.MouseEvent) => {
    event.stopPropagation();
    try {
      await navigator.clipboard.writeText(text);
      setState("copied");
    } catch {
      setState("failed");
    }
  };
  return (
    <Tooltip title={state === "copied" ? "Copied" : state === "failed" ? "Couldn\u2019t copy. Select the text instead." : label}>
      <IconButton size="small" onClick={copy} aria-label={state === "copied" ? "Copied" : label} sx={{ width: 26, height: 26, color: state === "copied" ? "success.main" : state === "failed" ? "error.main" : "text.secondary", "&:hover": { color: "text.primary" }, ...sx }}>
        {state === "copied" ? <Check size={14} /> : <Copy size={14} />}
      </IconButton>
    </Tooltip>
  );
}
