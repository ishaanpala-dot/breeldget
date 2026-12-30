import { z } from "zod";

export const idSchema = z.uuid();
export const timestampSchema = z.iso.datetime();
export const confidenceSchema = z.number().min(0).max(1);

/** Canonical time unit everywhere: whole milliseconds. */
export const msSchema = z.number().int().nonnegative();
export const positiveMsSchema = z.number().int().positive();
