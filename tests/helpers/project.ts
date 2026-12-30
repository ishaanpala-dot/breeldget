import { DEFAULT_PROJECT_SETTINGS, type Project } from "@/features/projects/schema";

export const makeProject = (overrides: Partial<Project> = {}): Project => ({
  id: "3f0c1f5e-8a55-4c5e-9d3b-1f2a3b4c5d6e",
  name: "Beach day",
  settings: DEFAULT_PROJECT_SETTINGS,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
  archivedAt: null,
  ...overrides,
});
