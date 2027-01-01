// Rules for the users page (/access): the same limits the backend enforces on /admin/users, so the page only shows
// what will work; the backend still decides. Reporter logins are made in the reporter portal, not here (the desk has no
// reporter role).
import { Access, canManageUser, Role } from "@/lib/rbac";
import type { DeskUser } from "@/data/users";

export interface NewUserInput {
  name: string;
  username: string;
  password: string;
  role: Role;
  email?: string;
}

export type NewUserErrors = Partial<Record<"name" | "username" | "password" | "email" | "role", string>>;

export const PASSWORD_MIN = 8;
const USERNAME = /^[A-Za-z0-9._-]{3,64}$/;
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

/** A username from a name: "Ritika Sharma" -> "ritika.sharma"; only the letters the backend allows. */
export function usernameFrom(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .normalize("NFKD")
    .replace(/\p{M}+/gu, "") // "Jérôme" is jerome, not je.ro.me
    .replace(/[^a-z0-9]+/g, ".")
    .replace(/^\.+|\.+$/g, "")
    .slice(0, 64);
}

/** A login that already has a username; only what the form needs to know of it */
export type Taken = Pick<DeskUser, "username" | "name" | "active">;

/** What is wrong with the form, field by field; empty when it can be sent. */
export function newUserErrors(input: NewUserInput, assignable: readonly Role[], taken: readonly Taken[] = []): NewUserErrors {
  const errors: NewUserErrors = {};
  if (!input.name.trim()) errors.name = "Type the person's name.";
  const username = input.username.trim().toLowerCase();
  if (!USERNAME.test(username)) errors.username = "3 to 64 letters, numbers, dots, dashes or underscores.";
  else {
    const other = taken.find((t) => t.username.toLowerCase() === username);
    if (other) errors.username = other.active ? "That username is taken." : `It belongs to ${other.name}, who was removed. Restore them under Show removed users, or pick another.`;
  }
  if (input.password.length < PASSWORD_MIN) errors.password = `At least ${PASSWORD_MIN} characters.`;
  const email = (input.email ?? "").trim();
  if (email && !EMAIL.test(email)) errors.email = "That email address does not look right.";
  if (!assignable.includes(input.role)) errors.role = "You cannot give this role.";
  return errors;
}

export type EditUserInput = Pick<NewUserInput, "name" | "username" | "role"> & { email: string };

/** The same checks for a login that exists. `taken`: the other logins. Its own role may stay as it is. */
export function editUserErrors(input: EditUserInput, user: DeskUser, assignable: readonly Role[], taken: readonly Taken[] = []): NewUserErrors {
  return newUserErrors({ ...input, password: "x".repeat(PASSWORD_MIN) }, input.role === user.role ? [user.role] : assignable, taken);
}

/** Only what changed, for PATCH /admin/users; null when nothing did. An emptied email is taken away. */
export function editUserBody(input: EditUserInput, user: DeskUser) {
  const next = { name: input.name.trim(), username: input.username.trim().toLowerCase(), role: input.role, email: input.email.trim().toLowerCase() };
  const body = {
    ...(next.name !== user.name ? { name: next.name } : {}),
    ...(next.username !== user.username ? { username: next.username } : {}),
    ...(next.role !== user.role ? { role: next.role } : {}),
    ...(next.email !== (user.email ?? "") ? { email: next.email || null } : {}),
  };
  return Object.keys(body).length ? body : null;
}

/** The body POST /admin/users takes. */
export function newUserBody(input: NewUserInput) {
  const email = (input.email ?? "").trim().toLowerCase();
  return {
    name: input.name.trim(),
    username: input.username.trim().toLowerCase(),
    password: input.password,
    role: input.role,
    ...(email ? { email } : {}),
  };
}

/** May this person remove, restore, re-role or reset the password of `user`? Never their own login. */
export function canChange(access: Access, user: DeskUser, me: string): boolean {
  return user.username !== me && canManageUser(access, user.role);
}

/** Active people first, then removed ones; each by name. */
export function sortUsers(users: readonly DeskUser[]): { active: DeskUser[]; removed: DeskUser[] } {
  const byName = (a: DeskUser, b: DeskUser) => a.name.localeCompare(b.name);
  return { active: users.filter((u) => u.active).sort(byName), removed: users.filter((u) => !u.active).sort(byName) };
}
