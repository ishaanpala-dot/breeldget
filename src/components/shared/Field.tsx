import { type ReactNode, useId } from "react";

export const controlClass =
  "h-8 w-full rounded border border-line-strong bg-canvas px-2 text-ink placeholder:text-ink-faint aria-invalid:border-danger";

/** A label, its control and an optional error, tied together for screen readers. */
export function Field({
  label,
  error,
  children,
}: {
  label: ReactNode;
  error?: string | null;
  children: (props: {
    id: string;
    "aria-invalid": boolean;
    "aria-describedby": string | undefined;
  }) => ReactNode;
}) {
  const id = useId();
  const errorId = `${id}-error`;
  return (
    <div className="grid gap-1.5">
      <label htmlFor={id} className="text-ink-soft">
        {label}
      </label>
      {children({
        id,
        "aria-invalid": Boolean(error),
        "aria-describedby": error ? errorId : undefined,
      })}
      {error && (
        <p id={errorId} role="alert" className="text-danger">
          {error}
        </p>
      )}
    </div>
  );
}
