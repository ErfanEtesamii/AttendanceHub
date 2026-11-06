# Attendance-engine integration

AttendHub is the onboarding and tenant boundary, not the attendance-command engine.

1. Add a concrete implementation of `AttendanceEngineClient` in `backend/app/engine.py` for `provision_company`, `sync_policy`, `sync_members`, and `health`.
2. Resolve the company from a validated route and membership before calling it; never accept `company_id` from a request body.
3. Pass only the minimum necessary company-scoped data to the engine.
4. Keep the `MockEngineClient` as the development default until the external engine has an authenticated, audited contract.

Telegram bot tokens are never passed through browser APIs. Dedicated tokens are encrypted at rest; shared bots are configured with `SHARED_BOT_USERNAME`.
# Telegram connection

For a shared bot, set `SHARED_BOT_USERNAME`, `SHARED_BOT_TOKEN`, and a random
`SHARED_WEBHOOK_SECRET` in the backend environment. Register its webhook with
Telegram at `https://<public-backend>/api/v1/telegram/webhook/shared`, passing
the same secret as `secret_token`. The public backend must use HTTPS. Do not
put the token or webhook secret in the frontend environment.

For dedicated bots, set `BACKEND_PUBLIC_URL` to the public HTTPS backend
origin. Creating or rotating a dedicated bot verifies its token with `getMe`,
generates a new webhook secret, and registers `setWebhook` before storing the
configuration. In production, missing public URL or failed registration
rejects the change.

An active member creates a 15-minute, single-use Telegram link from the
profile page. `/start join_<token>` in a private chat binds that Telegram user
to the member account. A new link revokes the previous unused link; the member
can also revoke it explicitly. `POST /api/v1/telegram/mini-app/discover` accepts
`bot_id` (`shared` or a dedicated company UUID) and Telegram `init_data`; it
returns active companies or `select_company` for multiple memberships.

The webhook and Mini App endpoints require Telegram credentials. Never expose
the raw bot token or webhook secret through an API response or log.
