import { writeFileSync, readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import {
    CognitoIdentityClient,
    CreateIdentityPoolCommand,
    SetIdentityPoolRolesCommand,
} from '@aws-sdk/client-cognito-identity';
import {
    IAMClient,
    CreateRoleCommand,
    PutRolePolicyCommand,
} from '@aws-sdk/client-iam';
import {
    RUMClient,
    CreateAppMonitorCommand,
} from '@aws-sdk/client-rum';
import {
    STSClient,
    GetCallerIdentityCommand,
} from '@aws-sdk/client-sts';

const REGION = process.env.AWS_REGION ?? 'us-east-1';
const NAME = 'uuid-818-repro';
const ROOT = resolve(import.meta.dirname, '..');
const STATE_FILE = resolve(ROOT, '.repro-state.json');
const HTML_FILE = resolve(ROOT, 'bundle/index.html');
const BUNDLE_FILE = resolve(ROOT, 'bundle/cwr.js');

if (existsSync(STATE_FILE)) {
    console.error(
        `✗ ${STATE_FILE} already exists. Run "npm run teardown" first.`
    );
    process.exit(1);
}
if (!existsSync(BUNDLE_FILE)) {
    console.error(
        `✗ ${BUNDLE_FILE} not found. Run "npm run build" first.`
    );
    process.exit(1);
}

const sts = new STSClient({ region: REGION });
const cognito = new CognitoIdentityClient({ region: REGION });
const iam = new IAMClient({ region: REGION });
const rum = new RUMClient({ region: REGION });

const account = (await sts.send(new GetCallerIdentityCommand({}))).Account!;
console.log(`→ Account ${account}, region ${REGION}`);

console.log('→ Creating Cognito identity pool');
const pool = await cognito.send(
    new CreateIdentityPoolCommand({
        IdentityPoolName: NAME.replace(/-/g, '_'),
        AllowUnauthenticatedIdentities: true,
    })
);
const identityPoolId = pool.IdentityPoolId!;
console.log(`  ${identityPoolId}`);

const monitorArn = `arn:aws:rum:${REGION}:${account}:appmonitor/${NAME}`;
const trustPolicy = {
    Version: '2012-10-17',
    Statement: [
        {
            Effect: 'Allow',
            Principal: { Federated: 'cognito-identity.amazonaws.com' },
            Action: 'sts:AssumeRoleWithWebIdentity',
            Condition: {
                StringEquals: {
                    'cognito-identity.amazonaws.com:aud': identityPoolId,
                },
                'ForAnyValue:StringLike': {
                    'cognito-identity.amazonaws.com:amr': 'unauthenticated',
                },
            },
        },
    ],
};

console.log('→ Creating IAM unauth role');
const role = await iam.send(
    new CreateRoleCommand({
        RoleName: `${NAME}-unauth`,
        AssumeRolePolicyDocument: JSON.stringify(trustPolicy),
        Description: 'Throwaway role for uuid-818-repro',
    })
);
const roleArn = role.Role!.Arn!;
console.log(`  ${roleArn}`);

await iam.send(
    new PutRolePolicyCommand({
        RoleName: `${NAME}-unauth`,
        PolicyName: 'put-rum-events',
        PolicyDocument: JSON.stringify({
            Version: '2012-10-17',
            Statement: [
                {
                    Effect: 'Allow',
                    Action: 'rum:PutRumEvents',
                    Resource: monitorArn,
                },
            ],
        }),
    })
);

await cognito.send(
    new SetIdentityPoolRolesCommand({
        IdentityPoolId: identityPoolId,
        Roles: { unauthenticated: roleArn },
    })
);

console.log('→ Creating CloudWatch RUM app monitor');
await rum.send(
    new CreateAppMonitorCommand({
        Name: NAME,
        Domain: 'localhost',
        CwLogEnabled: false,
        AppMonitorConfiguration: {
            AllowCookies: true,
            EnableXRay: false,
            GuestRoleArn: roleArn,
            IdentityPoolId: identityPoolId,
            SessionSampleRate: 1,
            Telemetries: ['errors', 'http', 'performance'],
        },
    })
);

// CreateAppMonitor doesn't return the generated id — fetch it.
const { GetAppMonitorCommand } = await import('@aws-sdk/client-rum');
const monitor = await rum.send(new GetAppMonitorCommand({ Name: NAME }));
const monitorId = monitor.AppMonitor!.Id!;
console.log(`  ${monitorId}`);

const state = {
    region: REGION,
    name: NAME,
    monitorId,
    identityPoolId,
    roleArn,
    roleName: `${NAME}-unauth`,
};
writeFileSync(STATE_FILE, JSON.stringify(state, null, 2));

const template = `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<title>uuid-818-repro</title>
<script>
(function (n, i, v, r, s, c, x, z) {
    x = window.AwsRumClient = { q: [], n: n, i: i, v: v, r: r, c: c };
    window[n] = function (c, p) { x.q.push({ c: c, p: p }); };
    z = document.createElement('script');
    z.async = true;
    z.src = s;
    document.head.insertBefore(z, document.getElementsByTagName('script')[0]);
})('cwr',
    '${monitorId}',
    '1.0.0',
    '${REGION}',
    './cwr.js',
    {
        sessionSampleRate: 1,
        identityPoolId: '${identityPoolId}',
        guestRoleArn: '${roleArn}',
        endpoint: 'https://dataplane.rum.${REGION}.amazonaws.com',
        telemetries: ['errors', 'http', 'performance'],
        allowCookies: true,
    });
</script>
</head>
<body>
<h1>uuid-818-repro</h1>
<p>Open DevTools → Network and watch for <code>PutRumEvents</code> POSTs.</p>
<p>Copy any <code>id</code> from the request body, then run:</p>
<pre>npm run verify -- &lt;event-id&gt;</pre>
<button onclick="cwr('dispatch')">dispatch now</button>
<button onclick="undefined.foo()">trigger error</button>
</body>
</html>
`;
writeFileSync(HTML_FILE, template);

console.log('\n✔ Setup complete');
console.log(`  state:    ${STATE_FILE}`);
console.log(`  index:    ${HTML_FILE}`);
console.log('  next:     npm run serve, then open http://localhost:9876');
