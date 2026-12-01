import { acquireDht, releaseDht } from './dht.js';
const TIMEOUT_MS = 12000;
function bootstrapWithin(dht, ms) {
    let timer = null;
    const timeout = new Promise((resolve) => {
        timer = setTimeout(() => resolve(false), ms);
    });
    const ready = dht.fullyBootstrapped().then(() => true, () => false);
    return Promise.race([ready, timeout]).finally(() => {
        if (timer)
            clearTimeout(timer);
    });
}
export async function checkNetwork() {
    const dht = acquireDht();
    try {
        const ready = await bootstrapWithin(dht, TIMEOUT_MS);
        if (!ready || dht.host === null)
            return { status: 'offline' };
        return { status: dht.randomized ? 'limited' : 'direct' };
    }
    finally {
        await releaseDht();
    }
}
