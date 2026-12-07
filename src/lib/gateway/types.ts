export type GatewayType = "WAHA";

export interface GatewayConfig {
  gatewayType?: GatewayType;
  sessionId?: string;
  userId?: string;
}

export interface GatewayStatusResult {
  isConnected: boolean;
  status: "CONNECTED" | "SCAN_QR" | "STARTING" | "STOPPED" | "FAILED" | "DISCONNECTED";
  phone?: string;
  pushName?: string;
  raw?: any;
}

export interface GatewayQrResult {
  qr: string | null;
  raw?: string;
}

export interface SendResult {
  success: boolean;
  messageId?: string;
  error?: string;
}

export interface GatewayImageFile {
  mimetype: string;
  filename: string;
  /** base64 without data: prefix */
  data: string;
}

export interface NumberCheckResult {
  /** false when the engine/server cannot check; callers should then just send. */
  supported: boolean;
  exists: boolean;
  chatId?: string;
}

export interface IGatewayAdapter {
  type: GatewayType;
  getStatus(config: GatewayConfig): Promise<GatewayStatusResult>;
  getQr(config: GatewayConfig): Promise<GatewayQrResult | null>;
  sendText(to: string, text: string, config: GatewayConfig, opts?: { lidFallback?: boolean }): Promise<SendResult>;
  sendImage?(to: string, file: GatewayImageFile, caption: string, config: GatewayConfig): Promise<SendResult>;
  checkNumberExists?(phone: string, config: GatewayConfig): Promise<NumberCheckResult>;
  sendSeen?(to: string, messageId?: string, config?: GatewayConfig): Promise<void>;
  startTyping?(to: string, config?: GatewayConfig): Promise<void>;
  stopTyping?(to: string, config?: GatewayConfig): Promise<void>;
  logout(config: GatewayConfig): Promise<{ success: boolean; error?: string }>;
  restart?(config: GatewayConfig): Promise<{ success: boolean; error?: string }>;
}

