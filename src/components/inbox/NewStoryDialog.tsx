"use client";

// Mobile shortcut to the always-mounted New story panel. The desktop panel is visible without a button;
// this context only switches the one-view-at-a-time narrow layout.
import React, { createContext, useContext, useMemo } from "react";
import { Box, Button } from "@mui/material";
import { Plus } from "lucide-react";
import { useDesk } from "@/providers/DeskProvider";
import { useCan } from "@/hooks/useCan";
import { headerButtonSx } from "@/components/common/shared";

interface NewStory {
  /** Show the panel (one view at a time on narrow screens) */
  open: () => void;
  /** Put a whole story into the panel, as a drop does: for touch, keyboard and screens too narrow to drag across */
  add: (id: string) => void;
}
const NewStoryContext = createContext<NewStory | null>(null);
export const useNewStory = () => useContext(NewStoryContext);

export function NewStoryProvider({ onOpen, onAdd, children }: { onOpen: () => void; onAdd: (id: string) => void; children: React.ReactNode }) {
  const { live } = useDesk();
  const canReview = useCan("intake.review");
  const show = useMemo(() => (canReview && live ? { open: onOpen, add: onAdd } : null), [canReview, live, onOpen, onAdd]);
  return <NewStoryContext.Provider value={show}>{children}</NewStoryContext.Provider>;
}

export function NewStoryButton({ compact = false }: { compact?: boolean }) {
  const newStory = useNewStory();
  if (!newStory) return null;
  return (
    <Button variant="contained" onClick={newStory.open} startIcon={<Plus size={16} aria-hidden />} sx={{ ...headerButtonSx, color: "primary.contrastText", ...(compact ? { px: 1.25, minWidth: 40, "& .MuiButton-startIcon": { m: 0 } } : { px: 2 }), flexShrink: 0 }}>
      <Box component="span" sx={{ display: compact ? "none" : "inline" }}>New story</Box>
      {compact && <Box component="span" sx={{ position: "absolute", width: 1, height: 1, overflow: "hidden", clip: "rect(0 0 0 0)" }}>New story</Box>}
    </Button>
  );
}
