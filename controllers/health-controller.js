/*
Health counters: the cluster primary is the only writer of data/health.json.
- Landing and API-error calls send an event: workers via process.send; the primary applies it directly.
- The primary's 'message' listener applies worker events to healthState in memory (applyHealthEvent).
- Every 5 s, and on normal exit, flushHealthState writes a snapshot to data/health.json.tmp and renames it over data/health.json. It writes only when healthDirty is set.
- ensureHealthDate resets the state when the date (DD-MM-YYYY) changes.
- readHealthData returns the saved file for /health, or {} on error.
- initHealth(logger) runs once from stock-controller.js. It sets errLog. In the primary it loads the saved state and starts the listener, the flush timer and the exit hook. It does nothing in dev or in workers.
- ENV=dev: no events are sent and nothing is written.
- Loss window: an abrupt kill can lose up to 5 s of counts.
- Known gap: a corrupt health.json reads as {}, so the next flush can overwrite that day's totals.
*/

const fs = require('fs');
const cluster = require('cluster');
let errLog = console.error;

const env = process.env.ENV;
// Only the cluster primary writes health.json; workers send events and never touch the file.
const healthJsonPath = process.env.HEALTH_JSON_PATH;
let healthState = null;
let healthDirty = false;


/**
 * @returns {string|null} Returns the current date in DD-MM-YYYY format, or null on error.
 */
function getHealthDate() {
    try {
        const now = new Date();
        return `${String(now.getDate()).padStart(2, '0')}-${String(now.getMonth() + 1).padStart(2, '0')}-${now.getFullYear()}`;
    } catch (error) {
        errLog('Error occurred in getHealthDate: ' + error);
        return null;
    }
}

/**
 * @description Ensures that the healthState has the current date. If the date has changed, it resets the state.
 * @returns {void}
*/

function ensureHealthDate() {
    try {
        const today = getHealthDate();
        if (!today || healthState.date === today) return;
        healthState = { date: today, userLandings: {}, apiErrors: {} };
        healthDirty = true;
    } catch (error) {
        errLog('Error occurred in ensureHealthDate: ' + error);
    }
}

/**
 * @description Retrieves the object at the specified key from the parent object, creating it if it doesn't exist.
 * @param {Object} parent - The parent object.
 * @param {string} key - The key to retrieve or create.
 * @returns {Object} The object at the specified key.
 */
function getOrCreate(parent, key) {
    try {
        if (!parent[key]) parent[key] = {};
        return parent[key];
    } catch (error) {
        errLog('Error occurred in getOrCreate: ' + error);
        return {};
    }
}

/**
 * @description Applies a health event to the current health state.
 * @param {Object} event - The health event to apply.
 * @returns {void}
 */
function applyHealthEvent(event) {
    try {
        ensureHealthDate();
        const stamp = new Date().toISOString();
        if (event.kind === 'landing') {
            const landings = getOrCreate(healthState.userLandings, event.worker);
            landings[event.landingType] = (landings[event.landingType] || 0) + 1;
            landings.lastUpdated = stamp;
        } else {
            const workerErrors = getOrCreate(healthState.apiErrors, event.worker);
            const statusCounts = getOrCreate(workerErrors, event.apiPath);
            statusCounts[event.statusKey] = (statusCounts[event.statusKey] || 0) + 1;
            workerErrors.lastUpdated = stamp;
        }
        healthDirty = true;
    } catch (error) {
        errLog('Error occurred in applyHealthEvent: ' + error);
    }
}

/**
 * @description Flushes the current health state to the health JSON file if it has been modified.
 * @returns {void}
 */
function flushHealthState() {
    try {
        ensureHealthDate();
        if (!healthDirty) return;
        // Write-then-rename: readers see the previous or the new complete file, never a partial one.
        fs.writeFileSync(`${healthJsonPath}.tmp`, JSON.stringify(healthState, null, 4), 'utf8');
        fs.renameSync(`${healthJsonPath}.tmp`, healthJsonPath);
        healthDirty = false;
    } catch (error) {
        errLog('Error occurred in flushHealthState: ' + error);
    }
}
/**
 * @description Reads the health data from the health JSON file.
 * @returns {Object} The parsed health data, or an empty object if the file doesn't exist or an error occurs.
 */
function readHealthData() {
    try {
        return JSON.parse(fs.readFileSync(healthJsonPath, 'utf8'));
    } catch (error) {
        if (error.code !== 'ENOENT') errLog('Error occurred in readHealthData: ' + error);
        return {};
    }
}
/**
 * @description Sends a health event to be applied to the health state.
 * @param {Object} event - The health event to send.
 * @returns {void}
 */
function sendHealthEvent(event) {
    try {
        if (cluster.isPrimary) {
            applyHealthEvent(event);
        } else {
            // Fire-and-forget: a failed send drops one count and never fails the request.
            process.send({ healthEvent: true, ...event }, () => { });
        }
    } catch (error) {
        errLog('Error occurred in sendHealthEvent: ' + error);
    }
}

/**
 * @description Writes a user landing event to the health JSON.
 * @param {string} workerName - The name of the worker.
 * @param {string} landingType - The type of landing.
 * @returns {void}
 */
function writeUserLandingsToHealthJson(workerName = 'default_worker', landingType = '') {
    try {
        if (env == 'dev') return;
        sendHealthEvent({ kind: 'landing', worker: workerName, landingType });
    } catch (error) {
        errLog('Error occurred in writeUserLandingsToHealthJson: ' + error);
    }
}

/**
 * @description Writes an API error event to the health JSON.
 * @param {string} workerName - The name of the worker.
 * @param {string} apiPath - The API path that encountered an error.
 * @param {string} statusKey - The status key of the error.
 * @returns {void}
 */
function writeApiErrorsToHealthJson(workerName = 'default_worker', apiPath = '', statusKey = '') {
    try {
        if (env == 'dev') return;
        sendHealthEvent({ kind: 'api', worker: workerName, apiPath, statusKey });
    } catch (error) {
        errLog('Error occurred in writeApiErrorsToHealthJson: ' + error);
    }
}

/**
 * @description Initializes the health monitoring system.
 * @param {Function} logger - The error logging function.
 * @returns {void}
 */
function initHealth(logger) {
    errLog = logger;
    try {
        if (env == 'dev') return;
        if (!cluster.isPrimary) return;

        const saved = readHealthData();
        healthState = { date: saved.date, userLandings: saved.userLandings || {}, apiErrors: saved.apiErrors || {} };
        cluster.on('message', (worker, message) => {
            if (message && message.healthEvent) applyHealthEvent(message);
        });
        // A primary crash loses at most one flush interval (5 s) of increments.
        setInterval(flushHealthState, 5000).unref();
        process.on('exit', flushHealthState);
    } catch (error) {
        errLog('Error occurred in initHealth: ' + error);
    }
}

module.exports = {
    initHealth,
    readHealthData,
    writeUserLandingsToHealthJson,
    writeApiErrorsToHealthJson,
};
