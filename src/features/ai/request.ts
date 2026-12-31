import type { EditPlan } from "./schema";
import type { Moment } from "./moments";

/** More than this takes too long to read, and small models lose track. */
export const MAX_MOMENTS = 250;

export const PLAN_RULES = `You choose moments from raw footage to make a short vertical video. You get the creator's brief and a numbered list of moments, each with its file, length and the exact words spoken. Where nobody speaks, you get what the picture shows instead.
Rules:
- Follow the brief. It matters more than anything else.
- Pick only moments that belong in the finished video. Leave out mistakes, false starts, retakes, repeated points, talk about the filming itself and anything off topic.
- Put them in the order they should play. Open with the strongest hook. Every moment should make sense after the one before it.
- The lengths of your picks should add up to about the target length. Never go far over.
- Use each number at most once.
For each pick, give a reason of a few words and its role: opening (the hook), main point (something the brief asks for), detail (explains a main point, nice to have) or ending.`;

export const SHORTLIST_RULES = `You help edit a short video. You get the creator's brief and part of a numbered list of moments from their raw footage. List the numbers of the moments that could be used in the video the brief describes. Leave out anything off topic, mistakes, false starts, and talk about the filming itself. If in doubt about a moment that is on topic, include it. If none fit, give an empty list.`;

/** With a longer list than this, small models miss things, so they get it in sections first. */
export const SHORTLIST_FROM = 50;
export const SECTION_SIZE = 30;

export const PICTURE_QUESTION =
  "Say what this video frame shows in at most 15 words. Only say what is visible.";

const seconds = (ms: number) => `${(ms / 1000).toFixed(1)}s`;
const lengthOf = ({ startMs, endMs }: Moment) => endMs - startMs;

function describeMoments(moments: Moment[]): string {
  const list = moments.map((moment) => {
    const label = `${moment.number}. [${moment.fileName}, ${seconds(lengthOf(moment))}]`;
    if (moment.speech !== null) return `${label} ${moment.speech}`;
    return `${label} (nobody speaks) ${moment.picture ? `Picture: ${moment.picture}` : ""}`.trim();
  });
  return `Moments:\n${list.join("\n")}`;
}

export const describeSection = (brief: string, moments: Moment[]) =>
  `Brief: ${brief}\n\n${describeMoments(moments)}`;

export function describeRequest(brief: string, targetMs: number, moments: Moment[]): string {
  const ask = `Brief: ${brief}\nTarget length: ${Math.round(targetMs / 1000)} seconds`;
  // Said again at the end, because small models lose sight of it behind a long list.
  return `${ask}\n\n${describeMoments(moments)}\n\n${ask}\nFind every moment the brief asks for, then choose.`;
}

/** Drops picks that don't exist or repeat an earlier one. */
export function cleanPicks({ picks }: EditPlan, moments: Moment[]): EditPlan["picks"] {
  const known = new Set(moments.map((moment) => moment.number));
  const seen = new Set<number>();
  return picks.filter(({ moment }) => {
    if (!known.has(moment) || seen.has(moment)) return false;
    seen.add(moment);
    return true;
  });
}

export function measurePicks(picks: EditPlan["picks"], moments: Moment[]): number {
  const byNumber = new Map(moments.map((moment) => [moment.number, moment]));
  return picks.reduce((total, { moment }) => total + lengthOf(byNumber.get(moment)!), 0);
}

/** Leaves out details, while that brings the length closer to the target. */
export function trimToLength(
  picks: EditPlan["picks"],
  moments: Moment[],
  targetMs: number,
): EditPlan["picks"] {
  const missBy = (plan: EditPlan["picks"]) => Math.abs(measurePicks(plan, moments) - targetMs);
  let best = picks;
  for (;;) {
    if (measurePicks(best, moments) <= targetMs) return best;
    const shorter = best
      .filter((pick) => pick.role === "detail")
      .map((dropped) => best.filter((pick) => pick !== dropped))
      .toSorted((a, b) => missBy(a) - missBy(b))[0];
    if (!shorter || missBy(shorter) >= missBy(best)) return best;
    best = shorter;
  }
}

/** What to tell the AI about a plan that needs another go, or null if it is good enough. */
export function findPlanProblem(
  picks: EditPlan["picks"],
  moments: Moment[],
  targetMs: number,
): string | null {
  if (picks.length === 0) return "You picked nothing. Pick the moments that fit the brief best.";
  const totalMs = measurePicks(picks, moments);
  if (totalMs > targetMs * 1.3) {
    return `Your picks add up to ${seconds(totalMs)}, but the target is ${seconds(targetMs)}. Pick fewer moments. Keep what the brief asks for, with its opening and ending.`;
  }
  return null;
}
