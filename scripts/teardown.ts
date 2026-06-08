import { existsSync, readFileSync, unlinkSync } from 'node:fs';
import { resolve } from 'node:path';
import {
    CognitoIdentityClient,
    DeleteIdentityPoolCommand,
} from '@aws-sdk/client-cognito-identity';
import {
    IAMClient,
    DeleteRolePolicyCommand,
    DeleteRoleCommand,
} from '@aws-sdk/client-iam';
import {
    RUMClient,
    DeleteAppMonitorCommand,
} from '@aws-sdk/client-rum';

const ROOT = resolve(import.meta.dirname, '..');
const STATE_FILE = resolve(ROOT, '.repro-state.json');

if (!existsSync(STATE_FILE)) {
    console.error(`✗ no state file at ${STATE_FILE} — nothing to tear down`);
    process.exit(1);
}

const state = JSON.parse(readFileSync(STATE_FILE, 'utf8')) as {
    region: string;
    name: string;
    monitorId: string;
    identityPoolId: string;
    roleArn: string;
    roleName: string;
};
const { region, name, identityPoolId, roleName } = state;

const cognito = new CognitoIdentityClient({ region });
const iam = new IAMClient({ region });
const rum = new RUMClient({ region });

const tryDelete = async (label: string, fn: () => Promise<unknown>) => {
    try {
        await fn();
        console.log(`✔ ${label}`);
    } catch (err) {
        console.warn(`⚠ ${label} — ${(err as Error).message}`);
    }
};

await tryDelete('app monitor', () =>
    rum.send(new DeleteAppMonitorCommand({ Name: name }))
);
await tryDelete('role inline policy', () =>
    iam.send(
        new DeleteRolePolicyCommand({
            RoleName: roleName,
            PolicyName: 'put-rum-events',
        })
    )
);
await tryDelete('IAM role', () =>
    iam.send(new DeleteRoleCommand({ RoleName: roleName }))
);
await tryDelete('Cognito identity pool', () =>
    cognito.send(
        new DeleteIdentityPoolCommand({ IdentityPoolId: identityPoolId })
    )
);

unlinkSync(STATE_FILE);
console.log('\n✔ teardown complete');
