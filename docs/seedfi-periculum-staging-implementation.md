# Credit360 by AltBank — SeedFi & Periculum staging implementation

## Current status
- **Periculum:** a backend OAuth client and a staff-initiated transaction-analytics endpoint have been implemented on branch `integrations/seedfi-periculum-staging`. **Not activated or vendor-tested.** Provider-issued sandbox URLs and OAuth credentials are required.
- **SeedFi:** a fail-closed placeholder exists. SeedFi publishes an API-first loan engine but its exact private staging OpenAPI/Postman contract, authorization and responses have not been supplied. **No actual SeedFi calls are implemented.**
- **Production:** untouched. The Render service for Credit360 auto-deploys `pmtoje/Oyinda:main`, not this branch.
- The Periculum request reads a **VALIDATED**, NGN statement belonging to a **demo customer**, converts integer kobo to major naira units, and sends at most 2000 unambiguous transactions. It requires the `financials.validate` permission, a rate limit and explicit human confirmation that data are synthetic.
- Response is advisory: a small allowlist of numeric metrics is shown, and no automatic credit approval, score or statement-analysis record is modified.

## Configuration
Add secrets on a **separate staging Render service only** (Render Environment):
```dotenv
APP_ENV=staging
PERICULUM_STAGING_ENABLED=false
PERICULUM_STAGING_API_URL=<vendor-confirmed HTTPS sandbox base URL>
PERICULUM_STAGING_TOKEN_URL=<vendor-confirmed HTTPS token endpoint>
PERICULUM_STAGING_CLIENT_ID=<secret>
PERICULUM_STAGING_CLIENT_SECRET=<secret>
SEEDFI_STAGING_ENABLED=false
SEEDFI_STAGING_API_URL=<vendor-confirmed HTTPS sandbox base URL>
```

Only set `PERICULUM_STAGING_ENABLED=true` **after** sandbox endpoints are confirmed, data-processing consent and security are approved, and synthetic test inputs are ready. Enabled connectors are rejected outright in production. Do not set `SEEDFI_STAGING_ENABLED=true`: it intentionally fails configuration validation until the exact API contract and credential flow are implemented. Do not put credentials in Git, ChatGPT or browser-side code.

## API contract
**Credit360 endpoint:** `POST /api/facilities/:id/periculum/staging-analytics`
- Staff-only with `financials.validate`.
- JSON: `{ "statementId": "<uuid>", "syntheticDataConfirmed": true }`.
- Will refuse non-demo customers, nonvalidated or non-NGN statements, uncertain/malformed transactions, production use, and disabled staging.
- Calls Periculum documented `POST /statements/transaction-analytics` with `output.customerId`, `output.customerType=BUSINESS`, and `output.transactions`, supplying `transactionDate`, `details`, `amount` (naira) and `type` (`debit`/`credit`).
- Returns provider/mode, transaction count, limited metrics and a non-decision notice; failures remain failures.
- A staff-only button appears on the **Bank Statements** view beside a validated NGN statement, *only when enabled*. Customer portal has no provider activation button.

Public provider docs:
- Periculum OAuth: https://insights-periculum.readme.io/reference/authentication
- Periculum transaction analytics: https://insights-periculum.readme.io/reference/business-transaction-analytics-request
- SeedFi loan engine: https://v2.theseedfi.com/

## Required to finish staging rollout
1. SeedFi's staging documentation (OpenAPI, Swagger, or Postman), feature entitlement (credit bureau/credit scoring vs loan engine), base URL, authorization, test identities, score classification and error schema.
2. Periculum's actual staging API URL, OAuth token URL, client ID/secret, staging customerType value accepted for business, currency and amounts conventions, response schema and sandbox test credentials.
3. Bank security and compliance signoff for sending synthetic or authorised personal/transaction data to the providers, including Nigeria NDPA duties, retention, DPA and vendor access.
4. Run `pnpm --filter @gazelle/api typecheck`, `pnpm --filter @gazelle/web build` and `pnpm --filter @gazelle/api test`. Tests include `provider-staging.test.ts` with mocked responses. An external end-to-end smoke test must follow once credentials are available.
5. Map provider response into a versioned, auditable report with provider-request reference and review outcome; until then the response is informational only.
6. Set up a separate Render preview/staging service rather than deploying these experiments to `main`.

## Security notes
- No direct provider calls on facility submission, no automatic approval from a vendor score.
- Never send real production BVNs, NINs, or bank statements to provider staging with sandbox credentials.
- Credentials are server-side only; access tokens and raw provider payloads are not logged.
- Until credentials and contract mapping are supplied, integration is **not live**.
