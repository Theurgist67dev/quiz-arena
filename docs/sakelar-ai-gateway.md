# Sakelar AI gateway

The Worker exposes a protected server-side endpoint for four AI roles: `architect`, `developer`, `reviewer`, and `tester`.

Endpoint: `POST /api/ai/agent`

## Required Cloudflare Worker secrets / variables

- Secret `SAKELAR_API_KEY`: private Sakelar API key.
- Secret `AI_ADMIN_TOKEN`: a separate, long random token protecting this endpoint.
- Variable `SAKELAR_MODEL_ARCHITECT`: exact model identifier enabled by the Sakelar account.
- Variable `SAKELAR_MODEL_DEVELOPER`: exact model identifier enabled by the Sakelar account.
- Variable `SAKELAR_MODEL_REVIEWER`: exact model identifier enabled by the Sakelar account.
- Variable `SAKELAR_MODEL_TESTER`: exact model identifier enabled by the Sakelar account.
- Variables `SAKELAR_PRICE_ARCHITECT_INPUT_IDR_PER_1M` and `SAKELAR_PRICE_ARCHITECT_OUTPUT_IDR_PER_1M`.
- The same `SAKELAR_PRICE_<ROLE>_INPUT_IDR_PER_1M` and `SAKELAR_PRICE_<ROLE>_OUTPUT_IDR_PER_1M` pair for `DEVELOPER`, `REVIEWER`, and `TESTER`. Values must be the provider's current prices in rupiah per one million tokens. Missing or zero rates block the call.

Never put API keys or admin tokens in frontend JavaScript, Git, or `wrangler.jsonc`.

## Example request

```sh
curl -X POST "https://YOUR-WORKER-DOMAIN/api/ai/agent" \
  -H "Authorization: Bearer YOUR_AI_ADMIN_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"role":"architect","task":"Review the current Quiz Arena architecture and propose the next safe improvement."}'
```

Optional `context` is limited to 1,000 characters. `task` is limited to 2,500 characters. Each call is capped at 500 output tokens. Before calling Sakelar, the Worker reserves an estimated cost in the D1 `ai_budget` row. If the available budget is insufficient, the paid request is blocked. When Sakelar returns token usage, the Worker settles the reservation using the configured input/output rates; if usage is absent, it charges the reservation estimate. If settlement itself fails, the reservation is deliberately left in place to avoid accidentally freeing budget after a paid call.

## Safety and rollout

- The endpoint is server-side; the Sakelar key is never returned to the browser.
- Calls require the separate `AI_ADMIN_TOKEN`; ordinary players cannot invoke paid models.
- The endpoint is not wired to public UI or scheduled automation.
- No provider request is made by adding this code.
- The D1 budget row is initialized separately. Example for a fresh database only:
  ```sql
  CREATE TABLE IF NOT EXISTS ai_budget (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    limit_idr INTEGER NOT NULL,
    spent_idr INTEGER NOT NULL DEFAULT 0,
    reserved_idr INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT DEFAULT CURRENT_TIMESTAMP
  );
  INSERT OR IGNORE INTO ai_budget (id, limit_idr, spent_idr, reserved_idr)
  VALUES (1, 17922, 0, 0);
  ```
- The configured rates must match Sakelar's actual billing units and current prices. This is application-side accounting, not a provider-enforced billing cap; keep Sakelar account-level spending controls enabled if available.
- Test on a non-production deployment before merging.
