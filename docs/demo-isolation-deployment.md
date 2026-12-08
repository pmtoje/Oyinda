# Credit360 isolated demo — deployment plan (never production)

**Dedicated demo source:** `demo/credit360-seedfi-periculum`
**Existing production frontend:** `https://oyinda-ten.vercel.app/` (Vercel project `oyinda`)
**Existing Render API:** `https://credit360.onrender.com/` (Render service `credit360`, branch `main`)
**Existing Credit360 Supabase reference:** `buhofufmmhzpkpajxvwr` (STRICTLY FORBIDDEN in demo environment)

## Infrastructure separation

| Layer | Demo | Existing environment |
|---|---|---|
| GitHub | `demo/credit360-seedfi-periculum` | Keep `main` untouched |
| Website and API | A **new**, uniquely named Render Docker service deployed from demo branch | Do not update `credit360` Render service or `oyinda` Vercel project |
| Data | **New Supabase staging project** with its own Postgres and storage | Never use Supabase `buhofufmmhzpkpajxvwr` |
| Cryptographic keys | Fresh per-demo HMAC_KEY and DATA_KEY | Never reuse production encryption or HMAC keys |
| Provider calls | Mock by default; real staging only with explicit bank authorisation and synthetic test identities | No production endpoints or live applicants |
| Login, cookies, CSRF | Same-origin via Render's built-in site/API server | No shared auth cookies or sessions |

## Setup order

1. Ask the owner to choose the Supabase organization and approve any nonzero cost shown by Supabase before creating a new project. Suggested name `credit360-demo`, region `eu-west-1`.
2. Confirm the new project is `ACTIVE_HEALTHY`; record its exact project ref in the demo Render service's `DEMO_DATABASE_PROJECT_REF`.
3. Create a separate Render service (suggested `credit360-demo`) on the **free plan if available** and branch `demo/credit360-seedfi-periculum`, runtime Docker, `./Dockerfile`, region Frankfurt. Do not update or duplicate the current service's environment group.
4. Configure these new Render **service-only** environment variables via its secure UI:
   - `DEMO_ISOLATION_REQUIRED=true`
   - `DEMO_DATABASE_PROJECT_REF=<new Supabase project ref>`
   - `APP_ENV=staging`, `SEED_DEMO_DATA=true`, `PROCESS_TYPE=all`
   - `DATABASE_URL=<new database Postgres/pooler connection string>`
   - `SUPABASE_URL=https://<new ref>.supabase.co`
   - `WEB_ORIGIN=https://<new Render demo hostname>`
   - `HMAC_KEY` and `DATA_KEY`: **new, randomly generated, independent 32-byte base64 secrets**
   - `STORAGE_BACKEND=local` for temporary no-persistence demo uploads; switch to a separate Supabase Storage bucket and new service-role secret for durable demo documents.
   - `STAFF_AUTH_MODE=local`, `DEMO_STAFF_PASSWORD=<new random temporary password>` (or directory demo credentials), `MOCK_AD_DEMO_PASSWORD=<new random demo password>` if using directory mock, `DEMO_SMS_PROVIDER=mock`.
   - `CBA_MODE=mock`, `IDENTITY_MODE=mock`, `MESSAGING_MODE=mock`, `BUREAU_MODE=mock`, `RARORAC_MODE=mock`, `AV_MODE=mock`.
   - `SEEDFI_STAGING_APPROVED=false`, `SEEDFI_REAL_STAGING_APPROVED=false`, `PERICULUM_STAGING_APPROVED=false`, `PERICULUM_REAL_STAGING_APPROVED=false` (or omit). Do not copy production vendor credentials.
5. Start the new service; the application initialiser applies **all 19 migrations** and seeds only synthetic customers and staff. Verify database migration history ends with `0019_periculum_analytics.sql` and that its tables use RLS.
6. Verify demo URL, onboarding, customer portal, staff portal, SeedFi and Periculum consent, business statement analytics, and mock integration paths using only fake data.
7. When vendor staging credentials are provisioned and testing is authorised, enable just the corresponding staging feature flags. Do not enable live production calls.
8. Keep demo and production domains, cookies, storage, keys, logs, emails and services independent. Do not merge demo-only settings to `main`.

## Hard fails encoded in demo branch

When `DEMO_ISOLATION_REQUIRED=true`, `loadEnv` rejects:
- missing or malformed `DEMO_DATABASE_PROJECT_REF`
- the existing `buhofufmmhzpkpajxvwr` database reference
- `APP_ENV` other than `staging`
- `SEED_DEMO_DATA` other than `true`
- database host / pooler username inconsistent with the selected Supabase ref
- `SUPABASE_URL` for a different Supabase project

*The demo does not exist as a deployed website until a separate database and service are actually created and healthy.* 
