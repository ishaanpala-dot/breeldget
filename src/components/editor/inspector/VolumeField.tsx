import { Field } from "@/components/shared/Field";

export function VolumeField({
  volume,
  disabled,
  onChange,
}: {
  volume: number;
  disabled: boolean;
  onChange: (volume: number) => void;
}) {
  const percent = Math.round(volume * 100);
  return (
    <Field label={`Volume: ${percent}%`}>
      {(props) => (
        <input
          {...props}
          type="range"
          min={0}
          max={100}
          step={5}
          disabled={disabled}
          className="accent-accent w-full"
          value={percent}
          onChange={(event) => onChange(Number(event.target.value) / 100)}
        />
      )}
    </Field>
  );
}
