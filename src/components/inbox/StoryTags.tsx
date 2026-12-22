"use client";

// Brain phase 1 (stage A2): the story's 7 tags in one row on the card, each with who set it (rule / AI / desk), and the
// desk's two ways to label them: "Tags right" (confirm all, unchanged) and "Edit tags" (change any). Both go through
// the story's PATCH, so a stale version is refused and reloaded. Hidden on a backend without tags.
import React, { useEffect, useState } from "react";
import { Autocomplete, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, MenuItem, TextField, Typography } from "@mui/material";
import { CheckCheck, Tags } from "lucide-react";
import { toIstIso } from "@/lib/ist";
import { useDesk } from "@/providers/DeskProvider";
import { BrainTags, EventChoice, IntakeItem, TAG_NAMES, TagChoices, TagEdit, TagSource, TagName, TagSaveResult } from "@/types/desk";

// Visually hidden, read by screen readers
const SR_ONLY = { position: "absolute", width: 1, height: 1, margin: "-1px", padding: 0, border: 0, overflow: "hidden", clip: "rect(0 0 0 0)", whiteSpace: "nowrap" } as const;
// At least 24 x 24 px (WCAG 2.2 target size), a little taller for touch
const ROW_BUTTON = { minHeight: 28, minWidth: 28, fontSize: "0.6875rem" } as const;

const SOURCE_LABEL: Record<Exclude<TagSource, null>, string> = { rule: "rule", ai: "AI", human: "desk" };
const SOURCE_COLOR: Record<Exclude<TagSource, null>, string> = { rule: "text.secondary", ai: "text.secondary", human: "text.secondary" };

function Tag({ label, value, source, extra }: { label: string; value: string | null; source: TagSource; extra?: string }) {
  return (
    <Box component="span" role="listitem" sx={{ position: "relative", display: "inline-flex", alignItems: "baseline", gap: 0.5, px: 0.75, py: 0.25, borderRadius: "6px", border: "1px solid", borderColor: "divider", fontSize: "0.6875rem", lineHeight: 1.4, maxWidth: "100%" }}>
      <Box component="span" sx={{ color: "text.secondary" }}>{label}</Box>
      <Box component="span" sx={{ fontWeight: 600, color: value ? "text.primary" : "text.disabled", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", minWidth: 0 }}>{value || "none"}</Box>
      {extra && <Box component="span" sx={{ color: "text.secondary" }}>{extra}</Box>}
      {source && (
        <Box component="span" sx={{ color: SOURCE_COLOR[source], fontWeight: 600, fontSize: "0.625rem",  }}>
          <Box component="span" sx={SR_ONLY}>set by </Box>
          {SOURCE_LABEL[source]}
        </Box>
      )}
    </Box>
  );
}

type LocalTagSave = (edit: TagEdit, confirm: TagName[]) => Promise<TagSaveResult>;
export default function StoryTags({ item, tags, canEdit, onSave }: { item: IntakeItem; tags: BrainTags; canEdit: boolean; onSave?: LocalTagSave }) {
  const desk = useDesk();
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const confirmAll = async () => {
    setBusy(true);
    setError((await (onSave ? onSave({}, [...TAG_NAMES]) : desk.setTags(item.id, {}, [...TAG_NAMES]))).error);
    setBusy(false);
  };

  return (
    <Box role="group" aria-label="Story tags" sx={{ px: 1.5, py: 0.75, display: "flex", alignItems: "center", flexWrap: "wrap", gap: 0.5 }}>
      <Box role="list" sx={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: 0.5, minWidth: 0 }}>

      <Tag label="District" value={tags.district.code} source={tags.district.source} extra={[tags.district.subLocation, tags.district.confidence && tags.district.confidence.toLowerCase()].filter(Boolean).join(" · ") || undefined} />
      <Tag label="Beat" value={tags.beat.value} source={tags.beat.source} />
      <Tag label="Event" value={tags.event.name} source={tags.event.source} />
      <Tag label="Entities" value={tags.entities.value.join(", ") || null} source={tags.entities.source} />
      <Tag label="Urgency" value={tags.urgency.value} source={tags.urgency.source} />
      <Tag label="Sensitivity" value={tags.sensitivity.value} source={tags.sensitivity.source} />
      </Box>
      {canEdit && (
        <Box sx={{ ml: "auto", display: "flex", gap: 0.5 }}>
          <Button size="small" variant="text" disabled={busy} onClick={() => setEditing(true)} startIcon={<Tags size={12} />} sx={ROW_BUTTON}>
            Edit tags
          </Button>
          {!tags.complete && (
            <Button size="small" variant="text" color="success" disabled={busy} onClick={confirmAll} startIcon={<CheckCheck size={12} />} sx={ROW_BUTTON}>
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
          onSave={onSave}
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

function TagsDialog({ item, tags, onClose, onSave }: { item: IntakeItem; tags: BrainTags; onClose: (message?: string) => void; onSave?: LocalTagSave }) {
  const { tagChoices, eventChoices, setTags, districts } = useDesk();
  // "loading" until /desk/meta answers; "failed" offers a retry. Save waits for the choices, so it never marks tags
  // checked that the desk could not change.
  const [choices, setChoices] = useState<TagChoices | "loading" | "failed">("loading");
  const [attempt, setAttempt] = useState(0);
  const [beat, setBeat] = useState(tags.beat.value ?? NONE);
  const [urgency, setUrgency] = useState(tags.urgency.value ?? NONE);
  const [sensitivity, setSensitivity] = useState(tags.sensitivity.value ?? NONE);
  const [district, setDistrict] = useState(tags.district.code ?? NONE);
  const [entities, setEntities] = useState(tags.entities.value.join(", "));
  // The Event tag: an existing event picked from the list (id), or a new name typed in (review 23: typing an
  // existing name again made a second event)
  const [eventName, setEventName] = useState(tags.event.name ?? "");
  const [eventId, setEventId] = useState<string | null>(tags.event.id);
  const [events, setEvents] = useState<EventChoice[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let live = true;
    void tagChoices().then((c) => live && setChoices(c ?? "failed"));
    return () => {
      live = false;
    };
  }, [tagChoices, attempt]);

  // The district's recent events, and those matching what is typed (a short pause between keys)
  useEffect(() => {
    let live = true;
    const q = eventId ? "" : eventName.trim();
    const timer = setTimeout(() => {
      // a failed search empties the list, so Save never matches a name against another search's results
      void eventChoices(item.id, q).then((list) => live && setEvents(list ?? []));
    }, q ? 300 : 0);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [eventChoices, item.id, eventName, eventId]);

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
    // a name the list has (any letter case) is that event, not a new one
    // The story's own event under its own name stays as it is. Otherwise a name the backend also matches to the
    // district's event (any case, any age) before it starts a new one, so a list not yet loaded makes no duplicate.
    const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
    const known = eventId ?? (tags.event.id && same(name, tags.event.name ?? "") ? tags.event.id : null) ?? events.find((e) => same(e.name, name))?.id ?? null;
    if (!name) {
      if (tags.event.id) edit.event_id = null;
    } else if (known) {
      if (known !== tags.event.id) edit.event_id = known;
    } else edit.event_name = name; // a new event in this story's district
    // Only the tags changed here count as checked by the desk; "Tags right" confirms the rest (owner, 22 Dec 2026)
    if (!Object.keys(edit).length) { onClose(); return; }
    setSaving(true);
    const res = await (onSave ? onSave(edit, []) : setTags(item.id, edit));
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
        <Autocomplete
          freeSolo
          size="small"
          options={events}
          filterOptions={(list) => list}
          getOptionLabel={(o) => (typeof o === "string" ? o : o.name)}
          isOptionEqualToValue={(o, v) => typeof v !== "string" && o.id === v.id}
          inputValue={eventName}
          onInputChange={(_e, value, reason) => {
            if (reason === "reset") return; // picking an option sets the name below
            setEventName(value);
            setEventId(null);
          }}
          onChange={(_e, value) => {
            if (value && typeof value !== "string") {
              setEventName(value.name);
              setEventId(value.id);
            }
          }}
          renderOption={(props, o) => {
            const { key, ...rest } = props as typeof props & { key: React.Key };
            return (
              <li key={key} {...rest}>
                {o.name}
                {o.lastSeen && (
                  <Box component="span" sx={{ ml: "auto", pl: 1, color: "text.secondary", fontSize: "0.75rem" }}>
                    {toIstIso(Date.parse(o.lastSeen)).slice(0, 10)}
                  </Box>
                )}
              </li>
            );
          }}
          renderInput={(params) => (
            <TextField
              {...params}
              label="Event"
              helperText={eventId ? "An existing event." : eventName.trim() ? "Pick from the list, or this name starts a new event in this district." : "Pick a recent event, or type a new name; empty clears it."}
              slotProps={{ ...params.slotProps, htmlInput: { ...params.slotProps.htmlInput, maxLength: 160 } }}
            />
          )}
        />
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
