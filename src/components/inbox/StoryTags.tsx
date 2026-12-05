"use client";

// Brain phase 1 (stage A2): the story's 7 tags in one row on the card, each with who set it (rule / AI / desk), and the
// desk's two ways to label them: "Tags right" (confirm all, unchanged) and "Edit tags" (change any). Both go through
// the story's PATCH, so a stale version is refused and reloaded. Hidden on a backend without tags.
import React, { useEffect, useState } from "react";
import { Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, MenuItem, TextField, Typography } from "@mui/material";
import { CheckCheck, Tags } from "lucide-react";
import { useDesk } from "@/providers/DeskProvider";
import { BrainTags, IntakeItem, TAG_NAMES, TagChoices, TagEdit, TagSource } from "@/types/desk";

const SOURCE_LABEL: Record<Exclude<TagSource, null>, string> = { rule: "rule", ai: "AI", human: "desk" };
const SOURCE_COLOR: Record<Exclude<TagSource, null>, string> = { rule: "#64748B", ai: "#7C3AED", human: "#15803D" };

function Tag({ label, value, source, extra }: { label: string; value: string | null; source: TagSource; extra?: string }) {
  return (
    <Box component="span" sx={{ display: "inline-flex", alignItems: "baseline", gap: 0.5, px: 0.75, py: 0.25, borderRadius: "6px", border: "1px solid", borderColor: "divider", fontSize: "0.6875rem", lineHeight: 1.4, maxWidth: "100%" }}>
      <Box component="span" sx={{ color: "text.secondary" }}>{label}</Box>
      <Box component="span" sx={{ fontWeight: 600, color: value ? "text.primary" : "text.disabled", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", minWidth: 0 }}>{value || "none"}</Box>
      {extra && <Box component="span" sx={{ color: "text.secondary" }}>{extra}</Box>}
      {source && (
        <Box component="span" title={`Set by ${SOURCE_LABEL[source]}`} sx={{ color: SOURCE_COLOR[source], fontWeight: 600, fontSize: "0.625rem", textTransform: "uppercase" }}>
          {SOURCE_LABEL[source]}
        </Box>
      )}
    </Box>
  );
}

export default function StoryTags({ item, tags, canEdit }: { item: IntakeItem; tags: BrainTags; canEdit: boolean }) {
  const desk = useDesk();
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const reporter = item.sender.name;

  const confirmAll = async () => {
    setBusy(true);
    setError((await desk.setTags(item.id, {}, [...TAG_NAMES])).error);
    setBusy(false);
  };

  return (
    <Box sx={{ px: 1.5, py: 0.75, display: "flex", alignItems: "center", flexWrap: "wrap", gap: 0.5 }} aria-label="Story tags">
      <Tag label="Reporter" value={tags.reporter.id ? reporter : null} source={tags.reporter.source} />
      <Tag label="District" value={tags.district.code} source={tags.district.source} extra={[tags.district.subLocation, tags.district.confidence && tags.district.confidence.toLowerCase()].filter(Boolean).join(" · ") || undefined} />
      <Tag label="Beat" value={tags.beat.value} source={tags.beat.source} />
      <Tag label="Event" value={tags.event.name} source={tags.event.source} />
      <Tag label="Entities" value={tags.entities.value.join(", ") || null} source={tags.entities.source} />
      <Tag label="Urgency" value={tags.urgency.value} source={tags.urgency.source} />
      <Tag label="Sensitivity" value={tags.sensitivity.value} source={tags.sensitivity.source} />
      {canEdit && (
        <Box sx={{ ml: "auto", display: "flex", gap: 0.5 }}>
          <Button size="small" variant="text" onClick={() => setEditing(true)} startIcon={<Tags size={12} />} sx={{ height: 24, fontSize: "0.6875rem" }}>
            Edit tags
          </Button>
          {!tags.complete && (
            <Button size="small" variant="text" color="success" disabled={busy} onClick={confirmAll} startIcon={<CheckCheck size={12} />} sx={{ height: 24, fontSize: "0.6875rem" }}>
              Tags right
            </Button>
          )}
        </Box>
      )}
      {error && <Typography role="alert" sx={{ width: "100%", fontSize: "0.6875rem", color: "error.main" }}>{error}</Typography>}
      {/* A save refused because someone else saved first closes the dialog; the next edit starts from their values */}
      {editing && (
        <TagsDialog
          item={item}
          tags={tags}
          onClose={(msg) => {
            setEditing(false);
            if (msg) setError(msg);
          }}
        />
      )}
    </Box>
  );
}

const NONE = "";

function TagsDialog({ item, tags, onClose }: { item: IntakeItem; tags: BrainTags; onClose: (message?: string) => void }) {
  const { tagChoices, setTags, districts } = useDesk();
  // "loading" until /desk/meta answers; "failed" offers a retry. Save waits for the choices, so it never marks tags
  // checked that the desk could not change.
  const [choices, setChoices] = useState<TagChoices | "loading" | "failed">("loading");
  const [attempt, setAttempt] = useState(0);
  const [beat, setBeat] = useState(tags.beat.value ?? NONE);
  const [urgency, setUrgency] = useState(tags.urgency.value ?? NONE);
  const [sensitivity, setSensitivity] = useState(tags.sensitivity.value ?? NONE);
  const [district, setDistrict] = useState(tags.district.code ?? NONE);
  const [entities, setEntities] = useState(tags.entities.value.join(", "));
  const [eventName, setEventName] = useState(tags.event.name ?? "");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let live = true;
    void tagChoices().then((c) => live && setChoices(c ?? "failed"));
    return () => {
      live = false;
    };
  }, [tagChoices, attempt]);

  const ready = typeof choices === "object";
  const max = ready ? choices.maxEntities : 3;
  const entityList = entities.split(",").map((e) => e.trim()).filter(Boolean);
  const tooMany = entityList.length > max;

  const save = async () => {
    const edit: TagEdit = {};
    const orNull = (v: string) => (v === NONE ? null : v);
    if (orNull(beat) !== tags.beat.value) edit.beat = orNull(beat);
    if (orNull(urgency) !== tags.urgency.value) edit.urgency = orNull(urgency);
    if (orNull(sensitivity) !== tags.sensitivity.value) edit.sensitivity = orNull(sensitivity);
    if (orNull(district) !== tags.district.code) edit.district_code = orNull(district);
    if (entityList.join("|") !== tags.entities.value.join("|")) edit.entities = entityList;
    const name = eventName.trim();
    if (name !== (tags.event.name ?? "")) {
      if (name) edit.event_name = name; // a new event in this story's district
      else edit.event_id = null;
    }
    // Saving also confirms the tags left as they were: the desk has looked at all of them
    setSaving(true);
    const res = await setTags(item.id, edit, [...TAG_NAMES]);
    setSaving(false);
    // Someone else saved first: the story is reloaded; close so the next edit starts from their values
    if (res.stale) onClose(res.error ?? undefined);
    else if (res.error) setError(res.error);
    else onClose();
  };

  const select = (label: string, value: string, set: (v: string) => void, options: string[]) => (
    <TextField select size="small" label={label} value={value} onChange={(e) => set(e.target.value)} fullWidth disabled={!ready}>
      <MenuItem value={NONE}>
        <em>none</em>
      </MenuItem>
      {options.map((o) => (
        <MenuItem key={o} value={o}>
          {o}
        </MenuItem>
      ))}
    </TextField>
  );

  return (
    <Dialog open onClose={() => onClose()} fullWidth maxWidth="xs" slotProps={{ paper: { sx: { borderRadius: "16px" } } }}>
      <DialogTitle sx={{ fontSize: "1rem", fontWeight: 700, pb: 0.5 }}>Story tags</DialogTitle>
      <DialogContent sx={{ display: "flex", flexDirection: "column", gap: 1.5, pt: "8px !important" }}>
        {select("District", district, setDistrict, Array.from(new Set([...districts.map((d) => d.code), ...(tags.district.code ? [tags.district.code] : [])])).sort())}
        {select("Beat", beat, setBeat, ready ? choices.beats : tags.beat.value ? [tags.beat.value] : [])}
        <TextField size="small" label="Event" value={eventName} onChange={(e) => setEventName(e.target.value)} helperText="A new name starts a new event in this district; empty clears it." fullWidth slotProps={{ htmlInput: { maxLength: 160 } }} />
        <TextField size="small" label="Entities" value={entities} onChange={(e) => setEntities(e.target.value)} error={tooMany} helperText={tooMany ? `At most ${max}.` : `Up to ${max}, separated by commas.`} fullWidth />
        {select("Urgency", urgency, setUrgency, ready ? choices.urgency : tags.urgency.value ? [tags.urgency.value] : [])}
        {select("Sensitivity", sensitivity, setSensitivity, ready ? choices.sensitivity : tags.sensitivity.value ? [tags.sensitivity.value] : [])}
        {choices === "loading" && <Typography sx={{ fontSize: "0.75rem", color: "text.secondary" }}>Loading the tag choices…</Typography>}
        {choices === "failed" && (
          <Typography role="alert" sx={{ fontSize: "0.75rem", color: "error.main" }}>
            The tag choices did not load.{" "}
            <Button size="small" onClick={() => { setChoices("loading"); setAttempt((n) => n + 1); }} sx={{ minWidth: 0, p: 0, verticalAlign: "baseline" }}>
              Try again
            </Button>
          </Typography>
        )}
        {error && <Typography role="alert" sx={{ fontSize: "0.75rem", color: "error.main" }}>{error}</Typography>}
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2.5 }}>
        <Button onClick={() => onClose()} sx={{ color: "text.primary" }}>
          Cancel
        </Button>
        <Button variant="contained" onClick={save} disabled={!ready || saving || tooMany}>
          Save tags
        </Button>
      </DialogActions>
    </Dialog>
  );
}
