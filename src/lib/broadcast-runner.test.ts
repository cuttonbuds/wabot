import { describe, expect, it, vi } from "vitest";

vi.mock("./gateway", () => ({ gatewayGetStatus: vi.fn(), gatewaySendText: vi.fn() }));
vi.mock("./broadcast", () => ({ recordBroadcastLog: vi.fn(), updateBroadcastCampaign: vi.fn() }));

import {
  DISCONNECTED_SKIP_ERROR,
  finalStatusFor,
  runGroupBroadcast,
  type GroupBroadcastJob,
  type RunnerDeps,
} from "./broadcast-runner";

const job = (n: number): GroupBroadcastJob => ({
  campaignId: 7,
  userId: "u1",
  sessionId: "s1",
  message: "halo",
  groups: Array.from({ length: n }, (_, i) => ({ jid: `g${i}@g.us`, name: `Grup ${i}` })),
  delaySeconds: 3,
});

function fakeDeps(over: Partial<RunnerDeps> = {}) {
  const deps = {
    sendText: vi.fn(async () => ({ success: true })),
    isConnected: vi.fn(async () => true as boolean | null),
    recordLog: vi.fn(async () => {}),
    updateCampaign: vi.fn(async () => {}),
    sleep: vi.fn(async () => {}),
    ...over,
  };
  return deps;
}

describe("finalStatusFor", () => {
  it("maps counts to a final status", () => {
    expect(finalStatusFor(3, 0)).toBe("COMPLETED");
    expect(finalStatusFor(2, 1)).toBe("PARTIAL");
    expect(finalStatusFor(0, 3)).toBe("FAILED");
  });
});

describe("runGroupBroadcast", () => {
  it("sends to every group, sleeps between them and records progress", async () => {
    const deps = fakeDeps();
    const r = await runGroupBroadcast(job(3), deps);

    expect(r).toEqual({ status: "COMPLETED", successCount: 3, failedCount: 0 });
    expect(deps.sendText).toHaveBeenCalledTimes(3);
    expect(deps.sleep).toHaveBeenCalledTimes(2);
    expect(deps.sleep).toHaveBeenCalledWith(3000);
    expect(deps.recordLog).toHaveBeenCalledTimes(3);
    expect(deps.updateCampaign).toHaveBeenCalledWith(7, { status: "SENDING", successCount: 2, failedCount: 0 });
    expect(deps.updateCampaign).toHaveBeenLastCalledWith(7, {
      status: "COMPLETED",
      successCount: 3,
      failedCount: 0,
    });
  });

  it("keeps going after a failure while the session is still connected", async () => {
    const deps = fakeDeps({
      sendText: vi
        .fn()
        .mockResolvedValueOnce({ success: false, error: "Timeout" })
        .mockRejectedValueOnce(new Error("socket hang up"))
        .mockResolvedValue({ success: true }),
    });
    const r = await runGroupBroadcast(job(4), deps);

    expect(r).toEqual({ status: "PARTIAL", successCount: 2, failedCount: 2 });
    expect(deps.recordLog).toHaveBeenCalledWith(
      expect.objectContaining({ groupJid: "g1@g.us", status: "FAILED", errorMessage: "socket hang up" })
    );
  });

  it("treats an unknown session status as connected", async () => {
    const deps = fakeDeps({
      sendText: vi.fn().mockResolvedValueOnce({ success: false }).mockResolvedValue({ success: true }),
      isConnected: vi.fn(async () => null),
    });
    const r = await runGroupBroadcast(job(3), deps);
    expect(r).toEqual({ status: "PARTIAL", successCount: 2, failedCount: 1 });
    expect(deps.sendText).toHaveBeenCalledTimes(3);
  });

  it("stops and marks the rest as not sent when the session is logged out", async () => {
    const deps = fakeDeps({
      sendText: vi.fn().mockResolvedValueOnce({ success: true }).mockResolvedValue({ success: false }),
      isConnected: vi.fn(async () => false),
    });
    const r = await runGroupBroadcast(job(5), deps);

    expect(r).toEqual({ status: "PARTIAL", successCount: 1, failedCount: 4 });
    expect(deps.sendText).toHaveBeenCalledTimes(2);
    const skipped = (deps.recordLog as ReturnType<typeof vi.fn>).mock.calls.filter(
      ([log]) => (log as { errorMessage?: string }).errorMessage === DISCONNECTED_SKIP_ERROR
    );
    expect(skipped.map(([log]) => (log as { groupJid: string }).groupJid)).toEqual(["g2@g.us", "g3@g.us", "g4@g.us"]);
  });

  it("never leaves the campaign in SENDING when the database fails mid-run", async () => {
    const deps = fakeDeps({
      recordLog: vi.fn().mockResolvedValueOnce(undefined).mockRejectedValue(new Error("db down")),
    });
    const r = await runGroupBroadcast(job(4), deps);

    expect(r).toEqual({ status: "PARTIAL", successCount: 2, failedCount: 2 });
    expect(deps.updateCampaign).toHaveBeenLastCalledWith(7, {
      status: "PARTIAL",
      successCount: 2,
      failedCount: 2,
    });
  });
});
