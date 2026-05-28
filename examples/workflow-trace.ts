import { PromptLayer } from "../src/index.js";

const promptlayer = new PromptLayer({
  apiKey: process.env.PROMPTLAYER_API_KEY ?? "",
  projectId: process.env.PROMPTLAYER_PROJECT_ID ?? "project_xxx",
});

const trace = promptlayer.trace({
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

await promptlayer.withTrace(
  {
    workflow: "support_ticket_workflow",
    feature: "support_ticket_workflow",
  },
  async (activeTrace) => {
    await activeTrace.timeRequest(
      {
        span: "suggested_reply",
        provider: "openai",
        model: "gpt-4o-mini",
        promptVersion: "reply_v1",
      },
      async () => {
        // Replace with your real provider call.
        return {
          id: "chatcmpl_example",
          usage: { prompt_tokens: 12, completion_tokens: 8 },
        };
      },
      {
        extractUsage: (result) => ({
          inputTokens: result.usage.prompt_tokens,
          outputTokens: result.usage.completion_tokens,
          requestId: result.id,
        }),
      },
    );
  },
);
