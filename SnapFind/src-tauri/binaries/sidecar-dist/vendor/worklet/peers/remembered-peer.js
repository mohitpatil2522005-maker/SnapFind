import { isBoundedString, isValidHexKey, MAX_DISPLAY_NAME_LEN } from '../transfer/utils.js';
export { MAX_DISPLAY_NAME_LEN };
import { isDeviceType } from '../identity/device-type.js';
function isTimestamp(x) {
    return typeof x === 'number' && Number.isFinite(x) && x >= 0;
}
export function isValidRememberedPeer(x) {
    if (!x || typeof x !== 'object')
        return false;
    const p = x;
    return (isValidHexKey(p.remoteDevicePubkey) &&
        isValidHexKey(p.rendezvousTopic) &&
        isBoundedString(p.displayName, MAX_DISPLAY_NAME_LEN) &&
        isDeviceType(p.deviceType) &&
        typeof p.isMine === 'boolean' &&
        typeof p.autoAccept === 'boolean' &&
        typeof p.blocked === 'boolean' &&
        isTimestamp(p.pairedAt) &&
        isTimestamp(p.lastSeenAt));
}
export function mergeRememberedPeer(existing, incoming) {
    if (!existing)
        return incoming;
    return {
        ...existing,
        deviceType: incoming.deviceType,
        rendezvousTopic: incoming.rendezvousTopic,
        lastSeenAt: incoming.lastSeenAt
    };
}
