# Charis Supabase migration execution and reconciliation record

Last checked: 1 December 2026
Project: `iulkypvefajthcefknun` (Charis MFB)

## Operating rule

A SQL migration is not complete merely because its file exists in Git. Before calling a database change complete:

1. Inspect the live schema and the remote migration ledger.
2. Review the SQL for data changes, destructive operations, permissions, RLS and security-definer usage.
3. Apply the migration to the intended Supabase project.
4. Verify the resulting objects, grants and relevant data invariants with read-only SQL.
5. Record the migration name, remote version, execution result and verification.
6. Never replay an old migration simply because it is absent from the ledger; first establish whether its effects are already present.

## Remote migration ledger observed

The live Supabase migration ledger returned these entries:

| Remote version | Name |
|---|---|
| 20261130104233 | charis_retry_and_email_validation_093 |
| 20261130104513 | charis_email_validation_permission_guard_094 |
| 20261130104912 | charis_revalidate_before_dns_retry_095 |
| 20261130134125 | charis_sendbyte_provider_consolidation_088 |
| 20261130212810 | charis_professional_campaign_reporting_096 |
| 20261130213511 | charis_campaign_reporting_dedup_097 |
| 20261201201927 | charis_batch_scoped_recovery_098 |

The ledger contains seven entries. This is not proof that only seven historical SQL files have ever been executed.

## Historical schema effects verified but absent from the ledger

The following objects/effects were present in the live schema despite no matching entry in the ledger:

- 060: `charis_direct_delivery_events_060` and `charis_direct_event_060(...)`.
- 082: `delivery_batch` column, `charis_direct_delivery_batch_082` constraint and `charis_direct_settings_save(...)`.
- 085: `charis_zoho_email_suppressions` table.
- 092: `campaign_analytics_legacy_092(...)` and the SendByte provider constraint on direct delivery events.

These are marked **schema effect verified / migration-ledger entry absent**. Their exact execution method and date cannot be inferred from the live schema alone. Do not rerun these files without a line-by-line idempotency and data-change review.

The live schema also contained the 093 retry RPC, 094 contact-validation permission RPC and 096/097 reporting RPCs.

## Migration 098 — batch-scoped recovery

- File: `supabase/migrations/098_charis_batch_scoped_recovery.sql`
- Remote migration name: `charis_batch_scoped_recovery_098`
- Remote version: `20261201201927`
- Result: applied successfully to the live Charis project.
- Verification: function `public.charis_direct_claim_batch_098(uuid,uuid,smallint)` exists.
- Security: `SECURITY INVOKER`; `service_role` can execute; `authenticated` cannot execute.
- The function only claims pending recipients in the requested group and preserves the earlier-group ordering rule.
- This migration did not send email or modify existing customer/contact rows.

## Email deliverability baseline observed

The live records were checked using normalized email addresses:

| Measure | Count |
|---|---:|
| Unique bounced addresses | 12 |
| Unique preparation-failure addresses | 14 |
| Bounced addresses already on `email_suppressions` | 12 |
| SendByte bounce events | 17 |
| Unique recipients represented by those events | 12 |
| Contacts marked invalid | 0 |
| Contacts with email not yet checked | 74 |
| Contacts with a valid email check | 49 |

Preparation failures are not provider-confirmed bounces. The historical records with generic `preparation_failed` do not contain a specific cause, so the report must not invent one. The deliverability report uses the existing suppression, contact-validation and recipient records; no new SQL migration is required for that report UI.

## Follow-up reconciliation

The repository contains additional historical migrations not represented in the remote ledger. Reconcile them individually against live tables, columns, constraints, functions, policies and data effects before applying or repairing migration history. Some old migrations include data updates or provider-configuration deletion; blind replay is unsafe.


## Migration 099 — retry from completed campaigns

- File: `supabase/migrations/099_charis_retry_completed_campaigns.sql`
- Remote migration name: `charis_retry_completed_campaigns_099`
- Remote version: `20261201202916`
- Result: applied successfully to the live Charis project.
- The existing retry RPC now permits a completed email campaign to be reopened only when at least one selected recipient is an eligible definitive failure.
- Reopening to `queued` and requeueing the recipient happen atomically while the campaign row is locked.
- Completed campaigns with any unresolved `sending` or `unknown` recipient are rejected. Staff must reconcile those provider outcomes first.
- Only the explicitly retryable failure codes are eligible, retry attempts remain capped at five, and transient DNS-validation failures require a fresh valid check within 24 hours.
- Accepted, delivered, uncertain, hard-bounced, suppressed and invalid recipients are not requeued.
- Verification: migration ledger entry exists; RPC is SECURITY DEFINER with empty search_path; `service_role` can execute; `authenticated` cannot execute.
- Regression coverage: `tests/charis-099-completed-campaign-retry.test.mjs`.
