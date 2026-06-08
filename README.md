# uuid-818-repro

End-to-end check that `crypto.randomUUID()` events from the **CDN-bundled** `aws-rum-web` build at a pinned commit successfully ingest into CloudWatch RUM.

Context: [aws-observability/aws-rum-web#818](https://github.com/aws-observability/aws-rum-web/pull/818) was reverted after the CDN smoke job failed. The CDN smoke job had been failing intermittently before #818 too, so we want to verify directly whether the change actually breaks ingestion.

## What it does

1. Clones `aws-rum-web` at a pinned commit (default `493469e` — the #818 merge on `main`) and bundles `cwr.js` via esbuild
2. Creates a throwaway CW RUM app monitor (`uuid-818-repro`, `domain=localhost`), Cognito identity pool, and unauth IAM role with `rum:PutRumEvents` on that monitor
3. Generates `bundle/index.html` that loads `cwr.js` against the throwaway monitor
4. You serve `bundle/`, open it in a browser → the bundle sends real events to the prod RUM dataplane
5. `verify.ts` polls `GetAppMonitorData` via the AWS SDK to confirm event ingestion
6. `teardown.ts` deletes everything

## Prereqs

- Node 20+
- AWS credentials with permission to manage RUM, Cognito, and IAM in the target account. Suggested: a sandbox/personal Isengard account, exported as `AWS_PROFILE` + `AWS_REGION`.

## Run it

```bash
npm i

# 1. build cwr.js from the pinned commit (default 493469e)
npm run build
# or pin a different commit:
COMMIT=<sha> npm run build

# 2. create AWS resources + bundle/index.html
npm run setup

# 3. serve bundle/ at http://localhost:9876
npm run serve

# 4. open http://localhost:9876 in Chrome — leave it open ~10s,
#    then in DevTools → Network, copy any event.id from a PutRumEvents POST body

# 5. verify the event landed in CW RUM
npm run verify -- <event-id>

# 6. clean up
npm run teardown
```

## Files

- `scripts/build.sh` — clones + builds `cwr.js`
- `scripts/setup.ts` — provisions AWS resources, writes `.repro-state.json` + `bundle/index.html`
- `scripts/verify.ts` — polls `GetAppMonitorData` for an event id
- `scripts/teardown.ts` — destroys AWS resources

## Results (2026-06-08)

Ran end-to-end against a sandbox AWS account at the default pinned commit `493469e` (the PR #818 merge on `main`). Eight events ingested within seconds across the same event types the failing CDN smoke job couldn't find, in the expected chronological order:

| event_timestamp (UTC) | event_type | event_id |
|---|---|---|
| 13:25:30 | `cumulative_layout_shift_event` | `c5b53043-5313-449a-9a89-3d8f9e467eb9` |
| 13:25:30 | `performance_resource_event` | `1c248059-c971-48fc-b871-2b7e462bc154` |
| 13:25:31 | `cumulative_layout_shift_event` | `662d3d9b-7549-4968-86a0-d696f5240d73` |
| 13:25:31 | `performance_resource_event` | `a2051890-0237-40fa-8462-b467fa9fc743` |
| 13:25:38 | `first_input_delay_event` | `e11eb89c-f6e5-484e-be3b-a74cc8782fda` |
| 13:25:38 | `interaction_to_next_paint_event` | `445ff42c-b569-4a39-851b-0591db027740` |
| 13:25:38 | `largest_contentful_paint_event` | `8724a406-dd2d-48ee-965e-23b3bc5b60b1` |
| 13:25:41 | `js_error_event` | `b606220e-db6a-4ebd-bb70-e23322331807` |

```
$ npm run verify -- <event-id>
✔ event ingested (attempt 1/12)
  id:   <event-id>
  type: com.amazon.rum.<one of the event types listed above>
```

**Conclusion:** PR #818 does not break CW RUM ingestion. The CDN smoke failure that triggered the revert had been recurring before #818 — same "Event X not ingested" symptom on commit `ec6b9ada` (run 25045168670, 2026-04-28, three days before #818 was opened). The smoke flakiness is unrelated to the `crypto.randomUUID()` change.
