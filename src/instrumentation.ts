// Runs once per server start (Next.js instrumentation hook).
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  // Never run the blast loop while `next build` prerenders pages.
  if (process.env.NEXT_PHASE === "phase-production-build") return;
  if (process.env.BLAST_WORKER_ENABLED === "false") return;

  const { startBlastWorker } = await import("@/lib/blast/worker");
  startBlastWorker();
}
