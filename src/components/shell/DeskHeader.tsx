"use client";

// One line under the top bar saying what the page is for. The page's name is the active tab above it.
// Intake has no line: its filter bar (InboxToolbar) takes this place.
// It goes by itself after a while (owner, 2 Jan 2027) and is back the next time the page is opened.
import React, { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { Box, Collapse, Typography } from "@mui/material";
import { canOpen } from "@/lib/rbac";
import { useDesk } from "@/providers/DeskProvider";

const SHOW_MS = 12_000;

const HINTS: Record<string, string> = {
  "/dashboard": "WhatsApp and Outlook intake for one day, and who sent the news.",
  "/ftp": "One folder per approved story, as it is on the newsroom drive.",
  "/feed": "What Octopus reads. Each approved story is one entry.",
  "/access": "Who can see and change what on the assignment desk.",
};

export default function DeskHeader() {
  const pathname = usePathname();
  const { access } = useDesk();
  // A page this person cannot open does not describe itself
  const hint = canOpen(access, pathname) ? HINTS[pathname] : undefined;
  return hint ? <Hint key={pathname} text={hint} /> : null;
}

function Hint({ text }: { text: string }) {
  const [shown, setShown] = useState(true);
  useEffect(() => {
    const timer = setTimeout(() => setShown(false), SHOW_MS);
    return () => clearTimeout(timer);
  }, []);

  return (
    <Collapse in={shown} unmountOnExit sx={{ flexShrink: 0, display: { xs: "none", md: "block" }, "@media (prefers-reduced-motion: reduce)": { transition: "none !important" } }}>
      <Box sx={{ display: "flex", alignItems: "center", minHeight: 36, px: 2.5, borderBottom: "1px solid", borderColor: "divider", backgroundColor: "background.default" }}>
        <Typography noWrap sx={{ fontSize: "0.8125rem", color: "text.secondary" }}>
          {text}
        </Typography>
      </Box>
    </Collapse>
  );
}
