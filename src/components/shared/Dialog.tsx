"use client";

import { Dialog as RadixDialog } from "radix-ui";
import type { ReactNode } from "react";

/** Mount it to open it. Focus is trapped inside, and Escape or a click outside closes it. */
export function Dialog({
  title,
  description,
  busy = false,
  onClose,
  onRestoreFocus,
  children,
}: {
  title: string;
  description?: ReactNode;
  /** While true the dialog can't be dismissed, so its result is never missed. */
  busy?: boolean;
  onClose: () => void;
  onRestoreFocus?: () => void;
  children: ReactNode;
}) {
  return (
    <RadixDialog.Root open onOpenChange={(open) => !open && !busy && onClose()}>
      <RadixDialog.Portal>
        <RadixDialog.Overlay className="fixed inset-0 z-40 bg-black/60" />
        <RadixDialog.Content
          {...(description ? {} : { "aria-describedby": undefined })}
          onCloseAutoFocus={(event) => {
            if (!onRestoreFocus) return;
            event.preventDefault();
            onRestoreFocus();
          }}
          className="border-line bg-panel fixed top-1/2 left-1/2 z-50 max-h-[calc(100dvh-2rem)] w-[calc(100vw-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-lg border p-5 shadow-2xl"
        >
          <RadixDialog.Title className="text-base font-semibold break-words">
            {title}
          </RadixDialog.Title>
          {description && (
            <RadixDialog.Description asChild>
              <div className="text-ink-soft mt-2 break-words">{description}</div>
            </RadixDialog.Description>
          )}
          <div className="mt-4">{children}</div>
        </RadixDialog.Content>
      </RadixDialog.Portal>
    </RadixDialog.Root>
  );
}
