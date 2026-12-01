import DHT from 'hyperdht';
import { announceProToken } from './announce.js';
import { proToken, webRelayKeyForHost } from './config.js';
const SETTLE_MS = 1500;
export async function upgradeWebRelay(cid, host) {
    const token = proToken();
    const key = webRelayKeyForHost(host);
    if (!token || !key)
        return false;
    const dht = new DHT();
    try {
        const socket = dht.connect(key);
        const announced = announceProToken(socket, token, cid);
        if (announced) {
            await new Promise((resolve) => setTimeout(resolve, SETTLE_MS));
        }
        socket.destroy();
        return announced;
    }
    catch {
        return false;
    }
    finally {
        await dht.destroy().catch((err) => {
            console.warn('[pro] upgrade dht destroy failed', err instanceof Error ? err.message : err);
        });
    }
}
