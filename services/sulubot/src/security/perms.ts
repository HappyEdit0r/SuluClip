/** Who may do what in the dashboard. The SuluClip account that owns the workspace can do everything; it can give
 *  another SuluClip account a role here, and switch single permissions on or off for them. */
export const PERMS = ["bot", "chat", "clip", "publish", "ai", "connect", "obs", "auto"] as const;
export type Perm = (typeof PERMS)[number];
export const ROLES = ["owner", "administrator", "moderator", "editor", "member"] as const;
export type Role = (typeof ROLES)[number];
const HAS: Record<Role, readonly Perm[]> = {
  owner: PERMS, administrator: ["bot", "chat", "clip", "publish", "ai", "obs", "auto"],      // the YouTube sign-ins stay with the owner
  moderator: ["chat", "clip"], editor: ["clip", "publish"], member: [],
};
export function permsOf(role: Role, grants: Partial<Record<Perm, boolean>> = {}): Set<Perm> {
  const out = new Set(HAS[role] ?? []);
  if (role !== "owner") for (const p of PERMS) {
    if (p === "connect") continue;                         // can't be given away
    if (grants[p] === true) out.add(p);
    if (grants[p] === false) out.delete(p);
  }
  return out;
}
