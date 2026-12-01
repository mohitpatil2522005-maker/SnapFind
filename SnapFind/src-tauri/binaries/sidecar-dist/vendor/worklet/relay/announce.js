import Protomux from 'protomux';
import c from 'compact-encoding';
import { isRelayKey, proTokenFor } from './config.js';
import { watchDialOpen } from '../transfer/connect-progress.js';
import { reportRelayBusy, watchRelayStatus } from './status.js';
const PROTOCOL = 'altersend-pro';
export function announceProToken(socket, token, cid = null) {
    try {
        const mux = Protomux.from(socket);
        const channel = mux.createChannel({ protocol: PROTOCOL });
        if (!channel)
            return false;
        const message = channel.addMessage({ encoding: c.string });
        channel.open();
        message.send(JSON.stringify({ token, cid }));
        return true;
    }
    catch {
        return false;
    }
}
const attached = new WeakSet();
export function attachRelayDial(dht, hooks) {
    if (attached.has(dht))
        return;
    attached.add(dht);
    const connect = dht.connect.bind(dht);
    dht.connect = (publicKey, opts) => {
        const socket = connect(publicKey, opts);
        if (!isRelayKey(publicKey)) {
            hooks.onPeerDial(socket);
            return socket;
        }
        const token = proTokenFor(publicKey);
        if (token)
            announceProToken(socket, token);
        watchRelayStatus(socket, publicKey, hooks.onAllRelaysBusy);
        watchDialOpen(socket, () => reportRelayBusy(publicKey, hooks.onAllRelaysBusy));
        hooks.onRelayDial();
        return socket;
    };
}
