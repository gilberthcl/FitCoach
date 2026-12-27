# ADR-0002 — AI access: on-device, user-provided key (no proxy, no server)

**Status:** Accepted (owner decision, 2026-12-27). **Supersedes ADR-0001 §6** (private proxy).
**Decider:** repository owner. **Context docs:** 04_AI_RUNTIME, 02 §security.

## Decision
FitCoach 2.0 is an **APK-only app with no external supporting infrastructure**. The AI
features call the Anthropic Messages API **directly from the app**. The **user provides
their own Anthropic API key**, which is stored **only** in the encrypted on-device store
(Android Keystore-protected data key; see ADR-0001 §5). There is **no proxy and no server**.

The owner explicitly rejected a hosted proxy. For a private, single-user personal app where
the owner supplies and controls their own key on their own device, this is an accepted
trade-off, not an oversight.

## What this changes vs ADR-0001
- The `server/` proxy component is **removed** from the architecture and the roadmap.
- The AI client lives in the app (`src/ai/`) and sends requests to `api.anthropic.com`
  directly from the WebView, using the documented browser-access header.
- Owner decision "proxy infra + Anthropic budget" (G0 §8 #3) is **resolved**: no infra;
  cost is the owner's normal Anthropic API usage on their own key.

## Security guardrails that STILL apply (unchanged by this decision)
These are preserved and tested; the no-proxy choice does **not** relax them:
1. **Key is never hardcoded, never committed, never in a build/bundle/APK, never in logs,
   telemetry, service-worker cache, or exports.** It is entered by the user at runtime.
2. **Key is stored only in the encrypted canonical store** — never plaintext `localStorage`,
   and the legacy `fc_apikey_backup` plaintext copy is eliminated (migration already skips it).
3. **Backups/exports exclude the key** (or require explicit re-entry); migration never carries it.
4. **Rotatable:** the user should use a key they can revoke/cap; the app offers clear
   key entry/replacement and never displays or transmits it except to Anthropic.
5. **Consent before transmission:** a consent screen before any health data/document is sent
   to Anthropic; the app states that data leaves the device for Anthropic and links retention
   info. Manual logging/review works with no key and no network.
6. **AI output is untrusted:** schema validation, ID/enums/limits checks, HTML sanitization,
   and documents treated as data (anti prompt-injection) — all client-side (04, 02 §8).
7. **No medical decisions:** the system prompt forbids diagnosis, dosing/titration, eligibility;
   those are enforced by deterministic guardrails regardless of transport.

## Residual risk (accepted by owner)
- A party with full access to the unlocked device could, in principle, extract the key from
  the app's runtime/store. Mitigated by Keystore protection and device lock; accepted for a
  single-user personal tool. (A proxy would have kept the key off the device entirely.)
- CORS/browser-access: direct calls rely on Anthropic's browser-access support; verified at
  implementation time, with differentiated error states for 401/403/429/5xx/timeout/offline.

## Consequences
- Simpler delivery: nothing to deploy or maintain beyond the APK.
- `src/ai/` (client, key manager, context builder, validators) replaces the planned `server/`.
- No budget/infra blocker remains for AI work; it proceeds on the user-supplied key.
