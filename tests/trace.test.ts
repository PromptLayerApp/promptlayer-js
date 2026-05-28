import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PromptLayer } from "../src/client.js";

const baseConfig = {
  apiKey: "pl_test_key",
  projectId: "project_xxx",
  baseUrl: "https://promptlayer.test",
};

function jsonResponse(body: Record<string, unknown>, status = 201) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  };
}

describe("Trace", () => {
  let aiRequestSequence = 0;

  beforeEach(() => {
    aiRequestSequence = 0;

    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation(async (_url, init) => {
        const body = JSON.parse(String(init?.body));
        aiRequestSequence += 1;

        return jsonResponse({
          success: true,
          duplicate: false,
          request_id: body.request_id,
          ai_request_id: aiRequestSequence,
          estimated_cost: 0.001,
          pricing_missing: false,
          warnings: [],
        });
      }),
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("creates traces with generated or caller-supplied trace ids", () => {
    const client = new PromptLayer({ ...baseConfig, enabled: false });
    const generated = client.trace({ workflow: "support_ticket_workflow" });
    expect(generated.traceId).toMatch(/^trace_[a-f0-9]{18}$/);

    const custom = client.trace({
      workflow: "support_ticket_workflow",
      traceId: "trace_custom_123",
    });
    expect(custom.traceId).toBe("trace_custom_123");
  });

  it("sends trace-linked requests with step names and parent chaining", async () => {
    const client = new PromptLayer(baseConfig);
    const trace = client.trace({
      workflow: "support_ticket_workflow",
      feature: "support_ticket_workflow",
    });

    await trace.request({
      span: "intent_extraction",
      provider: "openai",
      model: "gpt-4o-mini",
      inputTokens: 100,
      outputTokens: 30,
      latencyMs: 1000,
      status: "success",
    });

    await trace.request({
      span: "suggested_reply",
      provider: "anthropic",
      model: "claude-haiku-4-5-20251001",
      inputTokens: 160,
      outputTokens: 180,
      latencyMs: 2200,
      status: "success",
    });

    await trace.end();

    expect(fetch).toHaveBeenCalledTimes(2);

    const first = JSON.parse(String(vi.mocked(fetch).mock.calls[0]![1]?.body));
    const second = JSON.parse(String(vi.mocked(fetch).mock.calls[1]![1]?.body));

    expect(first.trace_id).toBe(trace.traceId);
    expect(first.step_name).toBe("intent_extraction");
    expect(first.parent_request_id).toBeUndefined();
    expect(first.metadata).toMatchObject({
      workflow: "support_ticket_workflow",
    });

    expect(second.trace_id).toBe(trace.traceId);
    expect(second.step_name).toBe("suggested_reply");
    expect(second.parent_request_id).toBe(1);
  });

  it("times wrapped provider calls and records success usage", async () => {
    const client = new PromptLayer(baseConfig);

    const result = await client.withTrace(
      {
        workflow: "support_ticket_workflow",
        feature: "support_ticket_workflow",
      },
      async (trace) =>
        trace.timeRequest(
          {
            span: "suggested_reply",
            provider: "openai",
            model: "gpt-4o-mini",
            promptVersion: "reply_v1",
          },
          async () => ({
            id: "chatcmpl_123",
            usage: { prompt_tokens: 10, completion_tokens: 5 },
          }),
          {
            extractUsage: (response) => ({
              inputTokens: response.usage.prompt_tokens,
              outputTokens: response.usage.completion_tokens,
              requestId: response.id,
            }),
          },
        ),
    );

    expect(result.id).toBe("chatcmpl_123");

    const payload = JSON.parse(String(vi.mocked(fetch).mock.calls[0]![1]?.body));
    expect(payload).toMatchObject({
      step_name: "suggested_reply",
      request_id: "chatcmpl_123",
      input_tokens: 10,
      output_tokens: 5,
      status: "success",
      prompt_version: "reply_v1",
    });
    expect(payload.latency_ms).toBeGreaterThanOrEqual(0);
  });

  it("records failed timed requests without swallowing the original error", async () => {
    const client = new PromptLayer(baseConfig);

    await expect(
      client.withTrace({ workflow: "support_ticket_workflow" }, async (trace) =>
        trace.timeRequest(
          {
            span: "suggested_reply",
            provider: "openai",
            model: "gpt-4o-mini",
          },
          async () => {
            throw new Error("provider exploded");
          },
        ),
      ),
    ).rejects.toThrow("provider exploded");

    const payload = JSON.parse(String(vi.mocked(fetch).mock.calls[0]![1]?.body));
    expect(payload.status).toBe("failed");
    expect(payload.error_type).toBe("provider_error");
    expect(payload.error_message).toBe("provider exploded");
  });
});
