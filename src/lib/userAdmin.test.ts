import assert from "node:assert/strict";
import { test } from "node:test";
import { demoAccess, ROLES } from "./rbac";
import { canChange, editUserBody, editUserErrors, newUserBody, newUserErrors, NewUserInput, sortUsers, usernameFrom } from "./userAdmin";
import type { DeskUser } from "../data/users";

const user = (username: string, role: DeskUser["role"], active = true): DeskUser => ({ id: username, name: username, username, role, active });
const form = (more: Partial<NewUserInput> = {}): NewUserInput => ({ name: "Ritika Sharma", username: "ritika", password: "long-enough", role: "assignment_desk", ...more });

test("a username from a name", () => {
  assert.equal(usernameFrom("  Ritika Sharma "), "ritika.sharma");
  assert.equal(usernameFrom("Mohit  K. Jain"), "mohit.k.jain");
  assert.equal(usernameFrom("सुनीता"), "");
  assert.equal(usernameFrom("Jérôme Rao"), "jerome.rao");
});

test("the form is checked field by field", () => {
  assert.deepEqual(newUserErrors(form(), ROLES), {});
  const bad = newUserErrors(form({ name: " ", username: "a b", password: "short", email: "nope" }), ROLES);
  assert.deepEqual(Object.keys(bad).sort(), ["email", "name", "password", "username"]);
  assert.equal(newUserErrors(form({ username: "RITIKA" }), ROLES, [user("ritika", "admin")]).username, "That username is taken.");
});

test("an admin cannot give admin or super admin; a super admin can give any role", () => {
  const admin = demoAccess("admin").assignable;
  assert.ok(newUserErrors(form({ role: "admin" }), admin).role);
  assert.ok(newUserErrors(form({ role: "super_admin" }), admin).role);
  assert.equal(newUserErrors(form({ role: "chief_editor" }), admin).role, undefined);
  assert.equal(newUserErrors(form({ role: "super_admin" }), demoAccess("super_admin").assignable).role, undefined);
});

test("the body is trimmed and lower-cased; no email, no email field", () => {
  assert.deepEqual(newUserBody(form({ name: " Ritika ", username: " Ritika ", email: " R@X.IN " })),
    { name: "Ritika", username: "ritika", password: "long-enough", role: "assignment_desk", email: "r@x.in" });
  assert.equal("email" in newUserBody(form({ email: "  " })), false);
});

test("who may change whom: never yourself; an admin only people below admin", () => {
  const boss = demoAccess("super_admin");
  const admin = demoAccess("admin");
  assert.equal(canChange(boss, user("boss2", "super_admin"), "boss"), true);
  assert.equal(canChange(boss, user("boss", "super_admin"), "boss"), false);
  assert.equal(canChange(admin, user("admin2", "admin"), "ritika"), false);
  assert.equal(canChange(admin, user("boss", "super_admin"), "ritika"), false);
  assert.equal(canChange(admin, user("mohit", "assignment_desk"), "ritika"), true);
  assert.equal(canChange(demoAccess("assignment_desk"), user("x", "chief_editor"), "me"), false);
});

test("active people first, removed ones apart, each by name", () => {
  const { active, removed } = sortUsers([user("zed", "admin"), user("amy", "admin", false), user("bob", "chief_editor")]);
  assert.deepEqual(active.map((u) => u.username), ["bob", "zed"]);
  assert.deepEqual(removed.map((u) => u.username), ["amy"]);
});

test("an edit sends only what changed, and keeps to the same rules", () => {
  const mohit = { ...user("mohit", "assignment_desk"), name: "Mohit Jain", email: "m@x.in" };
  const same = { name: "Mohit Jain", username: "mohit", role: mohit.role, email: "m@x.in" };
  assert.equal(editUserBody(same, mohit), null);
  assert.deepEqual(editUserBody({ ...same, username: " Mohit.J ", email: " " }, mohit), { username: "mohit.j", email: null });
  assert.deepEqual(editUserBody({ ...same, role: "chief_editor", name: "M Jain" }, mohit), { name: "M Jain", role: "chief_editor" });
  const admin = demoAccess("admin").assignable;
  assert.deepEqual(editUserErrors(same, mohit, admin, [user("ritika", "admin")]), {});
  assert.ok(editUserErrors({ ...same, username: "Ritika" }, mohit, admin, [user("ritika", "admin")]).username);
  assert.ok(editUserErrors({ ...same, role: "super_admin" }, mohit, admin).role);
  assert.deepEqual(editUserErrors({ ...same, role: "admin" }, { ...mohit, role: "admin" }, []), {}); // one's own role, left alone
});

test("a removed person's username says to restore them, not only that it is taken", () => {
  const gone = { ...user("gone", "assignment_desk", false), name: "Gone Person" };
  assert.match(newUserErrors(form({ username: "Gone" }), ROLES, [gone]).username ?? "", /Gone Person, who was removed\. Restore/);
});
