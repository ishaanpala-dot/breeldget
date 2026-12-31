import { z } from "zod";
import {
  type CreateProjectInput,
  type Project,
  projectSchema,
  type UpdateProjectInput,
} from "@/features/projects/schema";
import { request } from "./request";

const projectBodySchema = z.object({ project: projectSchema });

export async function createProject(input: CreateProjectInput): Promise<Project> {
  return (await request("POST", "/api/projects", projectBodySchema, input)).project;
}

export async function updateProject(id: string, input: UpdateProjectInput): Promise<Project> {
  return (await request("PATCH", `/api/projects/${id}`, projectBodySchema, input)).project;
}

export function deleteProject(id: string): Promise<{ filesRemoved: boolean }> {
  return request("DELETE", `/api/projects/${id}`, z.object({ filesRemoved: z.boolean() }));
}
