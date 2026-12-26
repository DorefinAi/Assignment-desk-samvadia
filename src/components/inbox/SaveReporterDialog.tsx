"use client";

// Save who a chat is from, so their next messages carry the right name and district (owner, 24 Dec 2026: the desk may add
// a reporter; changing a saved one stays with the admins). The number or address comes from the message, never typed.
import React, { useState } from "react";
import { Autocomplete, Box, Button, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, TextField, ToggleButton, ToggleButtonGroup, Typography } from "@mui/material";
import { useDesk } from "@/providers/DeskProvider";
import { IntakeItem } from "@/types/desk";
import { ReporterOption } from "@/providers/deskContext";
import ReporterPicker from "./ReporterPicker";
import SubDistrictField from "@/components/reporters/SubDistrictField";

interface SaveReporterDialogProps {
  /** A message of theirs */
  item: IntakeItem;
  /** Whose number or address it is, when they are in the list without a district: only the district is asked */
  saved?: ReporterOption;
  onClose: () => void;
}

export default function SaveReporterDialog({ item, saved, onClose }: SaveReporterDialogProps) {
  const { reporters, districts, saveSender } = useDesk();
  const { contact, name: shown } = item.sender;
  const [mode, setMode] = useState<"new" | "listed">(saved ? "listed" : "new");
  const [reporterId, setReporterId] = useState(saved?.id ?? "");
  const [name, setName] = useState(shown === contact || shown === "Unknown sender" ? "" : shown);
  const [district, setDistrict] = useState(item.district?.code ?? "");
  const [subDistrict, setSubDistrict] = useState("");
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const listed = mode === "listed";
  const nameProblem = listed ? null : !name.trim() ? "Enter the reporter's name." : name.replace(/[^A-Za-z0-9]/g, "").length < 2 ? "Type the name in English letters: it goes into their slugs." : null;
  const reporterProblem = listed && !reporterId ? "Choose the reporter." : null;
  // A reporter already in the list keeps their own district; one without a district gets the one chosen here
  const needsDistrict = !listed || (!!reporterId && !reporters.find((r) => r.id === reporterId)?.cityCode);
  const districtProblem = needsDistrict && !district ? "Choose the district: their stories are saved in its folder." : null;

  const save = async () => {
    setTried(true);
    if (busy || nameProblem || reporterProblem || districtProblem) return;
    setBusy(true);
    setError(null);
    const problem = await saveSender({ itemId: item.id, reporterId: listed ? reporterId : null, name, districtCode: needsDistrict ? district : "", subDistrict: needsDistrict ? subDistrict : "" });
    setBusy(false);
    if (problem) setError(problem); else onClose();
  };

  return (
    <Dialog open onClose={busy ? undefined : onClose} maxWidth="xs" fullWidth aria-labelledby="save-reporter-title">
      <Box component="form" noValidate onSubmit={(e: React.FormEvent) => { e.preventDefault(); void save(); }}>
        <DialogTitle id="save-reporter-title" sx={{ fontSize: "1rem", fontWeight: 600, pb: 0.5 }}>Save reporter</DialogTitle>
        <DialogContent sx={{ display: "flex", flexDirection: "column", gap: 2 }}>
          <Typography sx={{ fontSize: "0.8125rem", color: "text.secondary", overflowWrap: "anywhere" }}>Messages from <Box component="strong" sx={{ color: "text.primary" }}>{contact}</Box> will carry this reporter&apos;s name and district.</Typography>
          {!saved && <ToggleButtonGroup exclusive fullWidth size="small" value={mode} disabled={busy} aria-label="Reporter" onChange={(_, next: "new" | "listed" | null) => { if (next) { setMode(next); setTried(false); setError(null); } }}>
            <ToggleButton value="new" sx={{ textTransform: "none" }}>New reporter</ToggleButton>
            <ToggleButton value="listed" sx={{ textTransform: "none" }}>Already in the list</ToggleButton>
          </ToggleButtonGroup>}
          {saved ? (
            <TextField fullWidth size="small" label="Name" value={saved.name} disabled />
          ) : listed ? (
            <ReporterPicker reporters={reporters} value={reporterId} onReporter={setReporterId} disabled={busy} required error={tried ? reporterProblem : null} />
          ) : (
            <TextField autoFocus fullWidth size="small" label="Name" required value={name} disabled={busy} onChange={(e) => setName(e.target.value)} error={tried && !!nameProblem} helperText={tried ? nameProblem : undefined} slotProps={{ htmlInput: { maxLength: 120 } }} />
          )}
          {needsDistrict && (
            <Autocomplete size="small" options={districts} value={districts.find((d) => d.code === district) ?? null} disabled={busy} getOptionLabel={(d) => d.name} getOptionKey={(d) => d.code} isOptionEqualToValue={(a, b) => a.code === b.code} onChange={(_, d) => { setDistrict(d?.code ?? ""); setSubDistrict(""); }}
              renderInput={(params) => <TextField {...params} label="District" required error={tried && !!districtProblem} helperText={tried ? districtProblem : undefined} />} />
          )}
          {needsDistrict && <SubDistrictField district={district} value={subDistrict} onChange={setSubDistrict} disabled={busy} />}
          {error && <Typography role="alert" sx={{ fontSize: "0.8125rem", color: "error.main" }}>{error}</Typography>}
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button onClick={onClose} disabled={busy} sx={{ color: "text.primary" }}>Cancel</Button>
          <Button type="submit" variant="contained" disabled={busy} startIcon={busy ? <CircularProgress size={14} color="inherit" /> : undefined}>Save reporter</Button>
        </DialogActions>
      </Box>
    </Dialog>
  );
}
