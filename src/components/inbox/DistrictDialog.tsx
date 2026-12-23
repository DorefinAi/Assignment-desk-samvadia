"use client";

// Pick a story's district: a searchable list with the suggested one first, and, kept apart from the list, "No
// district", which saves the files in Vartamaan_DND. Used by "Change" on the suggestion line and by Approve when the
// story has no district yet. Same dialog conventions as RejectDialog.
import React, { useEffect, useMemo, useRef, useState } from "react";
import { Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, Radio, TextField, Typography } from "@mui/material";
import { useDesk } from "@/providers/DeskProvider";
import { District, DistrictChoice, DistrictSuggestion } from "@/types/desk";
import { MONO } from "@/components/common/shared";

/** The FTP folder a story with no district is saved in */
export const NO_DISTRICT_FOLDER = "Vartamaan_DND";
const NONE = "__none__";

const ROW = { display: "flex", alignItems: "center", gap: 0.5, pr: 1, borderRadius: "8px", cursor: "pointer", fontSize: "0.875rem", minHeight: 36, "&:hover": { backgroundColor: "action.hover" } } as const;

const fold = (s: string) => s.toLocaleLowerCase().normalize("NFC");
const matches = (d: District, q: string) => !q || [d.code, d.name, d.nameHi ?? ""].some((v) => fold(v).includes(q));

interface DistrictDialogProps {
  title: string;
  /** The story's headline or slug, under the title */
  subtitle?: string;
  /** Why the dialog opened, in plain words */
  message?: string;
  /** The backend refused without a district (409 district_needed): the message shows in the desk-decision colour */
  urgent?: boolean;
  suggestion: DistrictSuggestion | null;
  /** What the desk already chose, selected at the start; the suggestion is otherwise */
  current?: DistrictChoice | null;
  /** What Confirm says, e.g. "Approve" or "Set district" */
  confirmLabel: string;
  /** Resolves to an error to show, or null when done (the caller closes the dialog) */
  onConfirm: (choice: DistrictChoice) => Promise<string | null>;
  onClose: () => void;
}

export default function DistrictDialog({ title, subtitle, message, urgent = false, suggestion, current, confirmLabel, onConfirm, onClose }: DistrictDialogProps) {
  const { districtChoices, districtFlags } = useDesk();
  const mayHaveNone = districtFlags?.noDistrict !== false;
  const [list, setList] = useState<District[] | "loading" | "failed">("loading");
  const [attempt, setAttempt] = useState(0);
  const [query, setQuery] = useState("");
  // The suggestion starts selected, so accepting it is one click on Confirm
  const [value, setValue] = useState<string>(current && (mayHaveNone || !("noDistrict" in current)) ? ("noDistrict" in current ? NONE : current.code) : (suggestion?.code ?? ""));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let live = true;
    void districtChoices().then((l) => live && setList(l ?? "failed"));
    return () => {
      live = false;
    };
  }, [districtChoices, attempt]);

  // The suggestion first (even when the list did not load), then the rest by name
  const all = useMemo(() => {
    const loaded = typeof list === "object" ? list : [];
    const sugg: District | null = suggestion ? { code: suggestion.code, name: suggestion.name, nameHi: suggestion.nameHi ?? loaded.find((d) => d.code === suggestion.code)?.nameHi ?? null } : null;
    return sugg ? [sugg, ...loaded.filter((d) => d.code !== sugg.code)] : loaded;
  }, [list, suggestion]);
  const q = fold(query.trim());
  const shown = all.filter((d) => matches(d, q));
  const picked = value === NONE ? null : all.find((d) => d.code === value) ?? null;

  const confirm = async () => {
    if (!value) return;
    setSaving(true);
    setError(null);
    const err = await onConfirm(value === NONE ? { noDistrict: true } : { code: value });
    setSaving(false);
    if (err) setError(err);
  };

  const option = (d: District) => {
    const id = `district-opt-${d.code}`;
    const isSuggested = suggestion?.code === d.code;
    return (
      <Box component="label" key={d.code} htmlFor={id} sx={{ ...ROW, backgroundColor: value === d.code ? "action.selected" : undefined }}>
        <Radio id={id} size="small" name="district" value={d.code} checked={value === d.code} onChange={() => setValue(d.code)} />
        <Box component="span" sx={{ fontWeight: 600 }}>{d.name}</Box>
        {d.nameHi && <Box component="span" lang="hi" sx={{ color: "text.secondary" }}>{d.nameHi}</Box>}
        <Box component="span" sx={{ color: "text.secondary", fontSize: "0.75rem" }}>({d.code})</Box>
        {isSuggested && (
          <Box component="span" sx={{ ml: "auto", pl: 1, fontSize: "0.6875rem", fontWeight: 600, color: "#C2410C", whiteSpace: "nowrap" }}>
            Suggested
          </Box>
        )}
      </Box>
    );
  };

  return (
    <Dialog open onClose={saving ? undefined : onClose} fullWidth maxWidth="xs" slotProps={{ paper: { sx: { borderRadius: "16px" } }, transition: { onEntered: () => searchRef.current?.focus() } }}>
      <DialogTitle sx={{ fontSize: "1rem", fontWeight: 700, pb: 0.5 }}>{title}</DialogTitle>
      <DialogContent sx={{ display: "flex", flexDirection: "column", gap: 1.25 }}>
        {subtitle && <Typography sx={{ fontSize: "0.8125rem", color: "text.secondary", display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden" }}>{subtitle}</Typography>}
        {message && <Typography sx={{ fontSize: "0.8125rem", color: urgent ? "#C2410C" : "text.primary" }}>{message}</Typography>}
        {suggestion?.reason && (
          <Typography sx={{ fontSize: "0.75rem", color: "text.secondary" }}>
            Suggested from {suggestion.reason}.
          </Typography>
        )}
        <TextField
          inputRef={searchRef}
          size="small"
          label="Search districts"
          placeholder="Name, हिंदी नाम or code"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            // Enter picks the first match, so typing "bun" + Enter is enough
            // ...but not the Enter that ends a Hindi IME / transliteration word
            if (e.nativeEvent.isComposing || e.keyCode === 229) return;
            if (e.key === "Enter" && shown.length > 0) {
              e.preventDefault();
              setValue(shown[0].code);
            }
          }}
          fullWidth
        />
        <Box role="radiogroup" aria-label="Districts" sx={{ maxHeight: 248, overflowY: "auto", px: 0.5, border: "1px solid", borderColor: "divider", borderRadius: "8px", py: 0.5 }}>
          {shown.map(option)}
          {list === "loading" && <Typography sx={{ px: 1.5, py: 1, fontSize: "0.75rem", color: "text.secondary" }}>Loading the districts…</Typography>}
          {list !== "loading" && shown.length === 0 && (
            <Typography sx={{ px: 1.5, py: 1, fontSize: "0.75rem", color: "text.secondary" }}>
              {query.trim() ? `No district matches “${query.trim()}”.` : "No districts to show."}
            </Typography>
          )}
        </Box>
        {list === "failed" && (
          <Typography role="alert" sx={{ fontSize: "0.75rem", color: "error.main" }}>
            The district list did not load.{" "}
            <Button size="small" onClick={() => { setList("loading"); setAttempt((n) => n + 1); }} sx={{ minWidth: 0, p: 0, verticalAlign: "baseline" }}>
              Try again
            </Button>
          </Typography>
        )}

        {/* Apart from the list: not a district, a decision to keep the story out of every district folder */}
        {mayHaveNone && <Box role="radiogroup" aria-label="Save without a district" sx={{ borderTop: "1px dashed", borderColor: "divider", pt: 1 }}>
          <Box component="label" htmlFor="district-opt-none" sx={{ ...ROW, alignItems: "flex-start", py: 0.25, backgroundColor: value === NONE ? "action.selected" : undefined }}>
            <Radio id="district-opt-none" size="small" name="district-none" value={NONE} checked={value === NONE} onChange={() => setValue(NONE)} sx={{ mt: -0.25 }} />
            <Box component="span" sx={{ display: "flex", flexDirection: "column", pt: 0.5 }}>
              <Box component="span" sx={{ fontWeight: 600 }}>No district</Box>
              <Box component="span" sx={{ fontSize: "0.75rem", color: "text.secondary" }}>
                The files are saved in <Box component="span" sx={{ fontFamily: MONO }}>{NO_DISTRICT_FOLDER}</Box>.
              </Box>
            </Box>
          </Box>
        </Box>}

        {error && <Typography role="alert" sx={{ fontSize: "0.75rem", color: "error.main" }}>{error}</Typography>}
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2.5, gap: 1 }}>
        <Typography aria-live="polite" sx={{ mr: "auto", fontSize: "0.75rem", color: "text.secondary", minWidth: 0 }}>
          {value === NONE ? `Saves in ${NO_DISTRICT_FOLDER}` : picked ? `Saves in ${picked.name} (${picked.code})` : "Pick a district"}
        </Typography>
        <Button onClick={onClose} disabled={saving} sx={{ color: "text.primary", whiteSpace: "nowrap" }}>
          Cancel
        </Button>
        <Button variant="contained" onClick={confirm} disabled={!value || saving} sx={{ whiteSpace: "nowrap" }}>
          {confirmLabel}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
