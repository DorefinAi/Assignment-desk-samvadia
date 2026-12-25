"use client";

import React, { useState } from "react";
import { Autocomplete, Box, Button, createFilterOptions, TextField, Typography } from "@mui/material";
import { ReporterOption } from "@/providers/deskContext";
import { alreadyListed, sameNameKey } from "@/lib/reporterNames";

const ADD_NAME: ReporterOption = { id: "__add_name__", name: "+ Add reporter", cityCode: "", slugCode: "" };
const filter = createFilterOptions<ReporterOption>({ stringify: (r) => `${r.name} ${r.cityCode}` });

interface Props {
  reporters: ReporterOption[];
  value: string;
  onReporter: (id: string) => void;
  onName?: (name: string) => void;
  /** The new name was given up (not only emptied to type it again) */
  onCancelName?: () => void;
  /** The reporter being added, as the form has it (also after a reload) */
  newName?: string;
  disabled?: boolean;
  required?: boolean;
  error?: string | null;
  inputRef?: React.Ref<HTMLInputElement>;
}

/** A new name stays local until Create or Confirm; the form then saves it as a real reporter. */
export default function ReporterPicker({ reporters, value, onReporter, onName, onCancelName, newName = "", disabled, required, error, inputRef }: Props) {
  // A form that can save a new reporter passes onName (owner, 22 Dec 2026); elsewhere pick from the list only
  const canAdd = !!onName;
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [tried, setTried] = useState(false);
  /** What is typed in the search box, taken along by "+ Add reporter" */
  const [typed, setTyped] = useState("");
  const listed = alreadyListed(adding ? name : "", reporters);
  /** The name before the box was opened, for Cancel */
  const [before, setBefore] = useState({ name: "", id: "" });
  // A reporter picked from the list ends a half-typed new name (adjusted during render, not in an effect)
  const [seenValue, setSeenValue] = useState(value);
  if (value !== seenValue) {
    setSeenValue(value);
    if (value) setAdding(false);
  }
  const choose = (id: string) => {
    onName?.("");
    onReporter(id);
  };
  const cancel = () => { setAdding(false); setName(""); setTried(false); 
    if (before.name === newName && before.id === value) return; // nothing was typed: nothing to put back
    if (before.name) onName?.(before.name); else if (before.id) choose(before.id); else onCancelName?.();
  };
  return (
    <Box>
      {adding ? (
        <Box sx={{ border: "1px solid", borderColor: "divider", borderRadius: "8px", p: 1.25 }}>
          <TextField autoFocus fullWidth size="small" label="New reporter name" value={name} disabled={disabled}
            onChange={(e) => {
              setName(e.target.value);
              // A name that is in the list already is never sent as a new one
              onName?.(alreadyListed(e.target.value, reporters).same ? "" : e.target.value);
            }} error={(tried && !name.trim()) || !!listed.same}
            helperText={listed.same ? `${listed.same.name} is already in the reporter list.` : tried && !name.trim() ? "Enter a reporter name." : !name && value ? `${reporters.find((r) => r.id === value)?.name ?? "The reporter"} stays until you type a name.` : "Saved in the reporter list when you send. Choose their district in Save in folder."}
            onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); cancel(); } }} />
          {(listed.same || listed.like.length > 0) && <Box sx={{ mt: 0.75 }}>
            {!listed.same && <Typography sx={{ fontSize: "0.75rem", color: "text.secondary" }}>Is it one of these?</Typography>}
            {(listed.same ? [listed.same] : listed.like).map((r) => <Button key={r.id} size="small" variant={listed.same ? "contained" : "outlined"} disabled={disabled} onClick={() => { setAdding(false); choose(r.id); }} sx={{ mt: 0.5, mr: 0.75, textTransform: "none" }}>Use {r.name}{r.cityCode ? ` · ${r.cityCode}` : ""}</Button>)}
          </Box>}
          <Box sx={{ display: "flex", justifyContent: "flex-end", gap: 1, mt: 0.75 }}>
            <Button size="small" onClick={cancel} disabled={disabled}>Cancel name</Button>
            <Button size="small" variant="outlined" disabled={disabled || !!listed.same} onClick={() => {
              setTried(true);
              if (!name.trim()) return;
              onName?.(name.trim());
              setAdding(false);
            }}>Use name</Button>
          </Box>
        </Box>
      ) : (
        <Autocomplete<ReporterOption>
          fullWidth size="small" disabled={disabled}
          options={canAdd ? [...reporters, ADD_NAME] : reporters}
          value={newName ? { id: "__draft_name__", name: `${newName} · New reporter`, cityCode: "", slugCode: "" } : reporters.find((r) => r.id === value) ?? null}
          getOptionLabel={(r) => r.cityCode ? `${r.name} · ${r.cityCode}` : r.name}
          getOptionKey={(r) => r.id} // two reporters can share a name: by label, the second one stayed stuck in every search
          isOptionEqualToValue={(a, b) => a.id === b.id}
          filterOptions={(options, state) => [...filter(options.filter((r) => r.id !== ADD_NAME.id), state), ...(canAdd ? [ADD_NAME] : [])]}
          onInputChange={(_, text, why) => { if (why === "input") setTyped(text); else if (why !== "blur") setTyped(""); }}
          onChange={(_, r) => {
            if (r?.id === ADD_NAME.id) {
              const start = typed.trim() || newName;
              setTyped("");
              // Listed already: that reporter, not a second one
              const same = reporters.filter((x) => sameNameKey(x.name) === sameNameKey(start));
              if (start && same.length === 1) { choose(same[0].id); return; }
              setName(start); setBefore({ name: newName, id: value }); setTried(false); setAdding(true);
              if (start && start !== newName && !same.length) onName?.(start);
            }
            else choose(r?.id ?? "");
          }}
          renderInput={(params) => <TextField {...params} inputRef={inputRef} label="Reporter" required={required} error={!!error} helperText={error ?? undefined} />}
        />
      )}
    </Box>
  );
}
