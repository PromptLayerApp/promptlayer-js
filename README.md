# @promptlayerapp/js

TypeScript-first Node.js SDK for sending PromptLayer AI request and workflow telemetry.

## Install

```bash
npm install @promptlayerapp/js
```

## 5-minute quickstart

1. Create a project at [PromptLayer](https://promptlayer.app) and generate an API key.
2. Install the SDK.
3. Track your first provider call.

```ts
import { PromptLayer } from "@promptlayerapp/js";

const promptlayer = new PromptLayer({
  apiKey: process.env.PROMPTLAYER_API_KEY!,
  projectId: "project_xxx",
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
});

await promptlayer.flush();
```

Telemetry is sent asynchronously to `POST {baseUrl}/api/v1/requests`. The ingestion environment (production, test, etc.) is resolved from your API key on the server — you do not pass it from the SDK. Failures are swallowed by default so your app keeps running. Enable `debug: true` to log send issues to the console.

## Single request example

```ts
await promptlayer.trackRequest({
  provider: "openai",
  model: "gpt-4o-mini",
  feature: "support_ticket_summary",
  promptVersion: "summary_v1",
  inputTokens: 120,
  outputTokens: 80,
  latencyMs: 1420,
  status: "success",
  requestId: "chatcmpl_optional_provider_id",
  metadata: {
    ticket_id: "t_123",
  },
});
```

If you omit `requestId`, the SDK generates a stable SDK-side ID (`req_...`) for each send. For retry-safe idempotency, pass the provider request ID whenever you have it.

## Workflow trace example

```ts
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
```

Use `promptlayer.withTrace(...)` when you want automatic cleanup:

```ts
await promptlayer.withTrace(
  { workflow: "support_ticket_workflow", feature: "support_ticket_workflow" },
  async (trace) => {
    return trace.timeRequest(
      {
        span: "suggested_reply",
        provider: "openai",
        model: "gpt-4o-mini",
        promptVersion: "reply_v1",
      },
      async () => openai.chat.completions.create(/* ... */),
      {
        extractUsage: (result) => ({
          inputTokens: result.usage?.prompt_tokens,
          outputTokens: result.usage?.completion_tokens,
          requestId: result.id,
        }),
      },
    );
  },
);
```

## Environment variables

| Variable | Description |
| --- | --- |
| `PROMPTLAYER_API_KEY` | Project API key (Bearer token) |
| `PROMPTLAYER_PROJECT_ID` | Your PromptLayer project identifier |
| `PROMPTLAYER_BASE_URL` | Optional API base URL (default: `https://promptlayer.app`) |

Client options:

| Option | Default | Description |
| --- | --- | --- |
| `apiKey` | required | Bearer token for ingestion |
| `projectId` | required | Project identifier (also attached to metadata) |
| `baseUrl` | `https://promptlayer.app` | PromptLayer API origin |
| `enabled` | `true` | Set `false` to disable all network calls |
| `debug` | `false` | Log telemetry failures to `console.debug` |
| `timeoutMs` | `3000` | Per-request HTTP timeout |

## Request vs Trace vs Span vs Workflow

| Concept | What it means in PromptLayer |
| --- | --- |
| **Request** | One provider/model call (tokens, latency, status, cost inputs). |
| **Trace** | One full workflow execution, grouped by `trace_id`. |
| **Span** | One step inside a trace (sent as `step_name` on each request). |
| **Workflow** | A reusable orchestration name for a trace (stored in metadata and reflected via trace `feature`). |

## API docs

- Ingestion API reference: [https://promptlayer.app/api/ingestion](https://promptlayer.app/api/ingestion)
- Dashboard: [https://promptlayer.app](https://promptlayer.app)

## Development

```bash
npm install
npm test
npm run build
```

## License

MIT
