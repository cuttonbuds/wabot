// Runs once per server start (Next.js instrumentation hook).
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  // Never run the blast loop while `next build` prerenders pages.
  if (process.env.NEXT_PHASE === "phase-production-build") return;

  const flag = process.env.BLAST_WORKER_ENABLED;
  if (flag === "false") return;
  // Off by default outside production: a dev machine pointed at the shared DB
  // must not start sending real campaigns. Opt in with BLAST_WORKER_ENABLED=true.
  if (process.env.NODE_ENV !== "production" && flag !== "true") return;

  const { startBlastWorker } = await import("@/lib/blast/worker");
  startBlastWorker();
}
