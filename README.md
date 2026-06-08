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
