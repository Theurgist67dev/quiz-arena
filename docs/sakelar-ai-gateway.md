# Sakelar AI gateway

The Worker exposes a protected server-side endpoint for four AI roles: `architect`, `developer`, `reviewer`, and `tester`.

Admin endpoints:
- `GET /api/ai/models` — reads the exact model IDs enabled for the configured Sakelar API key; this is a catalogue lookup, not an inference request.
- `GET /api/ai/budget` — reports the shared budget ledger.
- `POST /api/ai/agent` — runs one selected AI role.

## Required Cloudflare Worker secrets / variables

- Secret `SAKELAR_API_KEY`: private Sakelar API key.
- Secret `AI_ADMIN_TOKEN`: a separate, long random token protecting this endpoint.
- Variable `SAKELAR_MODEL_ARCHITECT`: exact model identifier enabled by the Sakelar account.
- Variable `SAKELAR_MODEL_DEVELOPER`: exact model identifier enabled by the Sakelar account.
- Variable `SAKELAR_MODEL_REVIEWER`: exact model identifier enabled by the Sakelar account.
- Variable `SAKELAR_MODEL_TESTER`: exact model identifier enabled by the Sakelar account.

Never put API keys or admin tokens in frontend JavaScript, Git, or `wrangler.jsonc`.

## Discover the account's exact model IDs

After deployment and secret setup, call the admin-only catalogue endpoint:

```sh
curl "https://YOUR-WORKER-DOMAIN/api/ai/models" \
  -H "Authorization: Bearer YOUR_AI_ADMIN_TOKEN"
```

Use only IDs returned by this account-specific endpoint for the four `SAKELAR_MODEL_*` variables. The public pricing catalogue is not a substitute for account availability. This endpoint performs `GET /v1/models`; it does not call a paid model.

The agent response includes Sakelar's `x-request-id` when supplied, so usage can be reconciled against the provider console. Keep the request ID with the returned usage and estimated ledger charge.

## Example request

```sh
curl -X POST "https://YOUR-WORKER-DOMAIN/api/ai/agent" \
  -H "Authorization: Bearer YOUR_AI_ADMIN_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"role":"architect","task":"Review the current Quiz Arena architecture and propose the next safe improvement."}'
```

Optional `context` is limited to 1,000 characters. `task` is limited to 2,500 characters. Each call is capped at 500 output tokens. The endpoint returns provider usage metadata when supplied.

## Safety and rollout

- The endpoint is server-side; the Sakelar key is never returned to the browser.
- Calls require the separate `AI_ADMIN_TOKEN`; ordinary players cannot invoke paid models.
- Paid calls are not wired to public UI or scheduled automation.
- Model discovery and budget inspection are admin-only.
- No provider request is made by adding this code.
- The D1 ledger applies an application-side ceiling of Rp17,922 across paid agent calls. It is not a provider-enforced cap: minimum debits, cache billing, route/tier differences, or price changes can make the provider's final debit differ. Verify each request against the Sakelar console using its request ID, and use any provider-side spending controls available.
- Test on a non-production deployment before merging.


## Budget ledger (Rp17,922 experiment)

Apply migration `0002_ai_budget.sql` to the D1 database before enabling this endpoint. It creates a single shared budget ledger with a fixed initial ceiling of Rp17,922.

Each role also requires two price variables, expressed as whole rupiah per 1,000,000 tokens:
- `SAKELAR_PRICE_ARCHITECT_INPUT_IDR_PER_M` and `SAKELAR_PRICE_ARCHITECT_OUTPUT_IDR_PER_M`
- `SAKELAR_PRICE_DEVELOPER_INPUT_IDR_PER_M` and `SAKELAR_PRICE_DEVELOPER_OUTPUT_IDR_PER_M`
- `SAKELAR_PRICE_REVIEWER_INPUT_IDR_PER_M` and `SAKELAR_PRICE_REVIEWER_OUTPUT_IDR_PER_M`
- `SAKELAR_PRICE_TESTER_INPUT_IDR_PER_M` and `SAKELAR_PRICE_TESTER_OUTPUT_IDR_PER_M`

If rates are missing or invalid, paid requests are blocked. Before each request, the Worker reserves an estimate using character count plus a 2x safety factor; after the response it settles against provider-reported token usage, or charges the full reservation if usage is absent. Concurrent calls share the same D1 reservation ledger.

**Important limitation:** this is a conservative application-side estimate, not a provider-enforced spending cap. Provider billing can differ from estimated token costs, so keep a separate provider-side balance/budget alert if Sakelar offers one. Do not deploy or make paid calls until the exact account-specific model IDs and prices are verified.


An admin-only `GET /api/ai/budget` endpoint reports the configured limit, settled spend, active reservations, and estimated available amount. Send the same `Authorization: Bearer <AI_ADMIN_TOKEN>` header. Do not expose this endpoint or token to player clients.
