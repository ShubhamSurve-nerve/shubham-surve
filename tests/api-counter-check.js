// Usage: node api-counter-check.js [requests-per-api 1-500] [batch-size 1-100]; the server must run with WORKER_DIAGNOSTICS=true.
const http = require('http');
const fs = require('fs');
const path = require('path');

require('dotenv').config({ path: path.join(__dirname, '..', 'config.env') });

const port = Number(process.env.PORT) || 3001;
const healthJsonPath = process.env.HEALTH_JSON_PATH;
const flushWaitMs = 20000;
const apis = [
    { name: 'getdayoffs', requestPath: '/api/getdayoffs/', healthKey: '/api/getdayoffs/' },
    { name: 'ocStockSymbols', requestPath: '/api/ocStockSymbols/', healthKey: '/api/ocStockSymbols/' },
    { name: 'getStockMap', requestPath: '/api/getStockMap/26000', healthKey: '/api/getStockMap/' },
];

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function parsePositiveInteger(value, defaultValue, maximum, label) {
    const parsedValue = value === undefined ? defaultValue : Number(value);
    if (!Number.isSafeInteger(parsedValue) || parsedValue < 1 || parsedValue > maximum) {
        throw new Error(`${label} must be an integer between 1 and ${maximum}.`);
    }
    return parsedValue;
}

function todayHealthDate() {
    const now = new Date();
    return `${String(now.getDate()).padStart(2, '0')}-${String(now.getMonth() + 1).padStart(2, '0')}-${now.getFullYear()}`;
}

async function readSnapshot() {
    for (let attempt = 0; attempt < 5; attempt += 1) {
        try {
            return JSON.parse(fs.readFileSync(healthJsonPath, 'utf8'));
        } catch (error) {
            if (error.code === 'ENOENT') return {};
            await sleep(200);
        }
    }
    return null;
}

function get200Count(snapshot, workerName, healthKey) {
    return Number(snapshot?.apiErrors?.[workerName]?.[healthKey]?.GET_200) || 0;
}

function requestApi(requestPath) {
    return new Promise((resolve, reject) => {
        const request = http.request({
            host: 'localhost',
            port,
            path: requestPath,
            method: 'GET',
            agent: false,
            headers: { Accept: 'application/json', Connection: 'close' },
        }, (response) => {
            const workerName = response.headers['x-cluster-worker'];
            response.resume();
            response.on('end', () => resolve({ statusCode: response.statusCode, workerName }));
        });

        request.setTimeout(15000, () => request.destroy(new Error('Request timed out.')));
        request.on('error', reject);
        request.end();
    });
}

function compare(before, after, expected, sameDate, today) {
    if (!after || after.date !== today) {
        return { ok: false, rows: [], problems: [`health.json date is ${after?.date ?? 'missing'}, expected ${today}`] };
    }
    const problems = [];
    const rows = [];
    for (const api of apis) {
        const workers = new Set([...Object.keys(expected[api.name]), ...Object.keys(after.apiErrors || {})]);
        let expectedTotal = 0;
        let observedTotal = 0;
        for (const workerName of workers) {
            const want = expected[api.name][workerName] || 0;
            const baseline = sameDate ? get200Count(before, workerName, api.healthKey) : 0;
            const seen = get200Count(after, workerName, api.healthKey) - baseline;
            expectedTotal += want;
            observedTotal += seen;
            if (want !== seen) problems.push(`${api.name} on ${workerName}: expected ${want}, observed ${seen}`);
        }
        rows.push(`${api.name}: expected ${expectedTotal}, observed ${observedTotal}`);
    }
    return { ok: problems.length === 0, rows, problems };
}

async function main() {
    const requestsPerApi = parsePositiveInteger(process.argv[2], 20, 500, 'Requests per API');
    const batchSize = parsePositiveInteger(process.argv[3], 10, 100, 'Batch size');
    const today = todayHealthDate();
    const before = await readSnapshot();
    if (!before) throw new Error(`Cannot read ${healthJsonPath}.`);
    const sameDate = before.date === today;
    if (!sameDate) console.log(`health.json date is ${before.date}; today is ${today}. Baseline treated as 0.`);

    const expected = {};
    const failures = [];
    const statusCounts = {};
    let responses = 0;
    let missingWorkerHeader = false;

    for (const api of apis) {
        expected[api.name] = {};
        for (let sent = 0; sent < requestsPerApi; sent += batchSize) {
            const size = Math.min(batchSize, requestsPerApi - sent);
            const results = await Promise.all(Array.from({ length: size }, () =>
                requestApi(api.requestPath).catch((error) => ({ error: error.message }))
            ));
            for (const result of results) {
                if (result.error) {
                    failures.push(`${api.name}: ${result.error}`);
                    continue;
                }
                responses += 1;
                statusCounts[result.statusCode] = (statusCounts[result.statusCode] || 0) + 1;
                if (!result.workerName) missingWorkerHeader = true;
                if (result.statusCode === 200 && result.workerName) {
                    expected[api.name][result.workerName] = (expected[api.name][result.workerName] || 0) + 1;
                } else {
                    failures.push(`${api.name}: HTTP ${result.statusCode} from ${result.workerName || 'unknown worker'}`);
                }
            }
        }
    }
    if (responses === 0) throw new Error(`No response from localhost:${port}. Is the server running?`);

    const deadline = Date.now() + flushWaitMs;
    let report = compare(before, await readSnapshot(), expected, sameDate, today);
    while (!report.ok && Date.now() < deadline) {
        await sleep(500);
        report = compare(before, await readSnapshot(), expected, sameDate, today);
    }

    console.log(`Responses by status: ${JSON.stringify(statusCounts)}`);
    report.rows.forEach((row) => console.log(row));
    const problems = [
        ...(missingWorkerHeader ? ['X-Cluster-Worker header missing: restart the server with WORKER_DIAGNOSTICS=true.'] : []),
        ...failures,
        ...report.problems,
    ];
    if (problems.length === 0) {
        console.log('PASS: every API counter matches its successful responses, per worker.');
        return;
    }
    console.error('FAIL:');
    problems.slice(0, 10).forEach((problem) => console.error(`  ${problem}`));
    if (problems.length > 10) console.error(`  ...and ${problems.length - 10} more`);
    process.exitCode = 1;
}

main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
});
