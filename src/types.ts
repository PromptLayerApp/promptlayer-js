export type RequestStatus = "success" | "failed";

export type IngestionErrorType =
  | "provider_error"
  | "timeout"
  | "auth_error"
  | "invalid_response"
  | "validation_error";

export type MetadataValue =
  | string
  | number
  | boolean
  | null
  | MetadataValue[]
  | { [key: string]: MetadataValue };

export type Metadata = Record<string, MetadataValue>;

export type PromptLayerFailureMode = "swallow" | "throw";

export type PromptLayerApiErrorKind =
  | "auth"
  | "validation"
  | "rate_limit"
  | "quota"
  | "payload"
  | "server"
  | "network"
  | "timeout"
  | "unknown";

export interface PromptLayerApiErrorInfo {
  kind: PromptLayerApiErrorKind;
  statusCode: number;
  code?: string;
  message: string;
  retryable: boolean;
  retryAfterMs?: number;
  details?: Record<string, unknown>;
  validationErrors?: Record<string, string[]>;
}

export interface PromptLayerConfig {
  apiKey: string;
  projectId: string;
  baseUrl?: string;
  enabled?: boolean;
  debug?: boolean;
  timeoutMs?: number;
  /** Max retries for transient failures (429 rate limit, 5xx). Default 0. */
  maxRetries?: number;
  failureMode?: PromptLayerFailureMode;
}

export interface TrackRequestInput {
  provider: string;
  model: string;
  feature?: string;
  promptVersion?: string;
  requestId?: string;
  traceId?: string;
  span?: string;
  parentRequestId?: number;
  inputTokens?: number;
  outputTokens?: number;
  totalTokens?: number;
  latencyMs?: number;
  status: RequestStatus;
  errorType?: IngestionErrorType;
  errorMessage?: string;
  metadata?: Metadata;
}

export interface TraceOptions {
  workflow: string;
  feature?: string;
  traceId?: string;
  metadata?: Metadata;
}

export interface TraceRequestInput {
  span: string;
  provider: string;
  model: string;
  feature?: string;
  promptVersion?: string;
  requestId?: string;
  inputTokens?: number;
  outputTokens?: number;
  totalTokens?: number;
  latencyMs?: number;
  status: RequestStatus;
  errorType?: IngestionErrorType;
  errorMessage?: string;
  metadata?: Metadata;
}

export interface TimeRequestOptions<T> {
  extractUsage?: (result: T) => Partial<Pick<TrackRequestInput, "inputTokens" | "outputTokens" | "totalTokens" | "requestId">>;
  metadata?: Metadata;
  onError?: (error: unknown) => {
    errorType?: IngestionErrorType;
    errorMessage?: string;
    status?: RequestStatus;
  };
}

export interface IngestPayload {
  provider: string;
  model: string;
  feature?: string | null;
  prompt_version?: string | null;
  request_id?: string | null;
  trace_id?: string | null;
  parent_request_id?: number | null;
  step_name?: string | null;
  input_tokens?: number | null;
  output_tokens?: number | null;
  total_tokens?: number | null;
  latency_ms?: number | null;
  status: RequestStatus;
  error_type?: IngestionErrorType | null;
  error_message?: string | null;
  metadata?: Metadata;
}

export interface IngestResponse {
  success: boolean;
  duplicate: boolean;
  request_id: string | null;
  ai_request_id: number;
  estimated_cost: number | null;
  pricing_missing: boolean;
  warnings: string[];
}

export interface TrackResult {
  ok: boolean;
  skipped: boolean;
  duplicate?: boolean;
  requestId?: string;
  aiRequestId?: number;
  warnings?: string[];
  statusCode?: number;
  apiError?: PromptLayerApiErrorInfo;
}

export interface TelemetryClient {
  trackRequest(input: TrackRequestInput): Promise<TrackResult>;
  flush(): Promise<void>;
}
