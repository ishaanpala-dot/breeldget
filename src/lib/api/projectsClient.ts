import { z } from "zod";
import {
  type CreateProjectInput,
  type Project,
  projectSchema,
  type UpdateProjectInput,
} from "@/features/projects/schema";

const errorBodySchema = z.object({ error: z.object({ message: z.string() }) });
const projectBodySchema = z.object({ project: projectSchema });

/** Sends a request to the local API. Every error it throws has a message fit to show. */
async function request<T extends z.ZodType>(
  method: string,
  path: string,
  schema: T,
  body?: unknown,
): Promise<z.infer<T>> {
  let response: Response;
  try {
    response = await fetch(path, {
      method,
      headers: body === undefined ? undefined : { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new Error(
      "Can’t reach Breeldget. Check that it’s still running in the terminal, then try again.",
    );
  }
  const data: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const parsed = errorBodySchema.safeParse(data);
    throw new Error(parsed.data?.error.message ?? "Something went wrong. Try again.");
  }
  const parsed = schema.safeParse(data);
  if (!parsed.success) throw new Error("Breeldget sent an unexpected reply. Reload the page.");
  return parsed.data;
}

export async function createProject(input: CreateProjectInput): Promise<Project> {
  return (await request("POST", "/api/projects", projectBodySchema, input)).project;
}

export async function updateProject(id: string, input: UpdateProjectInput): Promise<Project> {
  return (await request("PATCH", `/api/projects/${id}`, projectBodySchema, input)).project;
}

export function deleteProject(id: string): Promise<{ filesRemoved: boolean }> {
  return request("DELETE", `/api/projects/${id}`, z.object({ filesRemoved: z.boolean() }));
}
