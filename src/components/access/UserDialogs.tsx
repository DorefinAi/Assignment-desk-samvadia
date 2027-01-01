"use client";

import React, { useState } from "react";
import { Alert, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, IconButton, InputAdornment, MenuItem, TextField, Typography } from "@mui/material";
import { Eye, EyeOff } from "lucide-react";
import { useDesk } from "@/providers/DeskProvider";
import { ROLE_META, Role } from "@/lib/rbac";
import { editUserBody, editUserErrors, NewUserErrors, newUserErrors, PASSWORD_MIN, usernameFrom } from "@/lib/userAdmin";
import type { DeskUser } from "@/data/users";

const paper = { paper: { sx: { borderRadius: "16px" } } };
const titleSx = { fontSize: "1rem", fontWeight: 700, pb: 0.5 };
const hintSx = { fontSize: "0.8125rem", color: "text.secondary", mb: 2 };

/** A password field with the eye button, the same as the sign-in page */
function PasswordField({ label, value, onChange, error, autoFocus, current, hint }: { label: string; value: string; onChange: (v: string) => void; error?: string; autoFocus?: boolean; current?: boolean; hint?: string }) {
  const [shown, setShown] = useState(false);
  return (
    <TextField
      size="small"
      label={label}
      type={shown ? "text" : "password"}
      value={value}
      autoFocus={autoFocus}
      onChange={(e) => onChange(e.target.value)}
      error={!!error}
      helperText={error || (current ? " " : hint ?? `At least ${PASSWORD_MIN} characters. Tell it to the person yourself; it is not sent anywhere.`)}
      autoComplete={current ? "current-password" : "new-password"}
      slotProps={{
        input: {
          endAdornment: (
            <InputAdornment position="end">
              <IconButton size="small" edge="end" aria-label={shown ? "Hide password" : "Show password"} aria-pressed={shown} onMouseDown={(e) => e.preventDefault()} onClick={() => setShown((s) => !s)}>
                {shown ? <EyeOff size={18} /> : <Eye size={18} />}
              </IconButton>
            </InputAdornment>
          ),
        },
      }}
    />
  );
}

/** + Add user: name, username, password, role and email. Only roles this person may give are offered. */
export function AddUserDialog({ onClose }: { onClose: () => void }) {
  const { access, users, addUser } = useDesk();
  const options = access.assignable;
  const [name, setName] = useState("");
  const [username, setUsername] = useState("");
  const [usernameTouched, setUsernameTouched] = useState(false);
  const [password, setPassword] = useState("");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<Role>(options.includes("assignment_desk") ? "assignment_desk" : options[options.length - 1]);
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const input = { name, username, password, role, email };
  const errors: NewUserErrors = newUserErrors(input, options, users);
  const shown = (key: keyof NewUserErrors) => (tried ? errors[key] : undefined);

  const save = async () => {
    setTried(true);
    if (Object.keys(errors).length || busy) return;
    setBusy(true);
    setError(null);
    const problem = await addUser(input);
    setBusy(false);
    if (problem) setError(problem);
    else onClose();
  };

  return (
    <Dialog open onClose={busy ? undefined : onClose} fullWidth maxWidth="sm" slotProps={paper}>
      <Box component="form" noValidate onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <DialogTitle sx={titleSx}>Add user</DialogTitle>
        <DialogContent>
          <Typography sx={hintSx}>They sign in to the desk with this username and password. You can remove the login or change the password later.</Typography>
          {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
          <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", sm: "1fr 1fr" }, gap: 1.5, pt: 0.5 }}>
            <TextField
              size="small"
              label="Name"
              value={name}
              autoFocus
              onChange={(e) => {
                setName(e.target.value);
                if (!usernameTouched) setUsername(usernameFrom(e.target.value));
              }}
              error={!!shown("name")}
              helperText={shown("name") || " "}
            />
            <TextField
              size="small"
              label="Username"
              value={username}
              onChange={(e) => {
                setUsername(e.target.value.replace(/\s/g, ""));
                setUsernameTouched(true);
              }}
              error={!!shown("username")}
              helperText={shown("username") || " "}
              autoComplete="off"
              slotProps={{ htmlInput: { spellCheck: false, autoCapitalize: "none" } }}
            />
            <PasswordField label="Password" value={password} onChange={setPassword} error={shown("password")} />
            <TextField select size="small" label="Role" value={role} onChange={(e) => setRole(e.target.value as Role)} error={!!shown("role")} helperText={shown("role") || ROLE_META[role].description}>
              {options.map((r) => (
                <MenuItem key={r} value={r}>
                  {ROLE_META[r].label}
                </MenuItem>
              ))}
            </TextField>
            <TextField
              size="small"
              label="Email (optional)"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              error={!!shown("email")}
              helperText={shown("email") || " "}
              sx={{ gridColumn: { sm: "1 / -1" } }}
            />
          </Box>
          {role === "super_admin" && (
            <Alert severity="warning" sx={{ mt: 1 }}>
              A super admin can do everything, including adding and removing other super admins.
            </Alert>
          )}
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2.5 }}>
          <Button onClick={onClose} disabled={busy} sx={{ color: "text.primary" }}>
            Cancel
          </Button>
          <Button type="submit" variant="contained" disabled={busy || (tried && Object.keys(errors).length > 0)}>
            {busy ? "Adding…" : "Add user"}
          </Button>
        </DialogActions>
      </Box>
    </Dialog>
  );
}

/** Edit a login: name, username, role and email. The password has its own dialog. */
export function EditUserDialog({ user, onClose }: { user: DeskUser; onClose: () => void }) {
  const { access, users, reviewer, updateUser } = useDesk();
  const own = user.username === reviewer;
  const [name, setName] = useState(user.name);
  const [username, setUsername] = useState(user.username);
  const [email, setEmail] = useState(user.email ?? "");
  const [role, setRole] = useState<Role>(user.role);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const roles = own ? [user.role] : access.assignable.includes(user.role) ? access.assignable : [user.role, ...access.assignable];
  const input = { name, username, role, email };
  const errors = editUserErrors(input, user, own ? [] : access.assignable, users.filter((u) => u.id !== user.id));
  const invalid = Object.keys(errors).length > 0;
  const body = editUserBody(input, user);

  const save = async () => {
    if (invalid || busy || !body) return;
    setBusy(true);
    setError(null);
    const problem = await updateUser(user.id, input);
    setBusy(false);
    if (problem) setError(problem);
    else onClose();
  };

  return (
    <Dialog open onClose={busy ? undefined : onClose} fullWidth maxWidth="sm" slotProps={paper}>
      <Box component="form" noValidate onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <DialogTitle sx={titleSx}>Edit {user.name}</DialogTitle>
        <DialogContent>
          {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
          <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", sm: "1fr 1fr" }, gap: 1.5, pt: 1 }}>
            <TextField size="small" label="Name" value={name} autoFocus onChange={(e) => setName(e.target.value)} error={!!errors.name} helperText={errors.name || " "} />
            <TextField
              size="small"
              label="Username"
              value={username}
              onChange={(e) => setUsername(e.target.value.replace(/\s/g, ""))}
              error={!!errors.username}
              helperText={errors.username || (username.toLowerCase() !== user.username ? "They sign in with this from now on. The password stays." : " ")}
              autoComplete="off"
              slotProps={{ htmlInput: { spellCheck: false, autoCapitalize: "none" } }}
            />
            <TextField select size="small" label="Role" value={role} disabled={own} onChange={(e) => setRole(e.target.value as Role)} error={!!errors.role} helperText={errors.role || (own ? "Only another admin can change your role." : ROLE_META[role].description)}>
              {roles.map((r) => (
                <MenuItem key={r} value={r}>
                  {ROLE_META[r].label}
                </MenuItem>
              ))}
            </TextField>
            <TextField size="small" label="Email (optional)" type="email" value={email} onChange={(e) => setEmail(e.target.value)} error={!!errors.email} helperText={errors.email || " "} />
          </Box>
          {access.role === "super_admin" && !!body && ("username" in body || "email" in body) && (
            <Alert severity="info" sx={{ mt: 1 }}>
              The owner console matches Samvadia and Socia people by email, then username. Check this person there after saving.
            </Alert>
          )}
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2.5 }}>
          <Button onClick={onClose} disabled={busy} sx={{ color: "text.primary" }}>
            Cancel
          </Button>
          <Button type="submit" variant="contained" disabled={busy || invalid || !body}>
            {busy ? "Saving…" : "Save"}
          </Button>
        </DialogActions>
      </Box>
    </Dialog>
  );
}

/** Reset password: they are signed out everywhere and sign in with the new one. */
export function PasswordDialog({ user, onClose }: { user: DeskUser; onClose: () => void }) {
  const { resetUserPassword, reviewer } = useDesk();
  const own = user.username === reviewer;
  const [current, setCurrent] = useState("");
  const [password, setPassword] = useState("");
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const invalid = password.length < PASSWORD_MIN || (own && !current);

  const save = async () => {
    setTried(true);
    if (invalid || busy) return;
    setBusy(true);
    setError(null);
    const problem = await resetUserPassword(user.id, password, own ? current : undefined);
    setBusy(false);
    if (problem) setError(problem);
    else onClose();
  };

  return (
    <Dialog open onClose={busy ? undefined : onClose} fullWidth maxWidth="xs" slotProps={paper}>
      <Box component="form" noValidate onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <DialogTitle sx={titleSx}>{own ? "Change your password" : `New password for ${user.name}`}</DialogTitle>
        <DialogContent>
          <Typography sx={hintSx}>{own ? "You stay signed in here. Your other devices are signed out." : `${user.name} is signed out on every device and signs in again with this password.`}</Typography>
          {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
          <Box sx={{ display: "grid", gap: 1, pt: 0.5 }}>
            {own && <PasswordField label="Current password" value={current} onChange={setCurrent} error={tried && !current ? "Type your current password." : undefined} autoFocus current />}
            <PasswordField label="New password" value={password} onChange={setPassword} error={tried && password.length < PASSWORD_MIN ? `At least ${PASSWORD_MIN} characters.` : undefined} hint={own ? `At least ${PASSWORD_MIN} characters.` : undefined} autoFocus={!own} />
          </Box>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2.5 }}>
          <Button onClick={onClose} disabled={busy} sx={{ color: "text.primary" }}>
            Cancel
          </Button>
          <Button type="submit" variant="contained" disabled={busy || (tried && invalid)}>
            {busy ? "Saving…" : "Change password"}
          </Button>
        </DialogActions>
      </Box>
    </Dialog>
  );
}

/** Remove: a confirm step. The login is switched off, not deleted, so their history keeps their name. */
export function RemoveDialog({ user, onClose }: { user: DeskUser; onClose: () => void }) {
  const { setUserActive } = useDesk();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const remove = async () => {
    setBusy(true);
    setError(null);
    const problem = await setUserActive(user.id, false);
    setBusy(false);
    if (problem) setError(problem);
    else onClose();
  };

  return (
    <Dialog open onClose={busy ? undefined : onClose} fullWidth maxWidth="xs" slotProps={paper}>
      <DialogTitle sx={titleSx}>Remove {user.name}?</DialogTitle>
      <DialogContent>
        <Typography sx={{ fontSize: "0.8125rem", color: "text.secondary" }}>
          @{user.username} can no longer sign in and is signed out on every device now. Their past work keeps their name. You can restore the login later from Removed users.
        </Typography>
        {error && <Alert severity="error" sx={{ mt: 2 }}>{error}</Alert>}
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2.5 }}>
        <Button onClick={onClose} disabled={busy} sx={{ color: "text.primary" }}>
          Cancel
        </Button>
        <Button variant="contained" color="error" onClick={() => void remove()} disabled={busy}>
          {busy ? "Removing…" : "Remove"}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
