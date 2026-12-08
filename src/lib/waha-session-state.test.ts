import { describe, it, expect } from "vitest";
import { mapWahaStatus, isSettledWahaStatus } from "./waha-session-state";

describe("mapWahaStatus", () => {
  it("maps every WAHA status to an app status", () => {
    expect(mapWahaStatus("WORKING")).toBe("CONNECTED");
    expect(mapWahaStatus("SCAN_QR_CODE")).toBe("SCAN_QR");
    expect(mapWahaStatus("SCAN_QR")).toBe("SCAN_QR");
    expect(mapWahaStatus("STARTING")).toBe("STARTING");
    expect(mapWahaStatus("STOPPED")).toBe("DISCONNECTED");
    expect(mapWahaStatus("FAILED")).toBe("FAILED");
  });

  it("returns null for unknown or missing statuses", () => {
    expect(mapWahaStatus(undefined)).toBeNull();
    expect(mapWahaStatus(null)).toBeNull();
    expect(mapWahaStatus("SOMETHING_NEW")).toBeNull();
  });
});

describe("isSettledWahaStatus", () => {
  it("is false while starting or unknown", () => {
    expect(isSettledWahaStatus("STARTING")).toBe(false);
    expect(isSettledWahaStatus(undefined)).toBe(false);
  });

  it("is true once WAHA reaches a resting state", () => {
    for (const s of ["WORKING", "SCAN_QR_CODE", "STOPPED", "FAILED"]) {
      expect(isSettledWahaStatus(s)).toBe(true);
    }
  });
});
