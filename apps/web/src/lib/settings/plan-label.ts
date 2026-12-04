const PLAN_BADGE: Record<string, string> = {
  active: "Plan active",
  trialing: "Free trial",
  past_due: "Payment failed",
  unpaid: "Payment failed",
  paused: "Paused",
  canceled: "Plan ended",
};

/** Plain-words plan name; the free plan is the normal state, not "none". */
export function planLabel(status: string | null | undefined): string {
  if (status && PLAN_BADGE[status]) return PLAN_BADGE[status];
  return "Free plan";
}
