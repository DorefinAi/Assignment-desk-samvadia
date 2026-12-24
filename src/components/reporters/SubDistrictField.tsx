"use client";

// A reporter's sub-district: optional, picked or typed. The district still decides the folder and the slug (owner, 24 Dec 2026).
import React from "react";
import { Autocomplete, TextField } from "@mui/material";
import { useDesk } from "@/providers/DeskProvider";
import { subDistrictsOf } from "@/lib/storyEntry";

interface SubDistrictFieldProps {
  /** The district it is in; without one there is nothing to choose yet */
  district: string;
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
}

export default function SubDistrictField({ district, value, onChange, disabled }: SubDistrictFieldProps) {
  const { reporters, districts } = useDesk();
  return (
    <Autocomplete freeSolo fullWidth size="small" options={subDistrictsOf(district, districts, reporters)} disabled={disabled || !district}
      inputValue={value} onInputChange={(_, next, reason) => { if (reason !== "blur") onChange(next); }}
      renderInput={(params) => <TextField {...params} label="Reporter's sub-district (optional)" helperText={district ? "Pick or type it. It does not change the folder or the slug." : "Choose the district first."}
        slotProps={{ ...params.slotProps, htmlInput: { ...params.slotProps?.htmlInput, maxLength: 80 } }} />} />
  );
}
