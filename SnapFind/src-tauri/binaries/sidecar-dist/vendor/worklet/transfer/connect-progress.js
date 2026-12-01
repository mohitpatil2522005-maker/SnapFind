const BLOCKED_CODES = new Set([
    'HOLEPUNCH_ABORTED',
    'HOLEPUNCH_DOUBLE_RANDOMIZED_NATS',
    'HOLEPUNCH_INVALID',
    'HOLEPUNCH_PROBE_TIMEOUT',
    'CANNOT_HOLEPUNCH',
    'REMOTE_NOT_HOLEPUNCHABLE',
    'REMOTE_NOT_HOLEPUNCHING',
    'RELAY_ABORTED'
]);
const UNREACHABLE_CODES = new Set([
    'PEER_NOT_FOUND',
    'PEER_CONNECTION_FAILED',
    'REMOTE_ABORTED',
    'SERVER_ERROR'
]);
export function classifyDialError(err) {
    const code = err?.code;
    if (typeof code !== 'string')
        return null;
    if (BLOCKED_CODES.has(code))
        return 'blocked';
    if (UNREACHABLE_CODES.has(code))
        return 'unreachable';
    return null;
}
export function watchDialOpen(socket, onFailure) {
    let opened = false;
    socket.once('open', () => {
        opened = true;
    });
    socket.once('error', (err) => {
        if (!opened)
            onFailure(err);
    });
}
export class ConnectProgress {
    publish;
    relayEnabled;
    stage = 'searching';
    reason = null;
    constructor(publish, relayEnabled) {
        this.publish = publish;
        this.relayEnabled = relayEnabled;
    }
    reset() {
        this.stage = 'searching';
        this.reason = null;
    }
    attempting() {
        if (this.stage !== 'searching')
            return;
        this.update('reaching', this.reason);
    }
    relaying() {
        this.update('relaying', this.reason);
    }
    failed(err) {
        const failure = classifyDialError(err);
        if (failure === 'blocked') {
            this.update(this.stage, this.relayEnabled() ? 'blocked' : 'relay-off');
            return;
        }
        if (failure !== 'unreachable' || this.peerAnswered())
            return;
        this.update(this.stage === 'reaching' ? 'searching' : this.stage, 'unreachable');
    }
    peerAnswered() {
        return this.stage === 'relaying' || this.reason === 'blocked' || this.reason === 'relay-off';
    }
    update(stage, reason) {
        if (stage === this.stage && reason === this.reason)
            return;
        this.stage = stage;
        this.reason = reason;
        this.publish({ stage, reason });
    }
}
