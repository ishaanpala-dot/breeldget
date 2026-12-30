import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { mergeChanges, useProjectAutosave } from "@/components/editor/useProjectAutosave";
import { makeProject } from "../helpers/project";

const router = { refresh: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => router }));

const fetchMock = vi.fn<typeof fetch>();
const ok = () => new Response(JSON.stringify({ project: makeProject() }));
const sentBodies = () => fetchMock.mock.calls.map(([, init]) => JSON.parse(String(init?.body)));

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal("fetch", fetchMock);
});

describe("mergeChanges", () => {
  it("keeps both changes and lets the newer value win", () => {
    const older = { name: "A", settings: { frameRate: 24 as const, width: 720 } };
    expect(mergeChanges(older, { settings: { frameRate: 60 } })).toEqual({
      name: "A",
      settings: { frameRate: 60, width: 720 },
    });
  });
});

describe("useProjectAutosave", () => {
  it("sends one request at a time and combines what is waiting", async () => {
    let finishFirst!: (response: Response) => void;
    fetchMock.mockReturnValueOnce(new Promise((resolve) => (finishFirst = resolve)));
    fetchMock.mockImplementation(async () => ok());
    const { result } = renderHook(() => useProjectAutosave(makeProject()));

    act(() => result.current.save({ name: "One" }));
    act(() => result.current.save({ name: "Two" }));
    act(() => result.current.save({ settings: { frameRate: 60 } }));
    expect(result.current.project).toMatchObject({ name: "Two", settings: { frameRate: 60 } });
    expect(result.current.saveState.status).toBe("saving");
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await act(async () => finishFirst(ok()));
    await waitFor(() => expect(result.current.saveState.status).toBe("saved"));
    expect(sentBodies()).toEqual([{ name: "One" }, { name: "Two", settings: { frameRate: 60 } }]);
  });

  it("reports a failed save, keeps the change and can retry it", async () => {
    fetchMock.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    fetchMock.mockImplementation(async () => ok());
    const { result } = renderHook(() => useProjectAutosave(makeProject()));

    act(() => result.current.save({ name: "Sunset" }));
    await waitFor(() => expect(result.current.saveState.status).toBe("error"));
    expect(result.current.project.name).toBe("Sunset");

    await act(() => result.current.retry());
    expect(result.current.saveState.status).toBe("saved");
    expect(sentBodies()).toEqual([{ name: "Sunset" }, { name: "Sunset" }]);
  });
});
