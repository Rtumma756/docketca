// DocketCA permissions — Phase 1 is browser-localStorage only: no server,
// no auth. A "profile user" is a switchable persona inside the app, not a
// login. The Law Clerk can do docketing work; lawyer-only actions are the
// four below. Everyone else (Lawyer, Associate, Paralegal, Admin) keeps
// the full access the app had before roles existed — the gate only ever
// restricts the Law Clerk, so no existing flow breaks for the other roles.
//
// Lawyer-only actions:
//   approveReplenishment — a replenishment request needs lawyer approval.
//   verifyCritical       — verifying a critical date is the W8 second-person
//                          check; a clerk may verify non-critical dates.
//   acceptRuleChange     — rule sets are lawyer-reviewed.
//   approveSuggestion    — "Nothing is billable until a lawyer approves it."
//                          (Rejecting a suggestion is allowed — it makes
//                          nothing billable.)
export const LAWYER_ONLY_ACTIONS = ["approveReplenishment", "verifyCritical", "acceptRuleChange", "approveSuggestion"];

export function canDo(role, action) {
  if (role === "Law Clerk" && LAWYER_ONLY_ACTIONS.includes(action)) return false;
  return true;
}

// Editing/deleting a logged time entry: the lawyer can edit/delete any
// entry; anyone else can only touch their own. (Not a LAWYER_ONLY_ACTION:
// the owner check comes first — the gate below never decides it alone —
// and a denied attempt gets the same "Needs a lawyer" block + audit entry
// as a lawyer-only block.)
export function canEditEntry(role, entryOwnerId, currentUserId) {
  if (role === "Lawyer") return true;
  return entryOwnerId === currentUserId;
}

// i18n keys for the five seed roles (roles are stored as English data
// values; display them translated).
export function roleLabelKey(role) {
  return {
    Lawyer: "lawyer",
    Associate: "roleAssociate",
    Paralegal: "paralegal",
    Admin: "admin",
    "Law Clerk": "roleLawClerk",
  }[role] || null;
}
