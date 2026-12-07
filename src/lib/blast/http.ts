import { NextResponse } from "next/server";
import { BlastError } from "./types";

/** Maps BlastError to its status; anything else becomes a 500 without leaking internals. */
export function blastErrorResponse(err: unknown, tag: string) {
  if (err instanceof BlastError) {
    return NextResponse.json({ error: err.message }, { status: err.status });
  }
  console.error(`[${tag}]`, err);
  return NextResponse.json({ error: "Terjadi kesalahan di server." }, { status: 500 });
}

export function parseId(raw: string): number | null {
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? n : null;
}
