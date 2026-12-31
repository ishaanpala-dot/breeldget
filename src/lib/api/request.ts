import { z } from "zod";

const errorBodySchema = z.object({ error: z.object({ message: z.string() }) });

export const UNREACHABLE =
  "Can’t reach Breeldget. Check that it’s still running in the terminal, then try again.";

/** The message in an error reply, or a general one if the reply isn't in our format. */
export function getErrorMessage(body: unknown): string {
  const parsed = errorBodySchema.safeParse(body);
  return parsed.data?.error.message ?? "Something went wrong. Try again.";
}

async function send<T extends z.ZodType>(
  path: string,
  schema: T,
  init: RequestInit,
): Promise<z.infer<T>> {
  let response: Response;
  try {
    response = await fetch(path, init);
  } catch {
    throw new Error(UNREACHABLE);
  }
  const data: unknown = await response.json().catch(() => null);
  if (!response.ok) throw new Error(getErrorMessage(data));
  const parsed = schema.safeParse(data);
  if (!parsed.success) throw new Error("Breeldget sent an unexpected reply. Reload the page.");
  return parsed.data;
}

/** Sends a request to the local API. Every error it throws has a message fit to show. */
export const request = <T extends z.ZodType>(
  method: string,
  path: string,
  schema: T,
  body?: unknown,
) =>
  send(path, schema, {
    method,
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

/** The same, for a form that carries files. */
export const sendForm = <T extends z.ZodType>(path: string, schema: T, form: FormData) =>
  send(path, schema, { method: "POST", body: form });
