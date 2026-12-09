"use client";

// The magic button: changes only the 3 subject words of the slug (date, city, type and reporter stay). Each tap asks
// POST /desk/items/{id}/slug/magic for a slug whose words differ from the one on screen and from the ones already shown,
// and puts it in the Slug field, where it is edited and saved like a typed one. Shows nothing with the backend off.
import React, { useRef, useState } from "react";
import { Box, ButtonBase, CircularProgress, Tooltip, Typography } from "@mui/material";
import { WandSparkles } from "lucide-react";
import { api, apiEnabled } from "@/lib/api";

interface SlugMagicProps {
  itemId: string;
  /** The slug now in the field: never offered again */
  slug: string;
  disabled?: boolean;
  onPick: (slug: string) => void;
}

const fieldForm = (s: string) => s.toUpperCase().replace(/[^A-Z0-9_]/g, "_");

export default function SlugMagic({ itemId, slug, disabled = false, onPick }: SlugMagicProps) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  // Everything shown for this story so far (the caller keys this component on the story)
  const tried = useRef<string[]>([]);
  if (!apiEnabled) return null;

  const tap = async () => {
    if (busy) return;
    setBusy(true);
    setMessage("");
    try {
      const res = await api<{ choice: { slug: string } | null; locked?: boolean; busy?: boolean }>(`/desk/items/${itemId}/slug/magic`, {
        method: "POST",
        body: { tried: [...tried.current, slug] },
      });
      if (res.choice) {
        const next = fieldForm(res.choice.slug);
        tried.current.push(res.choice.slug);
        onPick(next);
      } else {
        setMessage(res.locked ? "This story is in the feed, so its slug can't change." : res.busy ? "Busy. Try again in a moment." : "No more ideas for this story.");
      }
    } catch {
      setMessage("Could not make a new slug. Try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Box sx={{ display: "flex", alignItems: "center", gap: 0.75, flexShrink: 0 }}>
      <Tooltip title="Magic: change the 3 words">
        <span>
          <ButtonBase
            onClick={tap}
            disabled={disabled || busy}
            aria-label="Magic: change the 3 subject words of the slug"
            sx={{ width: 40, height: 40, borderRadius: 1, border: 1, borderColor: "divider", color: "primary.main", "&:hover": { bgcolor: "action.hover" } }}
          >
            {busy ? <CircularProgress size={16} aria-label="Making a new slug" /> : <WandSparkles size={18} />}
          </ButtonBase>
        </span>
      </Tooltip>
      {message && (
        <Typography role="status" sx={{ fontSize: "0.75rem", color: "text.secondary", maxWidth: 160 }}>
          {message}
        </Typography>
      )}
    </Box>
  );
}
