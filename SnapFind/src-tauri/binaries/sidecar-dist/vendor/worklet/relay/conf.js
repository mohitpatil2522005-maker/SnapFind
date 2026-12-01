import b4a from 'b4a';
import { acquireDht, releaseDht } from './dht.js';
import { configureRelay, registerRelayLoader, relayConfigSummary } from './config.js';
import { isValidHexKey } from '../transfer/utils.js';
const MAX_ATTEMPTS = 3;
const RETRY_DELAY_MS = 5000;
const READY_TIMEOUT_MS = 8000;
function toRelayInput(entry) {
    const utc = typeof entry.utc === 'number' && Number.isFinite(entry.utc) ? entry.utc : undefined;
    return { keyHex: entry.key, host: entry.host, utcOffset: utc };
}
function isValidEntry(entry) {
    const e = entry;
    return (!!e &&
        typeof e === 'object' &&
        isValidHexKey(e.key) &&
        typeof e.host === 'string' &&
        e.host.length > 0);
}
function validEntries(value) {
    return Array.isArray(value) ? value.filter(isValidEntry) : [];
}
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
function createConfSource(pubkeyHex, label, apply) {
    const pubkey = b4a.from(pubkeyHex, 'hex');
    let loaded = false;
    let stopped = false;
    let running = null;
    let holdsLease = false;
    const warnUnresolved = () => console.warn(`[relay-conf] ${label}: no relays resolved`);
    async function tryFetch(dht) {
        try {
            const record = await dht.mutableGet(pubkey, { latest: true });
            if (stopped)
                return false;
            if (!record?.value)
                return false;
            const parsed = JSON.parse(b4a.toString(record.value, 'utf8'));
            if (Array.isArray(parsed.relays) &&
                parsed.relays.length > 0 &&
                parsed.relays.every(isValidEntry)) {
                apply({
                    relays: parsed.relays,
                    pro: validEntries(parsed.pro),
                    web: validEntries(parsed.web)
                });
                return true;
            }
        }
        catch {
            return false;
        }
        return false;
    }
    async function run() {
        try {
            const dht = acquireDht();
            holdsLease = true;
            for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
                if (stopped)
                    return;
                if (await tryFetch(dht)) {
                    loaded = true;
                    return;
                }
                if (attempt < MAX_ATTEMPTS - 1)
                    await delay(RETRY_DELAY_MS);
            }
            warnUnresolved();
        }
        finally {
            if (holdsLease) {
                holdsLease = false;
                await releaseDht();
            }
        }
    }
    return {
        ensure: () => {
            if (loaded || running || stopped)
                return;
            running = run()
                .catch(warnUnresolved)
                .finally(() => {
                running = null;
            });
        },
        stop: () => {
            stopped = true;
            if (!holdsLease)
                return Promise.resolve();
            holdsLease = false;
            return releaseDht();
        },
        pending: () => running
    };
}
let official = null;
let customOrg = null;
registerRelayLoader(() => {
    official?.ensure();
    customOrg?.ensure();
});
export function startRelayConf(pubkeyHex) {
    if (!pubkeyHex || official)
        return;
    official = createConfSource(pubkeyHex, 'official', ({ relays, pro, web }) => {
        configureRelay({
            relays: relays.map(toRelayInput),
            proRelays: pro.map(toRelayInput),
            webRelays: web.map((r) => ({ keyHex: r.key, host: r.host }))
        });
    });
    official.ensure();
}
export function applyCustomRelay(input) {
    customOrg?.stop();
    customOrg = null;
    const valid = !!input && isValidHexKey(input.keyHex);
    if (valid && input.kind === 'relay') {
        configureRelay({
            customRelays: [{ keyHex: input.keyHex, host: input.host }],
            customConfigured: true
        });
        return;
    }
    if (valid && input.kind === 'org') {
        configureRelay({ customRelays: [], customConfigured: true });
        customOrg = createConfSource(input.keyHex, 'custom', ({ relays }) => {
            configureRelay({ customRelays: relays.map(toRelayInput) });
        });
        if (relayConfigSummary().enabled)
            customOrg.ensure();
        return;
    }
    configureRelay({ customRelays: [], customConfigured: false });
}
export function whenRelayConfReady(timeoutMs = READY_TIMEOUT_MS) {
    if (!relayConfigSummary().enabled)
        return Promise.resolve();
    const waits = [official?.pending(), customOrg?.pending()].filter((wait) => !!wait);
    if (waits.length === 0)
        return Promise.resolve();
    let timer = null;
    const timeout = new Promise((resolve) => {
        timer = setTimeout(resolve, timeoutMs);
    });
    return Promise.race([Promise.all(waits).then(() => undefined), timeout]).finally(() => {
        if (timer)
            clearTimeout(timer);
    });
}
export function whenOfficialRelaysKnown(timeoutMs = READY_TIMEOUT_MS) {
    official?.ensure();
    const wait = official?.pending();
    if (!wait)
        return Promise.resolve();
    let timer = null;
    const timeout = new Promise((resolve) => {
        timer = setTimeout(resolve, timeoutMs);
    });
    return Promise.race([wait, timeout]).finally(() => {
        if (timer)
            clearTimeout(timer);
    });
}
export async function stopRelayConf() {
    await Promise.all([official?.stop(), customOrg?.stop()]);
}
