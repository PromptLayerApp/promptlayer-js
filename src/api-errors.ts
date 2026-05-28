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

export interface PromptLayerApiErrorBody {
  success?: boolean;
  error?: string | { code?: string; message?: string };
  message?: string;
  details?: Record<string, unknown>;
  errors?: Record<string, string[]>;
}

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

export function extractErrorCode(body: PromptLayerApiErrorBody): string | undefined {
  if (typeof body.error === "string") {
    return body.error;
  }

  if (body.error && typeof body.error === "object") {
    return body.error.code;
  }

  return undefined;
}

export function extractErrorMessage(body: PromptLayerApiErrorBody): string | undefined {
  if (body.error && typeof body.error === "object" && body.error.message) {
    return body.error.message;
  }

  return body.message;
}

export function parseRetryAfterMs(header: string | null): number | undefined {
  if (!header) {
    return undefined;
  }

  const seconds = Number(header);
  if (!Number.isNaN(seconds)) {
    return Math.max(0, seconds * 1000);
  }

  const date = Date.parse(header);
  if (!Number.isNaN(date)) {
    return Math.max(0, date - Date.now());
  }

  return undefined;
}

export function classifyApiResponse(
  statusCode: number,
  body: PromptLayerApiErrorBody,
  retryAfterHeader: string | null,
): PromptLayerApiErrorInfo {
  const code = extractErrorCode(body);
  const message =
    extractErrorMessage(body) ??
    (typeof body.errors === "object"
      ? "Validation failed."
      : "PromptLayer API request failed.");

  const retryAfterMs = parseRetryAfterMs(retryAfterHeader);
  const details = body.details;

  if (
    statusCode === 401 ||
    code === "auth_failed" ||
    code === "api_key_revoked"
  ) {
    return {
      kind: "auth",
      statusCode,
      code,
      message,
      retryable: false,
      details,
    };
  }

  if (
    code === "usage_limit_exceeded" ||
    code === "monthly_request_limit_exceeded" ||
    code === "trace_span_limit_exceeded" ||
    code === "project_limit_exceeded"
  ) {
    return {
      kind: "quota",
      statusCode,
      code,
      message,
      retryable: false,
      details,
    };
  }

  if (statusCode === 429 || code === "rate_limit_exceeded") {
    return {
      kind: "rate_limit",
      statusCode,
      code,
      message,
      retryable: true,
      retryAfterMs: retryAfterMs ?? 60_000,
      details,
    };
  }

  if (
    statusCode === 422 ||
    statusCode === 413 ||
    statusCode === 415 ||
    code === "payload_invalid"
  ) {
    const validationErrors =
      details && typeof details.errors === "object"
        ? (details.errors as Record<string, string[]>)
        : body.errors;

    return {
      kind:
        statusCode === 422 && validationErrors ? "validation" : "payload",
      statusCode,
      code: code ?? "payload_invalid",
      message,
      retryable: false,
      validationErrors,
      details,
    };
  }

  if (statusCode >= 500) {
    return {
      kind: "server",
      statusCode,
      code,
      message,
      retryable: true,
      retryAfterMs,
      details,
    };
  }

  return {
    kind: "unknown",
    statusCode,
    code,
    message,
    retryable: false,
    details,
  };
}
