/**
 * WAHA session status → the app's WaSession.status.
 *
 * WAHA reports STOPPED | STARTING | SCAN_QR_CODE | WORKING | FAILED. FAILED is
 * what WAHA sets when the QR expired after too many unscanned refreshes or the
 * engine crashed; it has no valid QR, and only a restart brings it back.
 */
export type AppSessionStatus =
  | "CONNECTED"
  | "SCAN_QR"
  | "STARTING"
  | "DISCONNECTED"
  | "FAILED";

export function mapWahaStatus(wahaStatus: string | null | undefined): AppSessionStatus | null {
  switch (wahaStatus) {
    case "WORKING":
      return "CONNECTED";
    case "SCAN_QR_CODE":
    case "SCAN_QR":
      return "SCAN_QR";
    case "STARTING":
      return "STARTING";
    case "STOPPED":
      return "DISCONNECTED";
    case "FAILED":
      return "FAILED";
    default:
      return null;
  }
}

/** WAHA statuses after which a start/restart/stop has finished changing state. */
export function isSettledWahaStatus(wahaStatus: string | null | undefined): boolean {
  return wahaStatus !== "STARTING" && mapWahaStatus(wahaStatus) !== null;
}
