/**
 * Accessibility problems we know about and have a ticket for. The axe test ignores exactly
 * these and fails on anything else that is serious or critical. Remove an entry once fixed.
 */
export type KnownIssue = { page: string; rule: string; ticket: string };

export const KNOWN_ISSUES: KnownIssue[] = [];
