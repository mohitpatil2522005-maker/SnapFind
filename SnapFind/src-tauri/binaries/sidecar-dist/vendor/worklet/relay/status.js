import Protomux from 'protomux';
import c from 'compact-encoding';
import { allRelaysBusy, markRelayBusy } from './config.js';
const PROTOCOL = 'altersend-relay-status';
function parseState(raw) {
    try {
        const parsed = JSON.parse(raw);
        return typeof parsed.state === 'string' ? parsed.state : null;
    }
    catch {
        return null;
    }
}
export function reportRelayBusy(relayKey, onAllRelaysBusy) {
    markRelayBusy(relayKey);
    if (allRelaysBusy())
        onAllRelaysBusy();
}
export function watchRelayStatus(socket, relayKey, onAllRelaysBusy) {
    try {
        const channel = Protomux.from(socket).createChannel({ protocol: PROTOCOL });
        if (!channel)
            return;
        channel.addMessage({
            encoding: c.string,
            onmessage: (raw) => {
                if (parseState(raw) !== 'busy')
                    return;
                reportRelayBusy(relayKey, onAllRelaysBusy);
            }
        });
        channel.open();
    }
    catch (err) {
        console.warn('relay status: channel setup failed', err instanceof Error ? err.message : err);
    }
}
