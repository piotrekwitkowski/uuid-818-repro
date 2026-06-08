import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
    RUMClient,
    GetAppMonitorDataCommand,
} from '@aws-sdk/client-rum';

const ROOT = resolve(import.meta.dirname, '..');
const STATE_FILE = resolve(ROOT, '.repro-state.json');

const eventId = process.argv[2];
if (!eventId) {
    console.error('usage: npm run verify -- <event-id>');
    process.exit(1);
}

const state = JSON.parse(readFileSync(STATE_FILE, 'utf8')) as {
    region: string;
    name: string;
};
const rum = new RUMClient({ region: state.region });

const fetchEvents = async () => {
    const seen: { id: string; type: string }[] = [];
    let nextToken: string | undefined;
    do {
        const out = await rum.send(
            new GetAppMonitorDataCommand({
                Name: state.name,
                TimeRange: { After: Date.now() - 30 * 60 * 1000 },
                NextToken: nextToken,
            })
        );
        for (const raw of out.Events ?? []) {
            const evt = JSON.parse(raw);
            seen.push({ id: evt.event_id, type: evt.event_type });
        }
        nextToken = out.NextToken;
    } while (nextToken);
    return seen;
};

const POLL_INTERVAL_MS = 10_000;
const MAX_ATTEMPTS = 12; // 2 min — RUM ingest lag is usually well under that

console.log(
    `→ polling app monitor "${state.name}" in ${state.region} for event ${eventId}`
);
for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    const events = await fetchEvents();
    const match = events.find((e) => e.id === eventId);
    if (match) {
        console.log(
            `\n✔ event ingested (attempt ${attempt}/${MAX_ATTEMPTS})`
        );
        console.log(`  id:   ${match.id}`);
        console.log(`  type: ${match.type}`);
        console.log(`  total events visible: ${events.length}`);
        process.exit(0);
    }
    console.log(
        `  attempt ${attempt}/${MAX_ATTEMPTS}: ${events.length} events seen, ${eventId} not yet present`
    );
    if (attempt < MAX_ATTEMPTS) {
        await new Promise((r) => setTimeout(r, POLL_INTERVAL_MS));
    }
}

console.error(
    `\n✗ event ${eventId} did not appear after ${MAX_ATTEMPTS * POLL_INTERVAL_MS / 1000}s`
);
process.exit(1);
