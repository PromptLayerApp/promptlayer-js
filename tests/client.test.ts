import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PromptLayer } from "../src/client.js";
import { PromptLayerConfigError } from "../src/errors.js";

const baseConfig = {
  apiKey: "pl_test_key",
  projectId: "project_xxx",
  baseUrl: "https://promptlayer.test",
};

describe("PromptLayer client", () => {
  beforeEach(() => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        status: 201,
        json: async () => ({
          success: true,
          duplicate: false,
          request_id: "req_provider_1",
          ai_request_id: 42,
          estimated_cost: 0.001,
          pricing_missing: false,
          warnings: [],
        }),
      }),
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("requires apiKey and projectId", () => {
    expect(() => new PromptLayer({ apiKey: "", projectId: "p1" })).toThrow(
      PromptLayerConfigError,
    );
    expect(() => new PromptLayer({ apiKey: "k", projectId: "" })).toThrow(
      PromptLayerConfigError,
    );
  });

  it("sends snake_case ingestion payloads with bearer auth", async () => {
    const client = new PromptLayer(baseConfig);

    await client.trackRequest({
      provider: "openai",
      model: "gpt-4o-mini",
      feature: "support_ticket_summary",
      promptVersion: "summary_v1",
      requestId: "req_provider_1",
      inputTokens: 120,
      outputTokens: 80,
      latencyMs: 1420,
      status: "success",
      metadata: { ticket_id: "t_123" },
    });

    expect(fetch).toHaveBeenCalledOnce();
    const [url, init] = vi.mocked(fetch).mock.calls[0]!;
    expect(url).toBe("https://promptlayer.test/api/v1/requests");
    expect(init?.method).toBe("POST");
    expect(init?.headers).toMatchObject({
      Authorization: "Bearer pl_test_key",
      "Content-Type": "application/json",
    });

    const body = JSON.parse(String(init?.body));
    expect(body).toMatchObject({
      provider: "openai",
      model: "gpt-4o-mini",
      feature: "support_ticket_summary",
      prompt_version: "summary_v1",
      request_id: "req_provider_1",
      input_tokens: 120,
      output_tokens: 80,
      latency_ms: 1420,
      status: "success",
      metadata: {
        ticket_id: "t_123",
        project_id: "project_xxx",
      },
    });
  });

  it("generates sdk request ids when provider request id is absent", async () => {
    const client = new PromptLayer(baseConfig);
    await client.trackRequest({
      provider: "openai",
      model: "gpt-4o-mini",
      status: "success",
    });

    const body = JSON.parse(String(vi.mocked(fetch).mock.calls[0]![1]?.body));
    expect(body.request_id).toMatch(/^req_[a-f0-9]{18}$/);
  });

  it("does not throw when telemetry fails", async () => {
    vi.mocked(fetch).mockRejectedValueOnce(new Error("network down"));

    const client = new PromptLayer(baseConfig);
    await expect(
      client.trackRequest({
        provider: "openai",
        model: "gpt-4o-mini",
        status: "success",
      }),
    ).resolves.toMatchObject({ ok: false, skipped: false, apiError: { kind: "network" } });
  });

  it("surfaces classified api errors without throwing by default", async () => {
    vi.mocked(fetch).mockResolvedValueOnce({
      ok: false,
      status: 429,
      headers: {
        get: (name: string) => (name.toLowerCase() === "retry-after" ? "15" : null),
      },
      json: async () => ({
        success: false,
        error: "rate_limit_exceeded",
        message: "Slow down.",
      }),
    } as Response);

    const client = new PromptLayer(baseConfig);
    const result = await client.trackRequest({
      provider: "openai",
      model: "gpt-4o-mini",
      status: "success",
    });

    expect(result.ok).toBe(false);
    expect(result.apiError?.kind).toBe("rate_limit");
    expect(result.apiError?.retryAfterMs).toBe(15_000);
  });

  it("disables further sends after auth failure", async () => {
    vi.mocked(fetch).mockResolvedValue({
      ok: false,
      status: 401,
      headers: { get: () => null },
      json: async () => ({
        success: false,
        error: "auth_failed",
        message: "Invalid API key.",
      }),
    } as Response);

    const client = new PromptLayer(baseConfig);
    await client.trackRequest({
      provider: "openai",
      model: "gpt-4o-mini",
      status: "success",
    });

    await client.trackRequest({
      provider: "openai",
      model: "gpt-4o-mini",
      status: "success",
    });

    expect(fetch).toHaveBeenCalledOnce();
  });

  it("skips network calls when disabled", async () => {
    const client = new PromptLayer({ ...baseConfig, enabled: false });

    const result = await client.trackRequest({
      provider: "openai",
      model: "gpt-4o-mini",
      status: "success",
    });

    expect(result).toEqual({ ok: true, skipped: true });
    expect(fetch).not.toHaveBeenCalled();
  });

  it("logs debug output when debug mode is enabled", async () => {
    const debugSpy = vi.spyOn(console, "debug").mockImplementation(() => undefined);
    const client = new PromptLayer({ ...baseConfig, debug: true });

    await client.trackRequest({
      provider: "openai",
      model: "gpt-4o-mini",
      status: "success",
      requestId: "req_debug",
    });

    expect(debugSpy).toHaveBeenCalled();
    debugSpy.mockRestore();
  });

  it("flush waits for pending telemetry", async () => {
    let resolveFetch!: (value: unknown) => void;
    const fetchPromise = new Promise((resolve) => {
      resolveFetch = resolve;
    });

    vi.mocked(fetch).mockReturnValueOnce(
      fetchPromise as ReturnType<typeof fetch>,
    );

    const client = new PromptLayer(baseConfig);
    const pending = client.trackRequest({
      provider: "openai",
      model: "gpt-4o-mini",
      status: "success",
    });

    const flushPromise = client.flush();
    expect(fetch).toHaveBeenCalledOnce();

    resolveFetch({
      ok: true,
      status: 201,
      json: async () => ({
        success: true,
        duplicate: false,
        request_id: "req_flush",
        ai_request_id: 1,
        warnings: [],
      }),
    });

    await Promise.all([pending, flushPromise]);
  });
});
