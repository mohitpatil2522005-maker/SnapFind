import { firstCustomRelayKey } from './config.js';
import { whenRelayConfReady } from './conf.js';
import { acquireDht, releaseDht } from './dht.js';
const TIMEOUT_MS = 10000;
export async function testCustomRelayConnection() {
    if (!firstCustomRelayKey())
        await whenRelayConfReady();
    const key = firstCustomRelayKey();
    if (!key)
        return { ok: false };
    const dht = acquireDht();
    const started = Date.now();
    try {
        await new Promise((resolve, reject) => {
            const socket = dht.connect(key);
            const timer = setTimeout(() => {
                socket.destroy();
                reject(new Error('timeout'));
            }, TIMEOUT_MS);
            socket.once('open', () => {
                clearTimeout(timer);
                socket.destroy();
                resolve();
            });
            socket.once('error', (err) => {
                clearTimeout(timer);
                reject(err instanceof Error ? err : new Error(String(err)));
            });
        });
        return { ok: true, ms: Date.now() - started };
    }
    catch {
        return { ok: false };
    }
    finally {
        await releaseDht();
    }
}
