"use client";

import React, { useState } from "react";
import { Box, Button, IconButton, ListItemIcon, Menu, MenuItem, TextField, Tooltip, Typography } from "@mui/material";
import { Check, KeyRound, Minus, MoreVertical, RotateCcw, UserMinus, UserPlus } from "lucide-react";
import { useDesk } from "@/providers/DeskProvider";
import { can, Permission, PERMISSIONS, Role, ROLE_META, ROLES } from "@/lib/rbac";
import { canChange, sortUsers } from "@/lib/userAdmin";
import { Panel } from "@/components/common/shared";
import { AddUserDialog, PasswordDialog, RemoveDialog } from "@/components/access/UserDialogs";
import type { DeskUser } from "@/data/users";

const PERMISSION_KEYS = Object.keys(PERMISSIONS) as Permission[];

type Open = { kind: "add" } | { kind: "password"; user: DeskUser } | { kind: "remove"; user: DeskUser } | null;

const rowSx = (first: boolean) => ({ display: "flex", alignItems: "center", gap: 1.5, px: 2, py: 1.25, borderTop: first ? "none" : "1px solid", borderColor: "divider" });

function Avatar({ name, faded }: { name: string; faded?: boolean }) {
  return (
    <Box sx={{ width: 32, height: 32, borderRadius: "50%", flexShrink: 0, display: "grid", placeItems: "center", backgroundColor: "action.hover", fontSize: "0.8125rem", fontWeight: 700, opacity: faded ? 0.55 : 1 }}>
      {name.slice(0, 1)}
    </Box>
  );
}

function Who({ user, isYou, faded }: { user: DeskUser; isYou: boolean; faded?: boolean }) {
  return (
    <Box sx={{ minWidth: 0, flex: 1, opacity: faded ? 0.7 : 1 }}>
      <Typography sx={{ fontSize: "0.8125rem", fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
        {user.name}
        {isYou && (
          <Box component="span" sx={{ color: "text.secondary", fontWeight: 400 }}>
            {" "}
            (you)
          </Box>
        )}
      </Typography>
      <Typography sx={{ fontSize: "0.6875rem", color: "text.secondary", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
        @{user.username}
        {user.email ? ` · ${user.email}` : ""}
      </Typography>
    </Box>
  );
}

/** The ⋮ menu on a row: Change password, Remove */
function RowMenu({ user, onPick }: { user: DeskUser; onPick: (open: Open) => void }) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const pick = (open: Open) => {
    setAnchor(null);
    onPick(open);
  };
  return (
    <>
      <IconButton size="small" aria-label={`More for ${user.name}`} aria-haspopup="menu" onClick={(e) => setAnchor(e.currentTarget)}>
        <MoreVertical size={16} />
      </IconButton>
      <Menu anchorEl={anchor} open={!!anchor} onClose={() => setAnchor(null)} anchorOrigin={{ vertical: "bottom", horizontal: "right" }} transformOrigin={{ vertical: "top", horizontal: "right" }}>
        <MenuItem onClick={() => pick({ kind: "password", user })} sx={{ fontSize: "0.8125rem" }}>
          <ListItemIcon>
            <KeyRound size={16} />
          </ListItemIcon>
          Change password
        </MenuItem>
        <MenuItem onClick={() => pick({ kind: "remove", user })} sx={{ fontSize: "0.8125rem", color: "error.main" }}>
          <ListItemIcon sx={{ color: "error.main" }}>
            <UserMinus size={16} />
          </ListItemIcon>
          Remove
        </MenuItem>
      </Menu>
    </>
  );
}

export default function AccessPage() {
  const { users, role, access, reviewer, setUserRole, setUserActive } = useDesk();
  // From /me with the backend (assignable_roles); the role's own rule on demo data
  const options = access.assignable;
  const canManage = can(access, "access.manage");
  const [open, setOpen] = useState<Open>(null);
  const [showRemoved, setShowRemoved] = useState(false);
  const [restoring, setRestoring] = useState<string | null>(null);
  const { active, removed } = sortUsers(users);

  const restore = async (user: DeskUser) => {
    setRestoring(user.id);
    await setUserActive(user.id, true); // the notice says how it went
    setRestoring(null);
  };

  return (
    <Box sx={{ px: { xs: 2, md: 3 }, py: 2.5, maxWidth: 1280, mx: "auto", display: "grid", gridTemplateColumns: { xs: "1fr", lg: "minmax(0, 0.9fr) minmax(0, 1.1fr)" }, gap: 2, alignItems: "start" }}>
      <Panel
        title="People"
        hint={!canManage ? undefined : role === "super_admin" ? "You can add, remove and change anyone, other super admins too." : "You can add, remove and change people below admin."}
        action={
          canManage && options.length > 0 ? (
            <Button size="small" variant="contained" startIcon={<UserPlus size={16} />} onClick={() => setOpen({ kind: "add" })} sx={{ flexShrink: 0 }}>
              Add user
            </Button>
          ) : undefined
        }
      >
        {!canManage && (
          <Typography sx={{ px: 2, py: 2, fontSize: "0.8125rem", color: "text.secondary" }}>
            Your account can see how roles work, but not the list of people or their roles. Ask an admin if you need to manage users.
          </Typography>
        )}
        {active.map((user, i) => {
          const isYou = user.username === reviewer;
          const editable = canChange(access, user, reviewer);
          return (
            <Box key={user.id} sx={rowSx(i === 0)}>
              <Avatar name={user.name} />
              <Who user={user} isYou={isYou} />
              {editable ? (
                <>
                  <TextField
                    select
                    size="small"
                    value={user.role}
                    onChange={(e) => setUserRole(user.id, e.target.value as Role)}
                    slotProps={{ htmlInput: { "aria-label": `Role for ${user.name}` } }}
                    sx={{ width: { xs: 140, sm: 170 }, flexShrink: 0 }}
                  >
                    {/* a role this person may not give still shows as the current one */}
                    {(options.includes(user.role) ? options : [user.role, ...options]).map((r) => (
                      <MenuItem key={r} value={r} disabled={!options.includes(r)}>
                        {ROLE_META[r].label}
                      </MenuItem>
                    ))}
                  </TextField>
                  <RowMenu user={user} onPick={setOpen} />
                </>
              ) : (
                <>
                  <Typography sx={{ fontSize: "0.75rem", fontWeight: 600, color: "text.secondary", flexShrink: 0 }}>{ROLE_META[user.role].label}</Typography>
                  {isYou && canManage && (
                    <Tooltip title="Change your own password">
                      <IconButton size="small" aria-label="Change your own password" onClick={() => setOpen({ kind: "password", user })}>
                        <KeyRound size={16} />
                      </IconButton>
                    </Tooltip>
                  )}
                </>
              )}
            </Box>
          );
        })}
        {canManage && removed.length > 0 && (
          <Box sx={{ borderTop: "1px solid", borderColor: "divider" }}>
            <Button
              size="small"
              onClick={() => setShowRemoved((s) => !s)}
              aria-expanded={showRemoved}
              sx={{ m: 1, color: "text.secondary", fontSize: "0.75rem" }}
            >
              {showRemoved ? "Hide" : "Show"} removed users ({removed.length})
            </Button>
            {showRemoved &&
              removed.map((user) => {
                const editable = canChange(access, user, reviewer);
                return (
                  <Box key={user.id} sx={rowSx(false)}>
                    <Avatar name={user.name} faded />
                    <Who user={user} isYou={false} faded />
                    <Typography sx={{ fontSize: "0.75rem", color: "text.secondary", flexShrink: 0 }}>{ROLE_META[user.role].label} · removed</Typography>
                    {editable && (
                      <Button size="small" variant="outlined" startIcon={<RotateCcw size={14} />} disabled={restoring === user.id} onClick={() => void restore(user)} sx={{ flexShrink: 0 }}>
                        Restore
                      </Button>
                    )}
                  </Box>
                );
              })}
          </Box>
        )}
      </Panel>

      <Panel title="What each role can do" hint="Defaults for each role, from most access (left) to least. Your role is highlighted. An owner can switch single pages or actions on or off for one person.">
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
      </Panel>

      {open?.kind === "add" && <AddUserDialog onClose={() => setOpen(null)} />}
      {open?.kind === "password" && <PasswordDialog user={open.user} onClose={() => setOpen(null)} />}
      {open?.kind === "remove" && <RemoveDialog user={open.user} onClose={() => setOpen(null)} />}
    </Box>
  );
}
