# Ignite Pro: plan for v2.0.1

Status: not built. Ignite 2.0.0 is Lite only and has no license checks.

## Plans

| | Lite | Pro |
|---|---|---|
| Price | Free | $5.99 per month |
| Chat, overlays, alerts, OBS control | Unlimited | Unlimited |
| Music queue size | Reasonable limit (to set) | Higher limit |
| Saved custom themes | Reasonable limit (to set) | More |
| Everything else | Same as Pro | Same as Lite |

Lite must never block a full stream. Pro adds headroom for the heavy extras only.

## Licensing

- Pro is tied to the Ignite account. A signed-in account with an active subscription unlocks Pro on every PC.
- Licensing is for the dev build only until v2.0.1. Release builds ignore it.
- The app asks the server whether the subscription is active. It caches the answer for a short time, so a
  dropped connection never turns Pro off mid-stream.
- A lapsed subscription keeps working until the end of the paid period. Then Lite limits return. Nothing is deleted.

## Payments (open)

- Recommended processor: Stripe, with a monthly price of $5.99.
- Needed before building: a Stripe account, the secret key kept on the server only, and the price ID.
- Keys never go in the repo, the app, or chat. They go in the server's environment.

## Upgrade prompts

Only Lite users see a prompt. The prompt names Pro once, in one calm line, and never blocks anything.

- Coin trigger: after 500 coins from gifts in one stream.
- Support trigger: after 25 subs or donations in one stream, across all platforms.
- Limit: at most one prompt per stream.
- Never during a live alert, a goal, or a game.
- A dismissed prompt stays dismissed for that stream.

Thresholds are proposals. Change them here before building.

## Server work

- Entitlement endpoint on the Ignite server: returns `pro: true or false` and the period end for a signed-in account.
- Stripe webhook on the server: updates the account when a subscription starts, renews, fails, or ends.
- Both live in `web/` (the server code), deployed to the server like earlier changes.

## Build order for v2.0.1

1. Stripe account, price, and server keys (you).
2. Entitlement endpoint and webhook in `web/`, tested with Stripe test mode.
3. Desktop: read the entitlement, cache it, gate the Lite limits, and show the prompt rules above.
4. Dev-build only switch, so release builds stay open until launch.
5. Release 2.0.1 after a full test run and a manual check of the prompt rules.
