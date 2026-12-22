"use client";

import React, { useState } from "react";
import { Autocomplete, Box, Button, createFilterOptions, TextField } from "@mui/material";
import { ReporterOption } from "@/providers/deskContext";

const ADD_NAME: ReporterOption = { id: "__add_name__", name: "+ Add Name", cityCode: "", slugCode: "" };
// Owner, 21 Dec 2026: creating reporters from the desk waits for the sender check page; pick from the list only.
const ALLOW_ADD_NAME = false;
const filter = createFilterOptions<ReporterOption>({ stringify: (r) => `${r.name} ${r.cityCode}` });

interface Props {
  reporters: ReporterOption[];
  value: string;
  onReporter: (id: string) => void;
  onName?: (name: string) => void;
  disabled?: boolean;
  required?: boolean;
  error?: string | null;
  inputRef?: React.Ref<HTMLInputElement>;
}

/** A new name stays local until Create or Confirm; the form then saves it as a real reporter. */
export default function ReporterPicker({ reporters, value, onReporter, onName, disabled, required, error, inputRef }: Props) {
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [tried, setTried] = useState(false);
  const [draftName, setDraftName] = useState("");
  // A reporter picked from the list ends a half-typed new name (adjusted during render, not in an effect)
  const [seenValue, setSeenValue] = useState(value);
  if (value !== seenValue) {
    setSeenValue(value);
    if (value) { setDraftName(""); setAdding(false); }
  }
  const choose = (id: string) => {
    setDraftName("");
    onName?.("");
    onReporter(id);
  };
  const cancel = () => { setAdding(false); setName(""); setTried(false); onName?.(draftName); };
  return (
    <Box>
      {adding ? (
        <Box sx={{ border: "1px solid", borderColor: "divider", borderRadius: "8px", p: 1.25 }}>
          <TextField autoFocus fullWidth size="small" label="New reporter name" value={name} disabled={disabled}
            onChange={(e) => { setName(e.target.value); onName?.(e.target.value); }} error={tried && !name.trim()}
            helperText={tried && !name.trim() ? "Enter a reporter name." : "Saved as a reporter when you confirm"}
            onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); cancel(); } }} />
          <Box sx={{ display: "flex", justifyContent: "flex-end", gap: 1, mt: 0.75 }}>
            <Button size="small" onClick={cancel} disabled={disabled}>Cancel name</Button>
            <Button size="small" variant="outlined" disabled={disabled} onClick={() => {
              setTried(true);
              if (!name.trim()) return;
              setDraftName(name.trim());
              onName?.(name.trim());
              setAdding(false);
            }}>Use name</Button>
          </Box>
        </Box>
      ) : (
        <Autocomplete<ReporterOption>
          fullWidth size="small" disabled={disabled}
          options={ALLOW_ADD_NAME ? [...reporters, ADD_NAME] : reporters}
          value={draftName ? { id: "__draft_name__", name: `${draftName} · New reporter`, cityCode: "", slugCode: "" } : reporters.find((r) => r.id === value) ?? null}
          getOptionLabel={(r) => r.cityCode ? `${r.name} · ${r.cityCode}` : r.name}
          isOptionEqualToValue={(a, b) => a.id === b.id}
          filterOptions={(options, state) => [...filter(options.filter((r) => r.id !== ADD_NAME.id), state), ...(ALLOW_ADD_NAME ? [ADD_NAME] : [])]}
          onChange={(_, r) => {
            if (r?.id === ADD_NAME.id) { setName(draftName); setTried(false); setAdding(true); }
            else choose(r?.id ?? "");
          }}
          renderInput={(params) => <TextField {...params} inputRef={inputRef} label="Reporter" required={required} error={!!error} helperText={error ?? undefined} />}
        />
      )}
    </Box>
  );
}
