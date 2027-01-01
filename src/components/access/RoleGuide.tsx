"use client";

import React from "react";
import { Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, Typography } from "@mui/material";
import { Check, Minus } from "lucide-react";
import { Permission, PERMISSIONS, Role, ROLE_META, ROLES } from "@/lib/rbac";

const PERMISSION_KEYS = Object.keys(PERMISSIONS) as Permission[];

/** What each role can do: a guide for whoever wants to look, behind a button on the users page */
export default function RoleGuide({ role, onClose }: { role: Role; onClose: () => void }) {
  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="md" aria-labelledby="role-guide" slotProps={{ paper: { sx: { borderRadius: "16px" } } }}>
      <DialogTitle id="role-guide" sx={{ fontSize: "1rem", fontWeight: 700, pb: 0.5 }}>What each role can do</DialogTitle>
      <DialogContent sx={{ px: 1 }}>
        <Typography sx={{ px: 2, mb: 1.5, fontSize: "0.8125rem", color: "text.secondary" }}>From most access (left) to least. Your role is highlighted. An owner can switch single pages or actions on or off for one person.</Typography>
        <Box sx={{ overflowX: "auto" }}>
          <Box component="table" sx={{ width: "100%", minWidth: 520, borderCollapse: "collapse", fontSize: "0.75rem", "& th, & td": { px: 1.5, py: 1, borderTop: "1px solid", borderColor: "divider", textAlign: "center" }, "& th:first-of-type, & td:first-of-type": { textAlign: "left" } }}>
            <thead>
              <tr>
                <Box component="th" scope="col" sx={{ fontWeight: 600, color: "text.secondary", borderTop: "none !important" }}>
                  Feature
                </Box>
                {ROLES.map((r) => (
                  <Box component="th" scope="col" key={r} sx={{ fontWeight: 700, borderTop: "none !important", whiteSpace: "nowrap", backgroundColor: r === role ? "action.selected" : undefined }}>
                    {ROLE_META[r].label}
                  </Box>
                ))}
              </tr>
            </thead>
            <tbody>
              {PERMISSION_KEYS.map((key) => (
                <tr key={key}>
                  <Box component="td" sx={{ color: "text.primary" }}>
                    {PERMISSIONS[key].label}
                  </Box>
                  {ROLES.map((r) => {
                    const allowed = PERMISSIONS[key].roles.includes(r);
                    return (
                      <Box component="td" key={r} sx={{ backgroundColor: r === role ? "action.selected" : undefined, color: allowed ? "success.main" : "text.secondary" }}>
                        <Box component="span" sx={{ display: "inline-flex" }} aria-label={allowed ? "Yes" : "No"}>
                          {allowed ? <Check size={15} strokeWidth={2.5} /> : <Minus size={15} />}
                        </Box>
                      </Box>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </Box>
        </Box>
        <Box sx={{ px: 2, py: 1.5, borderTop: "1px solid", borderColor: "divider", display: "flex", flexDirection: "column", gap: 0.5 }}>
          {ROLES.map((r) => (
            <Typography key={r} sx={{ fontSize: "0.75rem", color: "text.secondary" }}>
              <Box component="span" sx={{ fontWeight: 700, color: "text.primary" }}>
                {ROLE_META[r].label}:
              </Box>{" "}
              {ROLE_META[r].description}
            </Typography>
          ))}
        </Box>
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2.5 }}>
        <Button onClick={onClose} variant="contained">Close</Button>
      </DialogActions>
    </Dialog>
  );
}
