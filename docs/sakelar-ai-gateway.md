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

Never put API keys or admin tokens in frontend JavaScript, Git, or `wrangler.jsonc`.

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
- The endpoint is not wired to public UI or scheduled automation.
- No provider request is made by adding this code.
- A hard Rp15,000 spend cap is **not** implemented yet. Exact enabled model IDs and Sakelar pricing must be confirmed before live calls; a 500-token cap is not a currency cap.
- Test on a non-production deployment before merging.
