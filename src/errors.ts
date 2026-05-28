import type { IngestionErrorType } from "./types.js";

export class PromptLayerConfigError extends Error {
  readonly name = "PromptLayerConfigError";

  constructor(message: string) {
    super(message);
  }
}

export function classifyError(error: unknown): {
  errorType: IngestionErrorType;
  errorMessage: string;
} {
  if (error instanceof Error) {
    const message = error.message || "Unknown error";
    const name = error.name.toLowerCase();

    if (name.includes("timeout") || message.toLowerCase().includes("timeout")) {
      return { errorType: "timeout", errorMessage: message };
    }

    if (
      name.includes("auth") ||
      message.toLowerCase().includes("unauthorized") ||
      message.toLowerCase().includes("api key")
    ) {
      return { errorType: "auth_error", errorMessage: message };
    }

    return { errorType: "provider_error", errorMessage: message };
  }

  return {
    errorType: "provider_error",
    errorMessage: String(error),
  };
}
