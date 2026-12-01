import b4a from 'b4a';
const state = {
    enabled: false,
    relays: [],
    proRelays: [],
    customRelays: [],
    customConfigured: false,
    customFallback: false,
    webRelays: [],
    proToken: null,
    role: null,
    busyUntil: new Map()
};
const BUSY_TTL_MS = 10 * 60 * 1000;
let relayLoader = null;
export function registerRelayLoader(load) {
    relayLoader = load;
}
function bareHost(host) {
    let bare = host.replace(/^wss?:\/\//, '').replace(/\/.*$/, '');
    if (bare.startsWith('[')) {
        bare = bare.replace(/^\[([^\]]*)\].*$/, '$1');
    }
    else if ((bare.match(/:/g) ?? []).length === 1) {
        bare = bare.replace(/:\d+$/, '');
    }
    return bare.toLowerCase();
}
function toRelayEntry({ keyHex, host, utcOffset }) {
    return { key: b4a.from(keyHex, 'hex'), host: bareHost(host), utcOffset: utcOffset ?? null };
}
export function configureRelay(input) {
    if (typeof input.enabled === 'boolean') {
        state.enabled = input.enabled;
    }
    if (input.relays) {
        state.relays = input.relays.map(toRelayEntry);
        state.busyUntil.clear();
    }
    if (input.proRelays) {
        state.proRelays = input.proRelays.map(toRelayEntry);
        state.busyUntil.clear();
    }
    if (input.customRelays) {
        state.customRelays = input.customRelays.map(toRelayEntry);
        state.busyUntil.clear();
    }
    if (input.webRelays) {
        state.webRelays = input.webRelays.map(({ keyHex, host }) => ({
            key: b4a.from(keyHex, 'hex'),
            host: bareHost(host)
        }));
    }
    if (typeof input.customConfigured === 'boolean') {
        state.customConfigured = input.customConfigured;
    }
    if (typeof input.customFallback === 'boolean') {
        state.customFallback = input.customFallback;
    }
    if (input.proToken !== undefined) {
        if (input.proToken && input.proToken !== state.proToken)
            state.busyUntil.clear();
        state.proToken = input.proToken;
    }
    if (state.enabled)
        relayLoader?.();
}
export function setRelayRole(role) {
    state.role = role;
}
export function proTokenFor(key) {
    if (!state.proToken || state.role === null)
        return null;
    if (!officialRelays().some((relay) => b4a.equals(relay.key, key)))
        return null;
    return state.proToken;
}
export function relayConfigSummary() {
    return {
        enabled: state.enabled,
        keyCount: state.relays.length + state.proRelays.length + state.customRelays.length
    };
}
function offsetDistance(a, b) {
    const diff = Math.abs(a - b);
    return Math.min(diff, 24 - diff);
}
function nearestRelays(relays) {
    const local = -new Date().getTimezoneOffset() / 60;
    const tagged = relays.filter((r) => r.utcOffset !== null);
    if (tagged.length === 0)
        return relays;
    const best = Math.min(...tagged.map((r) => offsetDistance(r.utcOffset, local)));
    return tagged.filter((r) => offsetDistance(r.utcOffset, local) === best);
}
function nearestKeys(relays) {
    if (relays.length === 0)
        return [];
    return nearestRelays(relays).map((r) => r.key);
}
function isAvailable(relay) {
    const until = state.busyUntil.get(b4a.toString(relay.key, 'hex'));
    return until === undefined || until <= Date.now();
}
function officialRelays() {
    return state.proToken ? [...state.proRelays, ...state.relays] : state.relays;
}
function officialKeys() {
    if (state.proToken) {
        const pro = nearestKeys(state.proRelays.filter(isAvailable));
        if (pro.length > 0)
            return pro;
    }
    return nearestKeys(state.relays.filter(isAvailable));
}
function usableRelayKeys() {
    if (state.customConfigured) {
        const custom = nearestKeys(state.customRelays.filter(isAvailable));
        return state.customFallback ? [...custom, ...officialKeys()] : custom;
    }
    return officialKeys();
}
export function markRelayBusy(key) {
    state.busyUntil.set(b4a.toString(key, 'hex'), Date.now() + BUSY_TTL_MS);
}
function configuredRelays() {
    if (!state.customConfigured)
        return officialRelays();
    return state.customFallback ? [...state.customRelays, ...officialRelays()] : state.customRelays;
}
export function allRelaysBusy() {
    const relays = configuredRelays();
    return state.enabled && relays.length > 0 && !relays.some(isAvailable);
}
export function isRelayKey(key) {
    return [...state.relays, ...state.proRelays, ...state.customRelays].some((relay) => b4a.equals(relay.key, key));
}
function isRandomizedNat(swarm) {
    return swarm?.dht?.randomized === true;
}
export function wantsRelay(force, swarm) {
    return state.enabled && (force || isRandomizedNat(swarm));
}
export function relayThrough(force, swarm) {
    if (!wantsRelay(force, swarm))
        return null;
    const keys = usableRelayKeys();
    return keys.length > 0 ? keys : null;
}
function hostIn(relays, host) {
    if (!host)
        return false;
    const wanted = bareHost(host);
    return relays.some((r) => r.host === wanted);
}
export function isRelayHost(host) {
    return hostIn([...state.relays, ...state.proRelays, ...state.customRelays], host);
}
export function isOfficialRelayHost(host) {
    return hostIn([...state.relays, ...state.proRelays], host);
}
export function webRelayKeyForHost(host) {
    if (!state.proToken || state.role !== 'sender')
        return null;
    const wanted = bareHost(host);
    return state.webRelays.find((relay) => relay.host === wanted)?.key ?? null;
}
export function proToken() {
    return state.proToken;
}
export function firstCustomRelayKey() {
    return nearestKeys(state.customRelays)[0] ?? null;
}
