import { classifyApiResponse, type PromptLayerApiErrorBody } from "./api-errors.js";
import { Trace } from "./trace.js";
import { PromptLayerConfigError } from "./errors.js";
import type {
  IngestPayload,
  IngestResponse,
  PromptLayerApiErrorInfo,
  PromptLayerConfig,
  TraceOptions,
  TrackRequestInput,
  TrackResult,
} from "./types.js";
import { generateId, mergeMetadata, resolveBaseUrl, sleep, toIngestPayload } from "./utils.js";

type PendingSend = Promise<TrackResult>;

export class PromptLayer {
  private readonly config: Required<
    Pick<PromptLayerConfig, "apiKey" | "projectId">
  > &
    Pick<
      PromptLayerConfig,
      "baseUrl" | "enabled" | "debug" | "timeoutMs" | "maxRetries" | "failureMode"
    >;

  private readonly ingestUrl: string;
  private readonly pending: Set<PendingSend> = new Set();
  private telemetryDisabled = false;

  constructor(config: PromptLayerConfig) {
    if (!config.apiKey?.trim()) {
      throw new PromptLayerConfigError("PromptLayer apiKey is required.");
    }

    if (!config.projectId?.trim()) {
      throw new PromptLayerConfigError("PromptLayer projectId is required.");
    }

    this.config = {
      apiKey: config.apiKey.trim(),
      projectId: config.projectId.trim(),
      baseUrl: resolveBaseUrl(config.baseUrl),
      enabled: config.enabled ?? true,
      debug: config.debug ?? false,
      timeoutMs: config.timeoutMs ?? 3000,
      maxRetries: config.maxRetries ?? 0,
      failureMode: config.failureMode ?? "swallow",
    };

    this.ingestUrl = `${this.config.baseUrl}/api/v1/requests`;
  }

  trace(options: TraceOptions): Trace {
    const traceId = options.traceId ?? generateId("trace");

    return new Trace(this, options, traceId);
  }

  async withTrace<T>(
    options: TraceOptions,
    fn: (trace: Trace) => Promise<T>,
  ): Promise<T> {
    const trace = this.trace(options);

    try {
      return await fn(trace);
    } finally {
      await trace.end();
    }
  }

  async trackRequest(input: TrackRequestInput): Promise<TrackResult> {
    const payload = this.buildPayload(input);
    return this.enqueueSend(payload);
  }

  async flush(): Promise<void> {
    if (this.pending.size === 0) {
      return;
    }

    await Promise.allSettled([...this.pending]);
  }

  private buildPayload(input: TrackRequestInput): IngestPayload {
    const requestId =
      input.requestId?.trim() || generateId("req");

    const metadata = mergeMetadata(
      {
        project_id: this.config.projectId,
      },
      input.metadata,
    );

    return toIngestPayload({
      ...input,
      requestId,
      metadata,
    });
  }

  private enqueueSend(payload: IngestPayload): PendingSend {
    if (!this.config.enabled || this.telemetryDisabled) {
      const skipped: TrackResult = { ok: true, skipped: true };
      return Promise.resolve(skipped);
    }

    const send = this.sendWithRetries(payload)
      .catch((error: unknown) => {
        this.logDebug("PromptLayer telemetry send failed.", {
          error: error instanceof Error ? error.message : String(error),
          requestId: payload.request_id,
        });

        if (this.config.failureMode === "throw" && error instanceof PromptLayerTelemetryError) {
          throw error;
        }

        return {
          ok: false,
          skipped: false,
          apiError: error instanceof PromptLayerTelemetryError ? error.apiError : undefined,
        } satisfies TrackResult;
      })
      .finally(() => {
        this.pending.delete(send);
      });

    this.pending.add(send);
    return send;
  }

  private async sendWithRetries(payload: IngestPayload): Promise<TrackResult> {
    const maxAttempts = 1 + (this.config.maxRetries ?? 0);
    let lastResult: TrackResult = { ok: false, skipped: false };

    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      lastResult = await this.send(payload, attempt);

      if (lastResult.ok || !lastResult.apiError?.retryable) {
        return lastResult;
      }

      if (attempt < maxAttempts - 1) {
        const delay = lastResult.apiError.retryAfterMs ?? 500 * 2 ** attempt;
        await sleep(delay);
      }
    }

    return lastResult;
  }

  private async send(payload: IngestPayload, attempt = 0): Promise<TrackResult> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.config.timeoutMs);

    try {
      const response = await fetch(this.ingestUrl, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${this.config.apiKey}`,
          Accept: "application/json",
          "Content-Type": "application/json",
        },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });

      const body = (await response.json().catch(() => ({}))) as Partial<
        IngestResponse & PromptLayerApiErrorBody
      >;

      if (!response.ok) {
        const apiError = classifyApiResponse(
          response.status,
          body,
          response.headers.get("Retry-After"),
        );

        if (apiError.kind === "auth") {
          this.telemetryDisabled = true;
        }

        this.logDebug("PromptLayer API returned a non-success status.", {
          status: response.status,
          attempt,
          apiError,
          body,
        });

        const failure: TrackResult = {
          ok: false,
          skipped: false,
          statusCode: response.status,
          apiError,
        };

        if (this.config.failureMode === "throw") {
          throw new PromptLayerTelemetryError(failure);
        }

        return failure;
      }

      const result: TrackResult = {
        ok: true,
        skipped: false,
        statusCode: response.status,
        duplicate: body.duplicate,
        requestId: body.request_id ?? payload.request_id ?? undefined,
        aiRequestId: body.ai_request_id,
        warnings: body.warnings,
      };

      this.logDebug("PromptLayer telemetry sent.", {
        requestId: result.requestId,
        aiRequestId: result.aiRequestId,
        duplicate: result.duplicate,
      });

      return result;
    } catch (error: unknown) {
      if (error instanceof PromptLayerTelemetryError) {
        throw error;
      }

      const isAbort = error instanceof Error && error.name === "AbortError";
      const apiError: PromptLayerApiErrorInfo = {
        kind: isAbort ? "timeout" : "network",
        statusCode: 0,
        message: isAbort
          ? "PromptLayer telemetry request timed out."
          : "PromptLayer telemetry network error.",
        retryable: true,
      };

      this.logDebug("PromptLayer telemetry request errored.", {
        error: error instanceof Error ? error.message : String(error),
        attempt,
        apiError,
      });

      const failure: TrackResult = {
        ok: false,
        skipped: false,
        apiError,
      };

      if (this.config.failureMode === "throw") {
        throw new PromptLayerTelemetryError(failure);
      }

      return failure;
    } finally {
      clearTimeout(timeout);
    }
  }

  private logDebug(message: string, context: Record<string, unknown> = {}): void {
    if (!this.config.debug) {
      return;
    }

    console.debug(`[PromptLayer] ${message}`, {
      projectId: this.config.projectId,
      ...context,
    });
  }
}

class PromptLayerTelemetryError extends Error {
  constructor(readonly result: TrackResult) {
    super(result.apiError?.message ?? "PromptLayer telemetry failed.");
    this.name = "PromptLayerTelemetryError";
  }

  get apiError(): PromptLayerApiErrorInfo | undefined {
    return this.result.apiError;
  }
}
