"use client";

// The slugs the desk can pick from for a story whose slug the house built (GET /desk/items/{id}/slug-choices): the
// suggested one (the mix of the trained model and the rules), the model's own words and the rules' own. One tap puts that
// whole slug in the Slug field, like typing it. Shows nothing while loading, when there is nothing to choose between, or
// when the backend is off; a failed request shows a small Retry. The caller keys this on the story AND its reporter, so a
// changed reporter asks again (the choices are built with the reporter's code and city).
import React, { useEffect, useState } from "react";
import { Box, ButtonBase, Typography } from "@mui/material";
import { api, apiEnabled } from "@/lib/api";
import { MONO } from "@/components/common/shared";

interface SlugChoice {
  id: string;
  label: string;
  subject: string;
  slug: string;
}

interface SlugChoicesProps {
  itemId: string;
  /** The slug now in the field: the matching choice is marked */
  slug: string;
  disabled?: boolean;
  onPick: (slug: string) => void;
}

// The same clean-up the Slug field applies to what is typed
const fieldForm = (s: string) => s.toUpperCase().replace(/[^A-Z0-9_]/g, "_");

export default function SlugChoices({ itemId, slug, disabled = false, onPick }: SlugChoicesProps) {
  // The answer is kept with the story it belongs to; null choices = the request failed
  const [loaded, setLoaded] = useState<{ itemId: string; tries: number; choices: SlugChoice[] | null } | null>(null);
  const [tries, setTries] = useState(0);

  useEffect(() => {
    if (!apiEnabled) return;
    let current = true;
    api<{ choices: SlugChoice[] }>(`/desk/items/${itemId}/slug-choices`)
      .then((r) => current && setLoaded({ itemId, tries, choices: r.choices ?? [] }))
      .catch(() => current && setLoaded({ itemId, tries, choices: null }));
    return () => {
      current = false;
    };
  }, [itemId, tries]);

  if (!apiEnabled || !loaded || loaded.itemId !== itemId || loaded.tries !== tries) return null;
  if (loaded.choices === null) {
    return (
      <Box sx={{ mt: -0.5 }}>
        <ButtonBase onClick={() => setTries((n) => n + 1)} sx={{ fontSize: "0.75rem", color: "text.secondary", textDecoration: "underline" }}>
          Slug choices unavailable. Retry
        </ButtonBase>
      </Box>
    );
  }
  if (loaded.choices.length < 2) return null;
  return (
    <Box role="group" aria-label="Slug choices" sx={{ display: "flex", flexDirection: "column", gap: 0.75, mt: -0.5 }}>
      <Typography sx={{ fontSize: "0.75rem", color: "text.secondary" }}>Choices (tap to use the whole slug)</Typography>
      <Box sx={{ display: "flex", flexWrap: "wrap", gap: 0.75 }}>
        {loaded.choices.map((c) => {
          const next = fieldForm(c.slug);
          const active = next === fieldForm(slug);
          return (
            <ButtonBase
              key={c.id}
              disabled={disabled}
              onClick={() => onPick(next)}
              aria-pressed={active}
              sx={{
                display: "flex", flexDirection: "column", alignItems: "flex-start", px: 1, py: 0.5, borderRadius: 1, textAlign: "left",
                border: 1, borderColor: active ? "primary.main" : "divider", bgcolor: active ? "action.selected" : "transparent",
                "&:hover": { bgcolor: "action.hover" },
              }}
            >
              <Typography sx={{ fontSize: "0.6875rem", color: "text.secondary", lineHeight: 1.2 }}>{c.label}</Typography>
              <Typography sx={{ fontFamily: MONO, fontSize: "0.75rem", fontWeight: 600, lineHeight: 1.3, wordBreak: "break-all" }}>{next}</Typography>
            </ButtonBase>
          );
        })}
      </Box>
    </Box>
  );
}
