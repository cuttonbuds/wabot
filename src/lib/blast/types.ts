export const CAMPAIGN_STATUS = {
  RUNNING: "RUNNING",
  PAUSED: "PAUSED",
  AUTO_PAUSED: "AUTO_PAUSED",
  COMPLETED: "COMPLETED",
  CANCELLED: "CANCELLED",
} as const;
export type CampaignStatus = (typeof CAMPAIGN_STATUS)[keyof typeof CAMPAIGN_STATUS];

export const ACTIVE_CAMPAIGN_STATUSES: CampaignStatus[] = ["RUNNING", "PAUSED", "AUTO_PAUSED"];

export const RECIPIENT_STATUS = {
  PENDING: "PENDING",
  SENDING: "SENDING",
  SENT: "SENT",
  FAILED: "FAILED",
} as const;
export type RecipientStatus = (typeof RECIPIENT_STATUS)[keyof typeof RECIPIENT_STATUS];

/** Error with an HTTP status, thrown by blast services and mapped by the routes. */
export class BlastError extends Error {
  constructor(
    public status: number,
    message: string
  ) {
    super(message);
    this.name = "BlastError";
  }
}
