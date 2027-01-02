"use client";

import React, { useState } from "react";
import Link from "next/link";
import { Box, Button, IconButton, ListItemIcon, Menu, MenuItem, Tab, Tabs, TextField, Typography } from "@mui/material";
import { BookOpen, KeyRound, MoreVertical, Pencil, RotateCcw, UserMinus, UserPlus } from "lucide-react";
import { useDesk } from "@/providers/DeskProvider";
import { can, Role, ROLE_META } from "@/lib/rbac";
import { canChange, sortUsers } from "@/lib/userAdmin";
import { Panel } from "@/components/common/shared";
import ActivityLog from "@/components/access/ActivityLog";
import RoleGuide from "@/components/access/RoleGuide";
import { AddUserDialog, EditUserDialog, PasswordDialog, RemoveDialog } from "@/components/access/UserDialogs";
import type { DeskUser } from "@/data/users";

type Open = { kind: "add" } | { kind: "guide" } | { kind: "edit"; user: DeskUser } | { kind: "password"; user: DeskUser } | { kind: "remove"; user: DeskUser } | null;

const rowSx = (first: boolean) => ({ display: "flex", alignItems: "center", gap: 1.5, px: 2, py: 1.25, borderTop: first ? "none" : "1px solid", borderColor: "divider" });

function Avatar({ name, faded }: { name: string; faded?: boolean }) {
  return (
    <Box sx={{ width: 32, height: 32, borderRadius: "50%", flexShrink: 0, display: "grid", placeItems: "center", backgroundColor: "action.hover", fontSize: "0.8125rem", fontWeight: 700, opacity: faded ? 0.55 : 1 }}>
      {name.slice(0, 1)}
    </Box>
  );
}

function Who({ user, isYou, faded, linked }: { user: DeskUser; isYou: boolean; faded?: boolean; linked: boolean }) {
  return (
    <Box sx={{ minWidth: 0, flex: 1, opacity: faded ? 0.7 : 1 }}>
      <Typography sx={{ fontSize: "0.8125rem", fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
        {linked ? <Box component={Link} href={isYou ? "/profile" : `/profile?user=${user.id}`} title={`Open ${user.name}'s profile`} sx={{ color: "inherit", textDecoration: "none", "&:hover": { textDecoration: "underline" } }}>{user.name}</Box> : user.name}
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

/** The ⋮ menu on a row: Edit, Change password and, for the others, Remove */
function RowMenu({ user, own = false, onPick }: { user: DeskUser; own?: boolean; onPick: (open: Open) => void }) {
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
        <MenuItem onClick={() => pick({ kind: "edit", user })} sx={{ fontSize: "0.8125rem" }}>
          <ListItemIcon>
            <Pencil size={16} />
          </ListItemIcon>
          Edit details
        </MenuItem>
        <MenuItem onClick={() => pick({ kind: "password", user })} sx={{ fontSize: "0.8125rem" }}>
          <ListItemIcon>
            <KeyRound size={16} />
          </ListItemIcon>
          Change password
        </MenuItem>
        {!own && <MenuItem onClick={() => pick({ kind: "remove", user })} sx={{ fontSize: "0.8125rem", color: "error.main" }}>
          <ListItemIcon sx={{ color: "error.main" }}>
            <UserMinus size={16} />
          </ListItemIcon>
          Remove
        </MenuItem>}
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
  const [tab, setTab] = useState<"people" | "log">("people");
  const [showRemoved, setShowRemoved] = useState(false);
  const [restoring, setRestoring] = useState<string | null>(null);
  const { active, removed } = sortUsers(users);

  const restore = async (user: DeskUser) => {
    setRestoring(user.id);
    await setUserActive(user.id, true); // the notice says how it went
    setRestoring(null);
  };

  return (
    <Box sx={{ px: { xs: 2, md: 3 }, py: 2.5, maxWidth: 860, mx: "auto" }}>
      {canManage && (
        <Tabs value={tab} onChange={(_, next: "people" | "log") => setTab(next)} sx={{ mb: 2, minHeight: 40, "& .MuiTab-root": { minHeight: 40, textTransform: "none", fontSize: "0.875rem" } }}>
          <Tab value="people" label="People" />
          <Tab value="log" label="Log" />
        </Tabs>
      )}
      {canManage && tab === "log" ? <ActivityLog /> : <Panel
        title="People"
        hint={!canManage ? undefined : role === "super_admin" ? "You can add, remove and change anyone, other super admins too." : "You can add, remove and change people below admin."}
        action={
          <>
            <Button size="small" variant="outlined" startIcon={<BookOpen size={16} />} onClick={() => setOpen({ kind: "guide" })} sx={{ flexShrink: 0, borderColor: "divider", color: "text.primary" }}>
              Role guide
            </Button>
            {canManage && options.length > 0 && <Button size="small" variant="contained" startIcon={<UserPlus size={16} />} onClick={() => setOpen({ kind: "add" })} sx={{ flexShrink: 0 }}>
              Add user
            </Button>}
          </>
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
            <Box key={user.id} data-live-anchor={`user:${user.id}`} sx={rowSx(i === 0)}>
              <Avatar name={user.name} />
              <Who user={user} isYou={isYou} linked={canManage} />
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
                  {isYou && canManage && <RowMenu user={user} own onPick={setOpen} />}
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
                    <Who user={user} isYou={false} faded linked={canManage} />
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
      </Panel>}

      {open?.kind === "add" && <AddUserDialog onClose={() => setOpen(null)} />}
      {open?.kind === "guide" && <RoleGuide role={role} onClose={() => setOpen(null)} />}
      {open?.kind === "edit" && <EditUserDialog user={open.user} onClose={() => setOpen(null)} />}
      {open?.kind === "password" && <PasswordDialog user={open.user} onClose={() => setOpen(null)} />}
      {open?.kind === "remove" && <RemoveDialog user={open.user} onClose={() => setOpen(null)} />}
    </Box>
  );
}
