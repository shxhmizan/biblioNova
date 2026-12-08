# BiblioNova plans, vouchers and Stripe setup

## Launch defaults

| Plan | Monthly price | Analysis starts / week | New report projects / week | Papers / analysis |
|---|---:|---:|---:|---:|
| Explorer | Free | 3 | 0 | 100 |
| Researcher | RM29 | 30 | 10 | 1,000 |
| Lab | RM99 | 100 | 30 | 5,000 |

All plans cover one account. Lab offers capacity, not team seats or collaboration.
Prices are launch defaults, not a profitability forecast. Measure provider and hosting costs before opening live payments.
Allowances reset every Monday at 00:00 UTC, independently of billing anniversaries. Subscription prices remain monthly. Upgrading increases the limit without resetting usage. Analysis attempts count when started, including failed attempts. Report projects count at creation; edits and existing-project jobs do not consume extra project allowances. Deleting work does not refund allowances. Quota errors roll back the attempted transaction. Existing report job concurrency, provider spending and paper-collection safety limits continue to apply; these plans do not promise unlimited generation or change the existing 100-paper report evidence collection limit.

Guests receive Explorer allowances per browser workspace token. This is a convenience limit, not a strong anti-abuse boundary: a guest can reset their browser token. Require verified sign-in before exposing costly public workflows if strong per-person limits are needed.

## Vouchers

Ten codes were generated: five Researcher and five Lab, each granting 30 days from redemption. The private handoff is `docs/private-vouchers-2026-12-08.md`, excluded from Git with restrictive local file permissions. Do not put it in a public repository or serve it from the website. The JSON manifest contains only hashes and grant metadata, not usable codes.

Sign in and open **Plan & settings → Plan and billing → Redeem voucher**. Access changes immediately. Each code can be redeemed once globally, before its redemption deadline. No card is required and there is no automatic renewal. Reusing a code, stacking the same tier, or downgrading an active plan is rejected. A Lab code may upgrade Researcher and preserves the later of the existing voucher expiry and 30 days from activation. A voucher never cancels an existing Stripe subscription. Higher active access wins; expired grants fall back to a valid lower subscription or Explorer. There are at most 20 redemption attempts per account per UTC week, including invalid guesses. Codes are high-entropy and stored as SHA-256 hashes.

From `backend/`, after migrations, import the generated codes into another target environment:

```sh
.venv/bin/alembic upgrade head
.venv/bin/python scripts/generate_vouchers.py --import-manifest ../docs/voucher-manifest-2026-12-08.json
```

Importing is idempotent and preserves existing claims. To create another batch, supply new output and manifest paths; generation refuses to overwrite existing files:

```sh
.venv/bin/python scripts/generate_vouchers.py --output ../docs/private-vouchers-next.md --manifest ../docs/voucher-manifest-next.json
```

## Stripe account configuration

Voucher access works without Stripe credentials. Checkout stays disabled until the secret key, webhook secret and selected plan's Price ID are configured. The app uses the existing HTTPX dependency to call Stripe REST APIs; Stripe-hosted Checkout means no card fields or secret keys in the frontend.

1. Start in a Stripe sandbox. Create monthly recurring Prices in MYR: Researcher `2900` minor units and Lab `9900` minor units. The amounts must match the displayed prices. Do not create recurring billing for Explorer.
2. In `backend/.env`, set `STRIPE_SECRET_KEY`, `STRIPE_RESEARCHER_PRICE_ID`, `STRIPE_LAB_PRICE_ID` and `BILLING_APP_URL=http://localhost:3000`. Never paste secret keys into chat or frontend variables.
3. Forward local webhook events:

   ```sh
   stripe listen --forward-to localhost:8000/billing/webhook
   ```

4. Set `STRIPE_WEBHOOK_SECRET` to the listener's signing secret, then restart the backend.
5. Enable the Stripe customer portal. Configure cancellation and allowed plan changes using only these approved products/prices. Open **Settings → Manage billing** for payment methods, invoices and cancellation.
6. Test successful checkout, failed payment, renewal, cancellation, duplicate events and expiry. On return from checkout, use **Refresh plan status** after webhook delivery. The redirect itself grants no access.
7. For deployment, configure the public app URL and a public HTTPS `/billing/webhook` destination. Subscribe to `checkout.session.completed`, `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted`, `invoice.paid` and `invoice.payment_failed`. Configure the endpoint's own signing secret and the matching environment's Price IDs. Use snapshot events; the handler expects `data.object`.

Webhook requests are body-bounded, signature-verified with a five-minute timestamp tolerance, deduplicated by event ID and processed under an account lock. Current subscription state is fetched from Stripe rather than applying potentially old event payloads. Active/trialing subscriptions grant access through their current period end; past-due, unpaid, canceled and expired access fall back to Explorer unless a voucher is valid. Subscription pagination over 100 records fails closed for reconciliation. Checkout uses server-owned price IDs, authenticated identities, per-account attempt limits, idempotency keys and reuses or expires existing open Checkout sessions. Existing Stripe subscriptions block new subscriptions even before their webhook arrives.

Stripe standard transaction and Billing fees still apply to real payments. Hosting and AI provider charges are separate. Live account onboarding and real-money payment testing have not been performed.

References: [Checkout API](https://docs.stripe.com/api/checkout/sessions/create), [webhooks](https://docs.stripe.com/webhooks), [customer portal](https://docs.stripe.com/customer-management).

## Cloudflare human verification

Cloudflare Turnstile is integrated into the shared email login, signup and password reset form, including the compact sign-in dialog. Tokens are passed to Supabase Auth as `captchaToken`; Supabase performs the server verification. Google OAuth remains available through its existing flow.

1. Create a managed Turnstile widget in your Cloudflare dashboard. Allow your deployed hostname; allow `localhost` and `127.0.0.1` if using the same widget locally.
2. Add its public site key to `frontend/.env.local`:

   ```dotenv
   NEXT_PUBLIC_TURNSTILE_SITE_KEY=your_public_site_key
   ```

3. In Supabase Dashboard → Authentication → Bot and Abuse Protection, enable CAPTCHA protection, choose Cloudflare Turnstile and save its matching **secret key** there. The secret must not go in a `NEXT_PUBLIC_` variable.
4. Restart Next.js; rebuild the frontend after changing the site key in a deployment. Verify `/login`, `/signup`, password reset and the compact sign-in dialog with a real challenge. Use Cloudflare's documented test key pair only for development, and configure the corresponding test secret in Supabase when testing.

No widget appears when the site key is absent. This does not assert that bot protection is enabled. Enabling CAPTCHA only in the frontend is insufficient: Supabase must require and verify it. Tokens are cleared after requests, mode changes, expiry and verification errors. Failed script loading leaves email submit blocked when a site key is configured. The widget may verify automatically; an interactive checkbox is not always shown.

References: [Supabase CAPTCHA](https://supabase.com/docs/guides/auth/auth-captcha), [Turnstile widget](https://developers.cloudflare.com/turnstile/get-started/client-side-rendering/).

## Verification on 2026-12-08

70 focused backend tests and all 59 frontend tests passed; TypeScript and focused lint passed. The initial billing migration was applied to the configured Supabase PostgreSQL database and all ten generated vouchers were registered. A separate temporary PostgreSQL voucher had exactly one winner under concurrent redemption; four concurrent Explorer quota reservations allowed exactly three. Only temporary test records were removed. Local `/`, `/settings`, `/login` and `/signup` returned HTTP 200, with the expected plan content on the home and Settings pages. The public billing API reports checkout disabled because credentials are absent. Browser access was unavailable, so visual layout, a real Cloudflare challenge and live/sandbox Stripe payment processing were not verified.

## Weekly allowances and feature access update

Explorer now includes only the Bibliometric Analyst: publication trends, citations, author/journal rankings and collaboration results, with 3 starts per week and 100 papers per analysis. It does not run science mapping, semantic clustering, gap synthesis or research recommendations. It cannot start AI chat, report projects, report jobs, retries, report conversations, question continuations, template-generated work, report rewrites or new PDF exports. Researcher and Lab unlock these features with their listed weekly allowances. Paid agents are still selected according to the research goal, so a paid plan does not force irrelevant agents to run.

The API checks permissions on generation entry points, and the analysis graph gates each node before tools or models execute. A server-owned feature snapshot is saved when analysis starts; the browser cannot choose these permissions. Work already admitted may finish under that snapshot. Legacy sessions without a snapshot default to basic bibliometrics when run by the background runner. Starting a fresh run removes obsolete result rows only after successful completion. Saved reports and previously generated downloads remain readable after expiry; users can still stop/cancel work. New generation requires current access. Guests receive the same basic Explorer feature set.

The weekly migration renames the usage column to `week`; week keys use the ISO week year (`2026W50`). Historical monthly rows (`2026-12`) remain archived and are excluded from new weekly usage. No voucher codes or expiry dates change: the existing 30-day vouchers unlock the corresponding features and weekly allowances for that duration.

Every landing card now has a direct **Get Explorer**, **Get Researcher** or **Get Lab** link. Explorer opens analysis; paid links select their plan in Settings. Users are directed through sign-in with the selected plan retained in the return URL. If checkout is unavailable, the selected-plan panel explains voucher activation and the plan's Get button focuses the voucher input. Stripe checkout still requires the keys documented above.

Update validation: 306 backend tests passed and 23 environment-dependent tests were skipped; all 59 frontend tests passed. TypeScript and focused lint passed. PostgreSQL voucher and weekly-quota concurrency checks passed after migration. HTTP checks confirmed all three Get links, weekly labels and the free report lock in the running app. The basic-analysis test used real parser/bibliometric MCP tools and a mocked summary, with every premium agent replaced by a failing sentinel to prove they were skipped. No live model calls or payment transactions were used. Visual browser verification remains unavailable.

## Run billing tests without making a payment

From `backend/`:

```sh
.venv/bin/python -m pytest tests/test_billing.py tests/test_stripe_no_payment.py -q
```

`test_stripe_no_payment.py` runs both Researcher and Lab through checkout creation,
signed webhook activation, renewal, failed payment, scheduled cancellation,
cancellation and customer portal access. It also checks duplicate webhooks,
forged signatures and provider outages. It exercises the actual Stripe HTTP
client with `httpx.MockTransport`, intercepting every outbound request. Dummy
keys exist only inside the tests, and the database is temporary in-memory SQLite.
No card, payment, Stripe account or persistent subscription is created.

On 2026-12-08, all 18 billing tests passed. These are simulated integration tests,
not a Stripe-hosted sandbox checkout or browser verification. For a real hosted
no-charge test, configure your own `sk_test_…` sandbox key, matching sandbox Price
IDs and the Stripe CLI webhook signing secret using the setup above. Keep live
keys and real card details out of that test. Stripe's sandbox transactions do not
move funds: https://docs.stripe.com/testing.
