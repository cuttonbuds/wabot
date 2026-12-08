// WhatsApp session status → dot color + Indonesian label. Shared by the user
// sidebar and the admin users page (no client-only imports here).
export const STATUS_STYLE: Record<string, { dot: string; label: string }> = {
  CONNECTED: { dot: "bg-emerald-500", label: "WhatsApp terhubung" },
  SCAN_QR: { dot: "bg-amber-500", label: "Perlu scan QR" },
  STARTING: { dot: "bg-amber-500", label: "Sesi sedang dimulai" },
  DISCONNECTED: { dot: "bg-rose-500", label: "WhatsApp terputus" },
  FAILED: { dot: "bg-rose-500", label: "Sesi gagal, perlu restart" },
};
