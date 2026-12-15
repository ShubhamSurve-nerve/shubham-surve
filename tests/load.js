const http = require('http');
const fs = require('fs');
const path = require('path');

require('dotenv').config({ path: path.join(__dirname, '..', 'config.env') });

const healthJsonPath = process.env.HEALTH_JSON_PATH;
const healthFlushWaitMs = 20000; // health.json is flushed every 5 s
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const targets = [
	{
		name: 'strategybot',
		landingType: 'STRATEGY',
		url: 'http://localhost:3001/strategybot/?SLT=N3RV32o18&Theme=dark&Mode=web',
	},
	{
		name: 'alert',
		landingType: 'PRICEALERT',
		url: 'http://localhost:3001/alert/?SLT=N3RV32o18&Theme=dark&Mode=web',
	},
	{
		// rh=Y returns before the external validation API; this route ignores __loadProbe.
		name: 'payoff',
		landingType: 'PAYOFF',
		url: 'http://localhost:3001/?OTT=N3RV32o18&Flag=B&rh=Y&Theme=dark&Mode=web&View=',
	},
];

function parsePositiveInteger(value, defaultValue, maximum, label) {
	const parsedValue = value === undefined ? defaultValue : Number(value);
	if (!Number.isSafeInteger(parsedValue) || parsedValue < 1 || parsedValue > maximum) {
		throw new Error(`${label} must be an integer between 1 and ${maximum}.`);
	}
	return parsedValue;
}

function readHealthSnapshot() {
	const contents = fs.readFileSync(healthJsonPath, 'utf8');
	return JSON.parse(contents);
}

function getLandingTotal(snapshot, landingType) {
	return Object.values(snapshot.userLandings || {}).reduce((total, workerCounts) => total + (Number(workerCounts?.[landingType]) || 0), 0);
}

function getTargetDeltas(before, after) {
	const sameDate = before.date === after.date;
	return Object.fromEntries(targets.map(({ name, landingType }) => {
		const baseline = sameDate ? getLandingTotal(before, landingType) : 0;
		return [name, getLandingTotal(after, landingType) - baseline];
	}));
}

function pickRandomTarget() {
	return targets[Math.floor(Math.random() * targets.length)];
}

function requestWorkerIdentity() {
	return new Promise((resolve, reject) => {
		const request = http.request('http://localhost:3001/health', {
			method: 'GET',
			agent: false,
			headers: { Connection: 'close' },
		}, (response) => {
			const workerName = response.headers['x-cluster-worker'];
			response.resume();
			response.on('end', () => {
				if (workerName) resolve(workerName);
				else reject(new Error('Worker identity header is missing. Restart with WORKER_DIAGNOSTICS=true.'));
			});
		});

		request.setTimeout(15000, () => request.destroy(new Error('Worker identity preflight timed out.')));
		request.on('error', reject);
		request.end();
	});
}

function requestLanding(target, requestNumber) {
	const requestUrl = new URL(target.url);
	// This unknown query key makes the route count the landing then return before calling the external validation API.
	requestUrl.searchParams.set('__loadProbe', String(requestNumber));

	return new Promise((resolve, reject) => {
		const request = http.request(requestUrl, {
			method: 'GET',
			agent: false,
			headers: {
				Accept: 'text/html',
				'Cache-Control': 'no-cache',
				Connection: 'close',
			},
		}, (response) => {
			const workerName = response.headers['x-cluster-worker'];
			response.resume();
			response.on('end', () => resolve({
				statusCode: response.statusCode,
				workerName,
			}));
		});

		request.setTimeout(15000, () => request.destroy(new Error('Request timed out.')));
		request.on('error', reject);
		request.end();
	});
}

async function main() {
	const requestCount = parsePositiveInteger(process.argv[2], 2000, 10000, 'Request count');
	const concurrency = parsePositiveInteger(process.argv[3], Math.min(requestCount, 100), 1000, 'Batch size');
	const before = readHealthSnapshot();
	const now = new Date();
	const currentDate = `${String(now.getDate()).padStart(2, '0')}-${String(now.getMonth() + 1).padStart(2, '0')}-${now.getFullYear()}`;

	if (process.env.ENV !== 'dev' && before.date !== currentDate && !process.argv.includes('--allow-date-reset')) {
		throw new Error(`health.json date is ${before.date}, but today is ${currentDate}. Requests will reset daily counters. Re-run with --allow-date-reset only if that reset is intended.`);
	}
	await requestWorkerIdentity();

	const statusCounts = {};
	const workerResponseCounts = {};
	const sentByTarget = Object.fromEntries(targets.map(({ name }) => [name, 0]));
	const completedByTarget = Object.fromEntries(targets.map(({ name }) => [name, 0]));
	const failures = [];
	let failureCount = 0;
	let requestsSent = 0;
	let completed = 0;
	let nextRequestNumber = 1;
	let lastProgressAt = Date.now();
	let lastProgressCompleted = 0;

	const startedAt = Date.now();
	while (nextRequestNumber <= requestCount) {
		const batchStart = nextRequestNumber;
		const batchEnd = Math.min(batchStart + concurrency - 1, requestCount);
		nextRequestNumber = batchEnd + 1;
		const batchSize = batchEnd - batchStart + 1;
		const runners = Array.from({ length: batchSize }, async (_, index) => {
			const requestNumber = batchStart + index;
			const target = pickRandomTarget();
			requestsSent += 1;
			sentByTarget[target.name] += 1;
			try {
				const { statusCode, workerName } = await requestLanding(target, requestNumber);
				completed += 1;
				completedByTarget[target.name] += 1;
				statusCounts[statusCode] = (statusCounts[statusCode] || 0) + 1;
				if (workerName) {
					workerResponseCounts[workerName] = (workerResponseCounts[workerName] || 0) + 1;
				}
			} catch (error) {
				failureCount += 1;
				if (failures.length < 5) failures.push(`${target.name}: ${error.message}`);
			}

			const now = Date.now();
			if (now - lastProgressAt >= 1000) {
				const intervalCompleted = completed - lastProgressCompleted;
				console.log(`[PROGRESS] sent ${requestsSent}/${requestCount}, received ${completed}/${requestCount}, in-flight ${requestsSent - completed}, failed ${failureCount}; ${intervalCompleted} received in the last second`);
				lastProgressAt = now;
				lastProgressCompleted = completed;
			}
		}
		);
		await Promise.all(runners);
	}
	const elapsedSeconds = Math.max((Date.now() - startedAt) / 1000, 0.001);
	let after = readHealthSnapshot();
	let deltas = getTargetDeltas(before, after);
	const flushDeadline = Date.now() + healthFlushWaitMs;
	while (targets.some(({ name }) => deltas[name] !== completedByTarget[name]) && Date.now() < flushDeadline) {
		await sleep(500);
		after = readHealthSnapshot();
		deltas = getTargetDeltas(before, after);
	}
	const workersHit = Object.keys(workerResponseCounts);
	const totalDelta = Object.values(deltas).reduce((total, count) => total + count, 0);

	console.log(`Targets: ${targets.map(({ name }) => name).join(', ')}; picked at random per request`);
	console.log(`Requests: ${requestCount}; batch size: ${concurrency}`);
	console.log(`Responses: ${completed}/${requestCount} in ${elapsedSeconds.toFixed(2)}s (${(completed / elapsedSeconds).toFixed(1)} requests/s)`);
	console.log(`HTTP statuses: ${JSON.stringify(statusCounts)}`);
	console.log(`Responses by worker: ${JSON.stringify(workerResponseCounts)}`);
	console.log(`Health date: ${before.date} -> ${after.date}`);
	console.log('Landing counter delta by target:');
	targets.forEach(({ name, landingType }) => console.log(`  ${name} (${landingType}): sent ${sentByTarget[name]}, received ${completedByTarget[name]}, counter delta ${deltas[name]}`));
	console.log(`Total counter delta: ${totalDelta}; completed responses: ${completed}`);

	if (workersHit.length >= 2) {
		console.log(`PASS: requests reached ${workersHit.length} workers.`);
	} else {
		console.error(`FAIL: requests reached only ${workersHit.length} worker(s); expected at least 2.`);
		process.exitCode = 1;
	}

	if (completed !== requestCount || failureCount) {
		console.error(`Request failures: ${failureCount}. ${failures.join(' | ')}`);
		process.exitCode = 1;
	}

	const mismatched = targets.filter(({ name }) => deltas[name] !== completedByTarget[name]).map(({ name }) => name);
	if (mismatched.length) {
		console.warn(`Counter delta differs from completed requests for ${mismatched.join(', ')}. Check for lost updates, other concurrent traffic, or a date reset during the test.`);
	}

	console.log('The probe increments the landing counters in health.json; it does not restore the previous values.');
}

main().catch((error) => {
	console.error(error.message);
	console.error('Usage: node load.js [request-count: 1-10000] [batch-size: 1-1000] [--allow-date-reset]');
	process.exitCode = 1;
});
