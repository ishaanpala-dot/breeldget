export type AppErrorCode =
  "invalid_input" | "not_found" | "conflict" | "too_large" | "unsupported" | "unavailable";

/** An expected failure whose message is safe and useful to show to the user. */
export class AppError extends Error {
  constructor(
    readonly code: AppErrorCode,
    message: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = "AppError";
  }
}
