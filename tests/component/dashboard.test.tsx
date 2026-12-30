import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ProjectDashboard } from "@/components/dashboard/ProjectDashboard";
import { makeProject } from "../helpers/project";

const router = { push: vi.fn(), refresh: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => router }));

const fetchMock = vi.fn<typeof fetch>();
const reply = (body: unknown, status = 200) =>
  fetchMock.mockResolvedValueOnce(new Response(JSON.stringify(body), { status }));

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal("fetch", fetchMock);
});

describe("creating a project", () => {
  it("works with the keyboard alone and opens the editor", async () => {
    const user = userEvent.setup();
    const project = makeProject();
    reply({ project }, 201);
    render(<ProjectDashboard projects={[]} view="active" />);

    await user.tab();
    expect(screen.getByRole("button", { name: "New project" })).toHaveFocus();
    await user.keyboard("{Enter}");
    expect(await screen.findByLabelText("Name")).toHaveFocus();
    await user.keyboard("Beach day{Enter}");

    await waitFor(() => expect(router.push).toHaveBeenCalledWith(`/projects/${project.id}`));
    const [path, init] = fetchMock.mock.calls[0]!;
    expect(path).toBe("/api/projects");
    expect(JSON.parse(String(init?.body))).toMatchObject({
      name: "Beach day",
      settings: { width: 1080, height: 1920, frameRate: 30 },
    });
  });

  it("asks for a name without contacting the server", async () => {
    const user = userEvent.setup();
    render(<ProjectDashboard projects={[]} view="active" />);
    await user.click(screen.getByRole("button", { name: "New project" }));
    await user.click(screen.getByRole("button", { name: "Create project" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Enter a project name");
    expect(screen.getByLabelText("Name")).toBeInvalid();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("keeps the dialog and what was typed when saving fails", async () => {
    const user = userEvent.setup();
    fetchMock.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    render(<ProjectDashboard projects={[]} view="active" />);
    await user.click(screen.getByRole("button", { name: "New project" }));
    await user.type(screen.getByLabelText("Name"), "Beach day{Enter}");
    expect(await screen.findByRole("alert")).toHaveTextContent("Can’t reach Breeldget");
    expect(screen.getByLabelText("Name")).toHaveValue("Beach day");
    expect(screen.getByRole("button", { name: "Create project" })).toBeEnabled();
  });

  it("closes with Escape and returns focus to the button", async () => {
    const user = userEvent.setup();
    render(<ProjectDashboard projects={[]} view="active" />);
    await user.click(screen.getByRole("button", { name: "New project" }));
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole("button", { name: "New project" })).toHaveFocus());
  });
});

describe("the project list", () => {
  it("deletes only after the exact name is typed", async () => {
    const user = userEvent.setup();
    const project = makeProject();
    reply({ filesRemoved: true });
    render(<ProjectDashboard projects={[project]} view="active" />);
    await user.click(screen.getByRole("button", { name: "Actions for Beach day" }));
    await user.click(await screen.findByRole("menuitem", { name: "Delete…" }));

    const dialog = await screen.findByRole("dialog");
    const confirm = within(dialog).getByRole("button", { name: "Delete project" });
    const input = within(dialog).getByLabelText("Type the project name to confirm");
    expect(confirm).toBeDisabled();
    await user.type(input, "beach day{Enter}");
    expect(confirm).toBeDisabled();
    expect(fetchMock).not.toHaveBeenCalled();
    await user.clear(input);
    await user.type(input, "Beach day");
    await user.click(confirm);

    expect(await screen.findByRole("status")).toHaveTextContent("Deleted “Beach day”.");
    expect(fetchMock).toHaveBeenCalledWith(
      `/api/projects/${project.id}`,
      expect.objectContaining({ method: "DELETE" }),
    );
    expect(router.refresh).toHaveBeenCalled();
  });

  it("filters by name and says when nothing matches", async () => {
    const user = userEvent.setup();
    const other = makeProject({ id: crypto.randomUUID(), name: "City walk" });
    render(<ProjectDashboard projects={[makeProject(), other]} view="active" />);
    const search = screen.getByRole("searchbox", { name: "Search projects" });
    await user.type(search, "CITY");
    expect(screen.getAllByRole("listitem")).toHaveLength(1);
    await user.type(search, "zzz");
    expect(screen.getByText("No projects match “CITYzzz”.")).toBeInTheDocument();
  });
});
