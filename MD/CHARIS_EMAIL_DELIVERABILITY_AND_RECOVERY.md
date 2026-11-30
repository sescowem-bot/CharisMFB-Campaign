# Charis email delivery recovery and sender-domain protection

## Delivery recovery rules

- A provider-accepted message is not automatically delivered. Reconcile its provider message ID before considering another send.
- A network-uncertain result is never retried automatically. Check SendByte first.
- Pending recipients have not yet been claimed by the delivery worker. Use **Process pending recipients** to advance the queue in bounded batches.
- A definite preparation failure or rate-limit rejection can be retried.
- A SendByte hard bounce, complaint, unsubscribe, or suppressed-recipient response is blocked locally and must not be retried.
- A SendByte soft bounce is a final temporary failure. It is recorded separately from a hard bounce and may be manually retried after staff review.
- A retry increments the recipient attempt number and uses a fresh idempotency key. A previous provider message ID is kept in the retry audit record.

## Email validation

The application performs these checks before dispatch:

1. Syntax validation: catches malformed addresses.
2. DNS mail-routing validation: checks MX records and, where no MX record is published, the RFC implicit-MX A/AAAA fallback.
3. Provider feedback: SendByte hard bounces, complaints and suppression responses are stored in the Charis suppression list.

A valid MX or A/AAAA record proves only that the domain has a mail route. It does **not** prove that an individual mailbox exists, is active, or belongs to the intended customer. Mailbox existence is confirmed only by a customer-controlled verification flow or a definitive provider delivery response. SMTP VRFY/RCPT probing is deliberately not used.

Invalid and inconclusive addresses are marked on the contact record. The dispatcher rechecks DNS and blocks invalid or inconclusive addresses instead of repeatedly submitting them to the provider.

## SendByte API keys

For least privilege, use separate keys:

- `SENDBYTE_API_KEY`: production sending key with `send_only` scope.
- `SENDBYTE_READ_API_KEY`: optional read key with `read_only` scope for GET /v1/emails/{id} reconciliation.

Do not place either key in client-side code or commit it to Git. If the read-only key is not configured, reconciliation falls back to `SENDBYTE_API_KEY`; that key must then have read permission for reconciliation to work.

## Sender-domain protection

Recommended approach for Charis:

1. Use a bank-controlled sending subdomain such as `updates.charismfb.com` for campaign traffic. Keep the bank's primary domain and critical transactional mail separate where possible.
2. Add that exact subdomain in SendByte and copy the exact SPF, DKIM and DMARC DNS records generated for the domain. Do not guess selector names or record values.
3. Publish the SPF record exactly as supplied. A hostname must have one SPF TXT record; if one already exists, merge the provider's include into the existing record instead of publishing a second SPF record.
4. Publish the SendByte DKIM TXT record exactly as supplied. Do not publish duplicate or conflicting DKIM keys at the same selector.
5. Publish a DMARC TXT record at the matching `_dmarc` host. Start with monitoring (`p=none`) while reviewing aggregate reports using a real mailbox controlled by Charis. Move to `quarantine` and then `reject` only after all legitimate senders are aligned and reviewed.
6. Verify the domain in SendByte, then connect and verify the same domain in Charis Administration. The app requires both provider verification and the Charis sender-domain link.
7. Start with small, expected customer batches. Monitor hard bounces, soft bounces, complaints, unsubscribes and provider delivery. Do not keep retrying a hard-bounced or suppressed address.

Do not delete or replace existing bank DNS records without the bank's DNS administrator confirming what they serve. SPF, DKIM and DMARC changes affect every sender using the domain.

## Operational review

Before a production campaign:

- Validate the imported contact page and resolve invalid/inconclusive addresses.
- Confirm consent and suppression status.
- Confirm the sending domain remains verified.
- Send a small internal test to bank-controlled mailboxes.
- Review the provider event timeline and confirm webhook delivery.
- Export the campaign report only after refreshing the provider reconciliation results.


## Webhook recovery (separate from customer email retry)

The SendByte webhook should point to:

`https://charismfbcampaign.vercel.app/api/email/webhooks/sendbyte`

After the repaired application is deployed:

1. List the SendByte webhook endpoints and confirm this exact URL is registered.
2. Confirm `disabled=false` and `auto_disabled=false`. If it was automatically disabled after consecutive failures, re-enable it after the endpoint is healthy.
3. Confirm the subscription includes at least `email.sent`, `email.delivered`, `email.bounced`, `email.complained`, `email.opened`, `email.clicked`, and `email.unsubscribed`.
4. Inspect webhook delivery history. Replay failed webhook **deliveries** after the endpoint is healthy. Replaying a webhook delivery re-sends the event notification; it does not send the customer email again.
5. Use the Campaign Delivery Details **Reconcile with SendByte** action to backfill the provider's stored event timeline if a callback was missed.

Keep the webhook signing secret in the production environment as `SENDBYTE_WEBHOOK_SECRET`. Do not paste it into GitHub, SQL, chat, or browser code.
