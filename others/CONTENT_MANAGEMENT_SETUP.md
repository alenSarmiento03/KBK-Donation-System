# Content management rollout

## Database

Run `content-management.sql` in the existing Supabase project's SQL editor after the existing `supabase-setup.sql`. This adds events, home content, media metadata, policies, and a private image bucket. It does not move existing donation records.

Administrators can then open `admin-events.html`, `landing-management.html`, and `media-management.html`. Public visitors use `events.html`. Existing admin authentication and active profiles are required.

Upload photos as private drafts, approve them in Media Management, then select the approved photo in an event or homepage form. Only Published events appear publicly. Completed and Draft events stay hidden. Unapproving an image prevents new downloads; previously issued image links may remain valid for up to one hour.

## Email notifications

Deploy the updated `supabase/functions/notify-inbox/index.ts` function. Configure these secrets in Supabase directly (never put values in frontend code or Git):

- `KBK_WEBHOOK_SECRET`: random secret shared with the database webhook.
- `RESEND_API_KEY`: email provider key.
- `KBK_NOTIFICATION_EMAIL`: authorized administrator recipient.
- `KBK_NOTIFICATION_FROM`: verified provider sender address.
- `KBK_INBOX_URL`: reachable administrator requests URL, such as the production `/requests.html` URL. A localhost link only works on the administrator's own computer.

Create an INSERT database webhook on `public.kbk_assistance_requests` and optionally `public.kbk_public_feedback_messages`, targeting the notify-inbox Edge Function. Set its `x-kbk-webhook-secret` header to the configured secret. This function uses its own secret authentication; configure the gateway accordingly so legitimate database webhooks can reach it. Do not weaken JWT verification on unrelated functions.

The assistance email includes the submitted contact and description as requested. Restrict the recipient mailbox to authorized administrators. Email provider delivery failure does not undo the saved request; review webhook failures and retry delivery as needed. A successful submission message confirms saving, not email delivery.

### Step-by-step email configuration

1. In Resend, confirm the sending domain is verified, then create an API key with permission to send emails. Keep the key private.
2. Open the Supabase project `iqyfignomjnlqixrnyjb`, then Edge Functions > Secrets. Add the five secrets above. The recipient is the admin's actual mailbox; the sender must use the verified Resend domain. For the inbox URL use `https://kbkdonationsystem.vercel.app/requests.html` if this is the administrator's deployed login-protected inbox.
3. Generate a unique random webhook secret in a password manager. Save the same value in `KBK_WEBHOOK_SECRET` and the database webhook header. Do not reuse an account password or Supabase key.
4. Deploy the local `notify-inbox` function with its existing secret-based authentication configuration. Saving secrets alone does not deploy changed source code.
5. In Database > Webhooks, enable webhooks if prompted and create `kbk_assistance_email`. Choose table `public.kbk_assistance_requests`, event INSERT only, HTTP POST, and URL `https://iqyfignomjnlqixrnyjb.supabase.co/functions/v1/notify-inbox`. Add headers `Content-Type: application/json` and `x-kbk-webhook-secret: <the same private random value>`. Use a 5000 ms timeout if the dashboard requests one. Save the webhook.
6. Submit one clearly labeled test request through the public assistance form on its allowed hostname, completing Turnstile normally. Confirm the saved request in the authenticated admin Requests page, then confirm receipt in the authorized admin mailbox and Resend delivery logs. Provider acceptance alone is not proof of inbox delivery. Do not include real beneficiary data in a test.

Local checks: run `node tests/notify-inbox.cjs` and `node tests/security.cjs`. Notification tests mock the provider; they do not send email or prove production delivery. A repeated webhook uses the same Resend idempotency key for its saved record, within the provider's idempotency window. Failed deliveries require review and retry; this function does not introduce an automatic retry queue.

## Verification before production

- Apply SQL, then test admin CRUD for events, homepage changes, and media approval.
- As a signed-out visitor, confirm only published events and approved images are readable. Confirm drafts and private receipts cannot be downloaded.
- Test public menu desktop and mobile, keyboard focus, active link, Escape, and all page links.
- Test assistance submission on the configured Turnstile hostname. Confirm the saved inbox record and actual email delivery separately.
- Test a non-admin account against write endpoints; database RLS must deny access.
- Test Events CSV with date filters and spreadsheet formula escaping.
- Run `node --check script.js`, `node --check content-management.js`, and `node tests/security.cjs`.

No production database migration, function deployment, notification email, commit, or Vercel release is performed by adding these source files.
