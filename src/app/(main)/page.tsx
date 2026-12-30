import type { Metadata } from "next";
import { ProjectDashboard } from "@/components/dashboard/ProjectDashboard";
import { getProjectService } from "@/server/container";

export const metadata: Metadata = { title: "Projects" };
export const dynamic = "force-dynamic";

export default async function ProjectsPage({
  searchParams,
}: {
  searchParams: Promise<{ view?: string | string[] }>;
}) {
  const view = (await searchParams).view === "archived" ? "archived" : "active";
  const service = await getProjectService();
  const projects = service.list({ archived: view === "archived" });
  // The key clears the search box when switching lists.
  return <ProjectDashboard key={view} projects={projects} view={view} />;
}
