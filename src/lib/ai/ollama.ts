import "server-only";
import { z } from "zod";
import type { Moment } from "@/features/ai/moments";
import {
  cleanPicks,
  describeRequest,
  describeSection,
  findPlanProblem,
  measurePicks,
  PICTURE_QUESTION,
  PLAN_RULES,
  SECTION_SIZE,
  SHORTLIST_FROM,
  SHORTLIST_RULES,
  trimToLength,
} from "@/features/ai/request";
import { type EditPlan, editPlanSchema } from "@/features/ai/schema";
import { AppError } from "@/server/errors";

/** Anything that can choose moments for an edit. Swap this to use another AI. */
export interface EditPlanner {
  /** Shown to the user, so they know what made the edit. */
  readonly model: string;
  choose(input: {
    brief: string;
    targetMs: number;
    moments: Moment[];
    signal: AbortSignal;
  }): Promise<EditPlan["picks"]>;
  /** Says briefly what a JPEG shows. */
  describe(jpeg: Uint8Array, signal: AbortSignal): Promise<string>;
  /** Why edits can't be planned on this computer, or null if they can. */
  getProblem(): Promise<string | null>;
}

type Message = {
  role: "system" | "user" | "assistant";
  content: string;
  /** As base64. */
  images?: string[];
};

const ANSWER_FORMAT = z.toJSONSchema(editPlanSchema);
const shortlistSchema = z.object({ moments: z.array(z.number().int()) });
const SHORTLIST_FORMAT = z.toJSONSchema(shortlistSchema);
/** Room for the answer, on top of what the model reads. */
const PLAN_TOKENS = 1_500;
const SHORTLIST_TOKENS = 250;
const PICTURE_TOKENS = 60;
const CONTEXT_STEP = 8_192;
const TIMEOUT_MS = 10 * 60_000;

const tagsSchema = z.object({
  models: z.array(z.object({ name: z.string(), remote_host: z.string().optional() })),
});
const chunkSchema = z.object({
  message: z.object({ content: z.string() }).optional(),
  error: z.string().optional(),
});

/** Plans edits with a free model run by Ollama on this computer. */
export function createOllamaPlanner({
  url,
  model,
  ensureRunning = async () => true,
}: {
  /** Must be on this computer. The settings check that. */
  url: string;
  model: string;
  /** Starts Ollama if Breeldget is in charge of it. */
  ensureRunning?: () => Promise<boolean>;
}): EditPlanner {
  async function listModels() {
    if (!(await ensureRunning())) return null;
    try {
      const response = await fetch(`${url}/api/tags`, { signal: AbortSignal.timeout(5_000) });
      return tagsSchema.parse(await response.json()).models;
    } catch {
      return null;
    }
  }

  async function getProblem(): Promise<string | null> {
    const models = await listModels();
    if (!models) {
      return "Ollama, the free program that runs the AI, isn’t installed or won’t start. The README explains how to set it up.";
    }
    const found = models.find(({ name }) => name === model || name === `${model}:latest`);
    // Ollama can also pass work to its own servers. Footage must never leave this computer.
    if (found?.remote_host || /[:-]cloud$/.test(model)) {
      return "This AI model runs on somebody else’s computers. Choose one that runs on yours.";
    }
    return found
      ? null
      : "The AI model isn’t installed. Run “npm run models” in the Breeldget folder, then try again.";
  }

  async function send(body: object, signal: AbortSignal): Promise<string> {
    const response = await fetch(`${url}/api/chat`, {
      method: "POST",
      signal: AbortSignal.any([signal, AbortSignal.timeout(TIMEOUT_MS)]),
      body: JSON.stringify(body),
    });
    let answer = "";
    for (const line of (await response.text()).split("\n")) {
      if (line.trim() === "") continue;
      const { message, error } = chunkSchema.parse(JSON.parse(line));
      if (error) throw new Error(`Ollama: ${error}`);
      answer += message?.content ?? "";
    }
    return answer;
  }

  async function ask(
    messages: Message[],
    signal: AbortSignal,
    { answerTokens, format }: { answerTokens: number; format?: object },
  ): Promise<string> {
    const read = messages.reduce(
      (total, { content, images = [] }) => total + content.length / 2.5 + images.length * 1_000,
      0,
    );
    const options = {
      temperature: 0,
      // Ollama silently forgets the start of anything longer than this. Rounded up, because
      // changing it makes Ollama load the model again.
      num_ctx: Math.ceil((read + answerTokens) / CONTEXT_STEP) * CONTEXT_STEP,
      num_predict: answerTokens,
    };
    const body = { model, messages, format, think: false, stream: true, options };
    try {
      return await send(body, signal);
    } catch (error) {
      if (signal.aborted) throw error;
      // Some graphics drivers can't manage this. The processor always can, more slowly.
      console.warn("The AI failed on the graphics chip. Trying the processor.");
      return send({ ...body, options: { ...options, num_gpu: 0 } }, signal);
    }
  }

  /** Goes through a long list in sections, keeping whatever could be used. */
  async function shorten(brief: string, moments: Moment[], signal: AbortSignal): Promise<Moment[]> {
    if (moments.length <= SHORTLIST_FROM) return moments;
    const kept: Moment[] = [];
    for (let from = 0; from < moments.length; from += SECTION_SIZE) {
      const section = moments.slice(from, from + SECTION_SIZE);
      const messages: Message[] = [
        { role: "system", content: SHORTLIST_RULES },
        { role: "user", content: describeSection(brief, section) },
      ];
      const answer = await ask(messages, signal, {
        answerTokens: SHORTLIST_TOKENS,
        format: SHORTLIST_FORMAT,
      });
      try {
        const { moments: numbers } = shortlistSchema.parse(JSON.parse(answer));
        kept.push(...section.filter((moment) => numbers.includes(moment.number)));
      } catch {
        // Unreadable, so leave the whole section for the next step to judge.
        kept.push(...section);
      }
    }
    return kept.length > 0 ? kept : moments;
  }

  return {
    model,
    getProblem,

    async describe(jpeg, signal) {
      const message: Message = {
        role: "user",
        content: PICTURE_QUESTION,
        images: [Buffer.from(jpeg).toString("base64")],
      };
      const answer = await ask([message], signal, { answerTokens: PICTURE_TOKENS });
      return answer.replace(/\s+/g, " ").trim();
    },

    async choose({ brief, targetMs, moments: all, signal }) {
      const moments = await shorten(brief, all, signal);
      const messages: Message[] = [
        { role: "system", content: PLAN_RULES },
        { role: "user", content: describeRequest(brief, targetMs, moments) },
      ];
      let best: EditPlan["picks"] = [];
      // One more go, told what was wrong, before settling for the better answer.
      for (let attempt = 0; attempt < 2; attempt++) {
        const answer = await ask(messages, signal, {
          answerTokens: PLAN_TOKENS,
          format: ANSWER_FORMAT,
        });
        let picks: EditPlan["picks"] = [];
        try {
          const plan = editPlanSchema.parse(JSON.parse(answer));
          picks = trimToLength(cleanPicks(plan, moments), moments, targetMs);
        } catch {
          // Cut short, usually. The next message asks again.
        }
        const missBy = (plan: EditPlan["picks"]) =>
          Math.abs(measurePicks(plan, moments) - targetMs);
        if (picks.length > 0 && (best.length === 0 || missBy(picks) < missBy(best))) best = picks;
        const problem = findPlanProblem(picks, moments, targetMs);
        if (!problem) break;
        messages.push({ role: "assistant", content: answer }, { role: "user", content: problem });
      }
      if (best.length === 0) {
        throw new AppError(
          "unavailable",
          "The AI didn’t find anything to use. Try describing the video differently.",
        );
      }
      return best;
    },
  };
}
