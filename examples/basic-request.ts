import { PromptLayer } from "../src/index.js";

const promptlayer = new PromptLayer({
  apiKey: process.env.PROMPTLAYER_API_KEY ?? "",
  projectId: process.env.PROMPTLAYER_PROJECT_ID ?? "project_xxx",
  baseUrl: process.env.PROMPTLAYER_BASE_URL,
  debug: true,
});

await promptlayer.trackRequest({
  provider: "openai",
  model: "gpt-4o-mini",
  feature: "support_ticket_summary",
  promptVersion: "summary_v1",
  inputTokens: 120,
  outputTokens: 80,
  latencyMs: 1420,
  status: "success",
  requestId: "optional_provider_request_id",
});

await promptlayer.flush();
