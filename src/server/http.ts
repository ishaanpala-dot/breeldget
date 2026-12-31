import "server-only";
import { NextResponse } from "next/server";
import { z } from "zod";
import { AppError, type AppErrorCode } from "./errors";

const STATUS: Record<AppErrorCode, number> = {
  invalid_input: 400,
  not_found: 404,
  conflict: 409,
  too_large: 413,
  unsupported: 415,
  unavailable: 503,
};

/** Reads and validates a JSON request body. */
export async function readJson<T extends z.ZodType>(
  request: Request,
  schema: T,
): Promise<z.infer<T>> {
  let body: unknown;
  try {
    body = await request.json();
  } catch (error) {
    throw new AppError("invalid_input", "The request wasn’t valid JSON.", { cause: error });
  }
  const result = schema.safeParse(body);
  if (!result.success) {
    const messages = result.error.issues.map((issue) => issue.message);
    throw new AppError("invalid_input", [...new Set(messages)].join(". "));
  }
  return result.data;
}

/** Runs a route handler and turns failures into one consistent JSON shape. */
export async function respond(handler: () => Promise<Response>): Promise<Response> {
  try {
    return await handler();
  } catch (error) {
    if (error instanceof AppError) {
      const { code, message } = error;
      return NextResponse.json({ error: { code, message } }, { status: STATUS[code] });
    }
    console.error(error);
    const message = "Something went wrong in Breeldget. The terminal window shows the details.";
    return NextResponse.json({ error: { code: "internal", message } }, { status: 500 });
  }
}
