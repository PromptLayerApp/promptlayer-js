import { randomBytes } from "node:crypto";
import type { IngestPayload, Metadata, TrackRequestInput } from "./types.js";

const DEFAULT_BASE_URL = "https://promptlayer.app";

export function resolveBaseUrl(baseUrl?: string): string {
  return (baseUrl ?? DEFAULT_BASE_URL).replace(/\/+$/, "");
}

export function generateId(prefix: string): string {
  return `${prefix}_${randomBytes(9).toString("hex")}`;
}

export function mergeMetadata(
  ...sources: Array<Metadata | undefined>
): Metadata | undefined {
  const merged: Metadata = {};

  for (const source of sources) {
    if (!source) {
      continue;
    }

    for (const [key, value] of Object.entries(source)) {
      if (value !== undefined) {
        merged[key] = value;
      }
    }
  }

  return Object.keys(merged).length > 0 ? merged : undefined;
}

export function toIngestPayload(input: TrackRequestInput): IngestPayload {
  const payload: IngestPayload = {
    provider: input.provider,
    model: input.model,
    status: input.status,
  };

  if (input.feature !== undefined) {
    payload.feature = input.feature;
  }

  if (input.promptVersion !== undefined) {
    payload.prompt_version = input.promptVersion;
  }

  if (input.requestId !== undefined) {
    payload.request_id = input.requestId;
  }

  if (input.traceId !== undefined) {
    payload.trace_id = input.traceId;
  }

  if (input.span !== undefined) {
    payload.step_name = input.span;
  }

  if (input.parentRequestId !== undefined) {
    payload.parent_request_id = input.parentRequestId;
  }

  if (input.inputTokens !== undefined) {
    payload.input_tokens = input.inputTokens;
  }

  if (input.outputTokens !== undefined) {
    payload.output_tokens = input.outputTokens;
  }

  if (input.totalTokens !== undefined) {
    payload.total_tokens = input.totalTokens;
  }

  if (input.latencyMs !== undefined) {
    payload.latency_ms = input.latencyMs;
  }

  if (input.errorType !== undefined) {
    payload.error_type = input.errorType;
  }

  if (input.errorMessage !== undefined) {
    payload.error_message = input.errorMessage;
  }

  if (input.metadata !== undefined) {
    payload.metadata = input.metadata;
  }

  return payload;
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}
