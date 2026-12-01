export const TRANSFER_ERROR_CODES = {
    peerUnreachable: 'peer_unreachable',
    relayBusy: 'relay_busy',
    directBlocked: 'direct_blocked',
    relayOff: 'relay_off',
    invalidTopic: 'invalid_topic',
    joinFailed: 'join_failed',
    transferFailed: 'transfer_failed',
    downloadFailed: 'download_failed'
};
export function createReadyEvent() {
    return { type: 'ready' };
}
export function createStatusEvent(state, extra = {}) {
    return {
        type: 'status',
        state,
        ...extra
    };
}
export function createRoleEvent(role) {
    return { type: 'role', role };
}
export function createRememberConfirmedEvent(peerKey, peer) {
    return { type: 'remember-confirmed', peerKey, peer };
}
export function createRememberDeclinedEvent(peerKey, transferId) {
    return { type: 'remember-declined', peerKey, transferId };
}
export function createRememberRequestedEvent(request) {
    return { type: 'remember-requested', ...request };
}
export function createInviteReceivedEvent(invite) {
    return { type: 'invite-received', ...invite };
}
export function createInviteResponseReceivedEvent(response) {
    return { type: 'invite-response-received', ...response };
}
export function createPairingPeerConnectedEvent(peerKey) {
    return { type: 'pairing-peer-connected', peerKey };
}
export function createErrorEvent(message, code) {
    return {
        type: 'error',
        message,
        ...(code ? { code } : {})
    };
}
