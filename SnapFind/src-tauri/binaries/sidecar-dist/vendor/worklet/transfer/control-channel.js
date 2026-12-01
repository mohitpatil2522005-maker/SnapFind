import Protomux from 'protomux';
import c from 'compact-encoding';
import { isValidControlMessage } from './control-validation.js';
import { CONTROL_PROTOCOL, PROTOCOL_VERSION } from './protocol.js';
export { PROTOCOL_VERSION };
export class PeerControlChannel {
    message;
    opened = false;
    pending = [];
    constructor(message) {
        this.message = message;
    }
    static create(socket, onmessage) {
        const mux = Protomux.from(socket);
        let instance = null;
        const channel = mux.createChannel({
            protocol: CONTROL_PROTOCOL,
            onopen: () => {
                if (instance)
                    instance.flush();
            }
        });
        if (!channel)
            return null;
        const message = channel.addMessage({
            encoding: c.json,
            onmessage: (raw) => {
                if (!isValidControlMessage(raw)) {
                    const m = raw;
                    console.warn('PeerControlChannel: dropping invalid message', 'protocolVersion=', m?.protocolVersion, 'type=', m?.type);
                    return;
                }
                onmessage(raw);
            }
        });
        channel.open();
        instance = new PeerControlChannel(message);
        return instance;
    }
    send(message) {
        if (!this.opened) {
            this.pending.push(message);
            return;
        }
        this.message.send({ ...message, protocolVersion: PROTOCOL_VERSION });
    }
    flush() {
        this.opened = true;
        const queue = this.pending.splice(0);
        for (const msg of queue) {
            this.message.send({ ...msg, protocolVersion: PROTOCOL_VERSION });
        }
    }
}
