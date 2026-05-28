import { describe, expect, it } from "vitest";
import { classifyApiResponse } from "../src/api-errors.js";

describe("classifyApiResponse", () => {
  it("classifies auth failures (flat legacy body)", () => {
    const info = classifyApiResponse(
      401,
      { error: "auth_failed", message: "Invalid API key." },
      null,
    );
    expect(info.kind).toBe("auth");
    expect(info.retryable).toBe(false);
  });

  it("classifies revoked API keys", () => {
    const info = classifyApiResponse(
      401,
      {
        error: { code: "api_key_revoked", message: "This API key has been revoked." },
      },
      null,
    );
    expect(info.kind).toBe("auth");
    expect(info.code).toBe("api_key_revoked");
  });

  it("classifies monthly quota separately from rate limits (nested body)", () => {
    const info = classifyApiResponse(
      429,
      {
        error: {
          code: "usage_limit_exceeded",
          message: "This project has reached the Free Beta monthly request limit.",
        },
      },
      null,
    );
    expect(info.kind).toBe("quota");
    expect(info.retryable).toBe(false);
  });

  it("classifies rate limits as retryable", () => {
    const info = classifyApiResponse(
      429,
      {
        error: { code: "rate_limit_exceeded", message: "Slow down." },
      },
      "30",
    );
    expect(info.kind).toBe("rate_limit");
    expect(info.retryable).toBe(true);
    expect(info.retryAfterMs).toBe(30_000);
  });

  it("classifies payload_invalid responses", () => {
    const info = classifyApiResponse(
      422,
      {
        error: {
          code: "payload_invalid",
          message: "Telemetry payload exceeded the maximum allowed size.",
        },
        details: { reason: "payload_too_large" },
      },
      null,
    );
    expect(info.kind).toBe("payload");
    expect(info.code).toBe("payload_invalid");
    expect(info.retryable).toBe(false);
  });

  it("classifies validation payloads from details.errors", () => {
    const info = classifyApiResponse(
      422,
      {
        error: { code: "payload_invalid", message: "The provider field is required." },
        details: {
          reason: "validation_failed",
          errors: { provider: ["required"] },
        },
      },
      null,
    );
    expect(info.kind).toBe("validation");
    expect(info.validationErrors).toEqual({ provider: ["required"] });
  });
});
