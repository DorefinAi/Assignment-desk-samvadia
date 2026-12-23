"use client";

// One quiet line on the story card about its district, for a story still to review:
//   undecided, with a suggestion:  Suggested district: Bundi बूंदी (BUN) · dateline लाखेरी   [✓ Use] [Change]
//   decided by the desk:           District: Bundi बूंदी (BUN)  [Change]   or   No district, saved in Vartamaan_DND  [Change]
// Renders nothing on a backend without the district fields.
import React, { useState } from "react";
import { Box, Button, Typography } from "@mui/material";
import { Check, MapPin } from "lucide-react";
import { useDesk } from "@/providers/DeskProvider";
import { IntakeItem } from "@/types/desk";
import DistrictDialog, { NO_DISTRICT_FOLDER } from "./DistrictDialog";

// At least 24 x 24 px (WCAG 2.2 target size), as on the tag row
const ROW_BUTTON = { minHeight: 28, minWidth: 28, fontSize: "0.6875rem" } as const;

interface DistrictLineProps {
  item: IntakeItem;
  meta: string;
  /** Another action on this story (approve, a district save) is running */
  busy: boolean;
  /** Approved, but no folder was found for its files: the line shows, so another district can be picked */
  unsaved?: boolean;
  /** Runs an action as the story's only one, holding Approve, Use and Change until it ends */
  exclusive: <T>(fn: () => Promise<T>) => Promise<T>;
}

export default function DistrictLine({ item, meta, busy, exclusive, unsaved = false }: DistrictLineProps) {
  const desk = useDesk();
  const [error, setError] = useState<string | null>(null);
  const [changing, setChanging] = useState(false);
  const suggestion = item.districtSuggestion;
  const decided = item.districtDecided === true;
  const flags = desk.districtFlags;

  // No flags (meta not loaded, or an older one) hides nothing the data asks for; a switch sent as off hides its piece.
  // Use is only offered when the suggestion shows, and then the decided line shows too, so the line never vanishes.
  const suggestOn = flags === null || flags.suggest;
  const showSuggestion = !!suggestion && !decided && suggestOn;
  // What the desk chose stays in view with a way to change it, until the story is decided
  const showDecided = decided && (suggestOn || flags.atApprove);
  if (!showSuggestion && !showDecided && !unsaved) return null;

  const accept = async () => {
    if (!suggestion) return;
    setError(await exclusive(() => desk.setDistrict(item.id, suggestion.code)));
  };

  const place = (name: string, nameHi: string | null | undefined, code: string) => (
    <>
      <Box component="span" sx={{ fontWeight: 600, color: "text.primary" }}>{name}</Box>
      {nameHi && (
        <Box component="span" lang="hi" sx={{ color: "text.primary" }}>
          {nameHi}
        </Box>
      )}
      <Box component="span">({code})</Box>
    </>
  );

  return (
    <Box role="group" aria-label="Story district" sx={{ px: 1.5, py: 0.5, display: "flex", alignItems: "center", flexWrap: "wrap", columnGap: 1, rowGap: 0.25 }}>
      <Typography component="p" sx={{ m: 0, display: "inline-flex", alignItems: "center", flexWrap: "wrap", columnGap: 0.5, fontSize: "0.75rem", lineHeight: 1.45, color: meta, minWidth: 0 }}>
        <MapPin size={12} aria-hidden style={{ flexShrink: 0, color: showSuggestion ? "#C2410C" : undefined }} />
        {showSuggestion && suggestion ? (
          <>
            <span>Suggested district:</span>
            {place(suggestion.name, suggestion.nameHi, suggestion.code)}
            {suggestion.reason && <span>· {suggestion.reason}</span>}
          </>
        ) : item.district ? (
          <>
            <span>District:</span>
            {place(item.district.name, item.district.nameHi, item.district.code)}
          </>
        ) : flags?.noDistrict === false ? (
          <span>No district yet: choose one before Approve</span>
        ) : (
          <span>
            No district, saved in <Box component="span" sx={{ color: "text.primary", fontWeight: 600 }}>{NO_DISTRICT_FOLDER}</Box>
          </span>
        )}
      </Typography>
      <Box sx={{ ml: "auto", display: "flex", gap: 0.5 }}>
        {showSuggestion && suggestion && (
          <Button size="small" variant="text" color="success" disabled={busy} onClick={accept} startIcon={<Check size={12} />} aria-label={`Use ${suggestion.name} (${suggestion.code}) as the district`} sx={ROW_BUTTON}>
            Use
          </Button>
        )}
        <Button size="small" variant="text" disabled={busy} onClick={() => setChanging(true)} aria-label="Change the district" sx={{ ...ROW_BUTTON, color: "text.primary" }}>
          Change
        </Button>
      </Box>
      {error && <Typography role="alert" sx={{ width: "100%", fontSize: "0.6875rem", color: "error.main" }}>{error}</Typography>}
      {changing && (
        <DistrictDialog
          title="Story district"
          subtitle={item.draft.headline || item.draft.slug}
          suggestion={showSuggestion ? suggestion ?? null : null}
          current={showDecided ? (item.district ? { code: item.district.code } : { noDistrict: true }) : null}
          confirmLabel="Set district"
          onClose={() => setChanging(false)}
          onConfirm={async (choice) => {
            const err = await exclusive(() => desk.setDistrict(item.id, "noDistrict" in choice ? null : choice.code));
            if (!err) setChanging(false);
            return err;
          }}
        />
      )}
    </Box>
  );
}
