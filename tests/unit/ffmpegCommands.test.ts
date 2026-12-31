import { describe, expect, it } from "vitest";
import { formatBytes, formatDuration } from "@/features/media/format";
import {
  fitShortSide,
  getProxyFrameRate,
  parseProgress,
  probeArgs,
  thumbnailArgs,
  videoProxyArgs,
  type VisualInput,
} from "@/lib/ffmpeg/commands";
import { parseProbe } from "@/lib/ffmpeg/parseProbe";
import { parseRange } from "@/server/fileResponse";

const visual = (overrides: Partial<VisualInput> = {}): VisualInput => ({
  width: 1080,
  height: 1920,
  durationMs: 10_000,
  fps: 30,
  variableFrameRate: false,
  hdr: false,
  ...overrides,
});

describe("FFmpeg arguments", () => {
  it("passes file names as single arguments, whatever they contain", () => {
    const awkward = "C:/a b/$(calc) & 'x'.mp4";
    for (const args of [
      probeArgs(awkward),
      videoProxyArgs(awkward, "out", visual()),
      thumbnailArgs(awkward, "out", visual()),
    ]) {
      expect(args.filter((arg) => arg.includes("calc"))).toEqual([awkward]);
      expect(args[args.indexOf("-protocol_whitelist") + 1]).toBe("file");
      expect(args[args.indexOf("-format_whitelist") + 1]).not.toMatch(/hls|concat/);
    }
  });

  it("limits the frame rate and steadies a varying one", () => {
    expect(getProxyFrameRate(visual({ fps: 60 }))).toBe(30);
    expect(getProxyFrameRate(visual({ fps: 24 }))).toBe(24);
    expect(getProxyFrameRate(visual({ fps: 24, variableFrameRate: true }))).toBe(30);
    expect(getProxyFrameRate(visual({ fps: null }))).toBe(30);
  });

  it("converts HDR only when the source is HDR", () => {
    expect(videoProxyArgs("in", "out", visual({ hdr: true })).join(" ")).toContain("tonemap");
    expect(videoProxyArgs("in", "out", visual()).join(" ")).not.toContain("tonemap");
  });

  it("shrinks to even sizes and never enlarges", () => {
    expect(fitShortSide({ width: 2160, height: 3840 }, 720)).toEqual({ width: 720, height: 1280 });
    expect(fitShortSide({ width: 101, height: 57 }, 720)).toEqual({ width: 102, height: 58 });
  });

  it("reads the latest progress", () => {
    expect(parseProgress("out_time_us=1000000\nout_time_us=2500000\n", 10_000)).toBe(0.25);
    expect(parseProgress("out_time_us=99000000\n", 10_000)).toBe(1);
    expect(parseProgress("out_time_us=N/A\n", 10_000)).toBeNull();
  });
});

describe("parseProbe", () => {
  const probe = (stream: object, format: object = {}) =>
    parseProbe(
      JSON.stringify({
        format: { format_name: "mov,mp4,m4a,3gp,3g2,mj2", duration: "2.0", ...format },
        streams: [{ codec_type: "video", codec_name: "h264", width: 640, height: 360, ...stream }],
      }),
    );

  it("spots a varying frame rate", () => {
    const varying = probe({ avg_frame_rate: "24300/1000", r_frame_rate: "30/1" });
    expect(varying.metadata.variableFrameRate).toBe(true);
    const steady = probe({ avg_frame_rate: "30000/1001", r_frame_rate: "30000/1001" });
    expect(steady).toMatchObject({ fps: 29.97, metadata: { variableFrameRate: false } });
  });

  it.each([-90, 90, 270])("swaps width and height when turned %i degrees", (rotation) => {
    expect(probe({ side_data_list: [{ rotation }] })).toMatchObject({ width: 360, height: 640 });
  });

  it("explains what it can't use", () => {
    expect(() => probe({}, { tags: { major_brand: "heic" } })).toThrow(/JPEG/);
    expect(() => probe({}, { duration: "N/A" })).toThrow(/length/);
    expect(() => probe({ codec_type: "data" })).toThrow(/no video, audio or picture/);
  });
});

describe("parseRange", () => {
  it.each([
    ["bytes=0-99", { start: 0, end: 99 }],
    ["bytes=500-", { start: 500, end: 999 }],
    ["bytes=-100", { start: 900, end: 999 }],
    ["bytes=0-99999", { start: 0, end: 999 }],
    ["bytes=1000-", "invalid"],
    ["bytes=9-5", "invalid"],
    ["bytes=-", null],
    ["bytes=0-1,5-6", null],
    [null, null],
  ])("reads %s", (header, expected) => {
    expect(parseRange(header, 1000)).toEqual(expected);
  });
});

describe("labels", () => {
  it("formats lengths and sizes", () => {
    expect(formatDuration(7_900)).toBe("0:07");
    expect(formatDuration(3_723_000)).toBe("1:02:03");
    expect(formatBytes(10)).toBe("1 KB");
    expect(formatBytes(2 * 1024 ** 3)).toBe("2.00 GB");
  });
});
