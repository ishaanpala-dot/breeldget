import { controlClass, Field } from "@/components/shared/Field";
import { CANVAS_PRESETS, describeCanvas, PLATFORM_LABELS } from "@/features/projects/format";
import {
  FRAME_RATES,
  frameRateSchema,
  type Platform,
  PLATFORMS,
  type ProjectSettings,
} from "@/features/projects/schema";

const canvasKey = ({ width, height }: { width: number; height: number }) => `${width}x${height}`;

export function ProjectSettingsFields({
  settings,
  onChange,
}: {
  settings: ProjectSettings;
  onChange: (change: Partial<ProjectSettings>) => void;
}) {
  const current = { width: settings.width, height: settings.height };
  const isPreset = CANVAS_PRESETS.some((preset) => canvasKey(preset) === canvasKey(current));
  const canvases = isPreset ? CANVAS_PRESETS : [current, ...CANVAS_PRESETS];

  return (
    <div className="grid gap-4">
      <Field label="Platform">
        {(props) => (
          <select
            {...props}
            className={controlClass}
            value={settings.platform}
            onChange={(event) => onChange({ platform: event.target.value as Platform })}
          >
            {PLATFORMS.map((platform) => (
              <option key={platform} value={platform}>
                {PLATFORM_LABELS[platform]}
              </option>
            ))}
          </select>
        )}
      </Field>
      <Field label="Canvas">
        {(props) => (
          <select
            {...props}
            className={controlClass}
            value={canvasKey(current)}
            onChange={(event) => {
              const canvas = canvases.find((item) => canvasKey(item) === event.target.value);
              if (canvas) onChange({ width: canvas.width, height: canvas.height });
            }}
          >
            {canvases.map((canvas) => (
              <option key={canvasKey(canvas)} value={canvasKey(canvas)}>
                {describeCanvas(canvas)}
              </option>
            ))}
          </select>
        )}
      </Field>
      <Field label="Frame rate">
        {(props) => (
          <select
            {...props}
            className={controlClass}
            value={settings.frameRate}
            onChange={(event) =>
              onChange({ frameRate: frameRateSchema.parse(Number(event.target.value)) })
            }
          >
            {FRAME_RATES.map((rate) => (
              <option key={rate} value={rate}>
                {rate} fps
              </option>
            ))}
          </select>
        )}
      </Field>
    </div>
  );
}
