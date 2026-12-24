import type { PracticeSession, Technique } from "../../services/api";

const MODES: Record<PracticeSession["mode"], string> = {
  technique_lab: "Technique Lab",
  performance_review: "Performance Review",
  reference_comparison: "Reference Comparison",
  progress_review: "Progress Review",
};

export const STATUSES: Record<PracticeSession["status"], string> = {
  created: "Not finished",
  active: "Not finished",
  completed: "Finished",
  cancelled: "Cancelled",
};

export function sessionTitle(session: PracticeSession, techniques: Technique[]) {
  return techniques.find((t) => t.id === session.technique_id)?.name ?? MODES[session.mode];
}

// English wording, in the dancer's own time zone.
const DATE = new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "short" });
export const formatDate = (value: string) => DATE.format(new Date(value));

export const count = (n: number, thing: string) => `${n} ${thing}${n === 1 ? "" : "s"}`;
