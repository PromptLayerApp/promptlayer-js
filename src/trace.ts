import { classifyError } from "./errors.js";
import type {
  Metadata,
  TelemetryClient,
  TimeRequestOptions,
  TraceOptions,
  TraceRequestInput,
  TrackRequestInput,
  TrackResult,
} from "./types.js";
import { mergeMetadata } from "./utils.js";

export class Trace {
  readonly traceId: string;
  readonly workflow: string;

  private readonly client: TelemetryClient;
  private readonly feature: string;
  private readonly metadata?: Metadata;
  private lastAiRequestId?: number;
  private ended = false;

  constructor(client: TelemetryClient, options: TraceOptions, traceId: string) {
    this.client = client;
    this.traceId = traceId;
    this.workflow = options.workflow;
    this.feature = options.feature ?? options.workflow;
    this.metadata = options.metadata;
  }

  async request(input: TraceRequestInput): Promise<TrackResult> {
    this.assertActive();

    const payload: TrackRequestInput = {
      ...input,
      traceId: this.traceId,
      span: input.span,
      feature: input.feature ?? this.feature,
      metadata: mergeMetadata(this.metadata, input.metadata, {
        workflow: this.workflow,
      }),
    };

    if (this.lastAiRequestId !== undefined) {
      payload.parentRequestId = this.lastAiRequestId;
    }

    const result = await this.client.trackRequest(payload);

    if (result.aiRequestId !== undefined) {
      this.lastAiRequestId = result.aiRequestId;
    }

    return result;
  }

  async timeRequest<T>(
    input: Omit<TraceRequestInput, "latencyMs" | "status" | "inputTokens" | "outputTokens" | "totalTokens" | "requestId">,
    fn: () => Promise<T>,
    options: TimeRequestOptions<T> = {},
  ): Promise<T> {
    this.assertActive();

    const startedAt = Date.now();

    try {
      const result = await fn();
      const usage = options.extractUsage?.(result) ?? {};

      await this.request({
        ...input,
        ...usage,
        latencyMs: Date.now() - startedAt,
        status: "success",
        metadata: mergeMetadata(input.metadata, options.metadata),
      });

      return result;
    } catch (error) {
      const classified = classifyError(error);
      const mapped = options.onError?.(error);

      await this.request({
        ...input,
        latencyMs: Date.now() - startedAt,
        status: mapped?.status ?? "failed",
        errorType: mapped?.errorType ?? classified.errorType,
        errorMessage: mapped?.errorMessage ?? classified.errorMessage,
        metadata: mergeMetadata(input.metadata, options.metadata),
      });

      throw error;
    }
  }

  async end(): Promise<void> {
    if (this.ended) {
      return;
    }

    this.ended = true;
    await this.client.flush();
  }

  private assertActive(): void {
    if (this.ended) {
      throw new Error("Trace has already ended. Create a new trace to continue tracking.");
    }
  }
}
