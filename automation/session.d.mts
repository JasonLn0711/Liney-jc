export interface Arrival {
  readonly seq: number;
  readonly type: "message.arrived";
}
export interface SessionOptions {
  signal: AbortSignal;
  dir?: string;
  /** Show only in a trusted, local interface. Never send the code to a model. */
  onPair(code: string): void | Promise<void>;
  onProgress?(status: { stage: string; processed: number }): void;
}
export declare function watch(
  options: SessionOptions & {
    /** Return only after the whole batch has been handled. */
    onBatch(events: readonly Arrival[]): Promise<void>;
  },
): Promise<{ reason: "ended"; processed: number }>;
export declare function receiveImage(options: SessionOptions): Promise<{
  mime: "image/png";
  width: number;
  height: number;
  bytes: Uint8Array;
}>;
export declare class SessionError extends Error {
  readonly code:
    | "INVALID_INPUT"
    | "LOCAL_SETUP"
    | "NOT_CONNECTED"
    | "UNAVAILABLE"
    | "OUTCOME_UNKNOWN"
    | "CANCELLED"
    | "GAP"
    | "ENDED"
    | "BUSY"
    | "RATE_LIMITED";
  readonly stage: string;
  readonly retryable: boolean;
  readonly partial: boolean;
  constructor(code: SessionError["code"], stage: string, partial?: boolean);
}
