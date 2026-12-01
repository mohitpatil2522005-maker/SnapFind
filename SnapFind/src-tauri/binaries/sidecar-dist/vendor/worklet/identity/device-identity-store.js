import b4a from 'b4a';
import fs from '../../../port/bare-shims.js';
import crypto from 'hypercore-crypto';
import { DEVICE_TYPES } from './device-type.js';
const HEX_RE = /^[0-9a-f]+$/i;
const PUBLIC_KEY_HEX_LEN = 64;
const SECRET_KEY_HEX_LEN = 128;
function isHex(value, expectedLen) {
    return typeof value === 'string' && value.length === expectedLen && HEX_RE.test(value);
}
function hasCommonMeta(v) {
    return (isHex(v.publicKey, PUBLIC_KEY_HEX_LEN) &&
        typeof v.displayName === 'string' &&
        typeof v.deviceType === 'string' &&
        DEVICE_TYPES.has(v.deviceType) &&
        typeof v.createdAt === 'number' &&
        Number.isFinite(v.createdAt));
}
function isMeta(value) {
    if (!value || typeof value !== 'object')
        return false;
    const v = value;
    return v.version === 2 && hasCommonMeta(v);
}
function isLegacy(value) {
    if (!value || typeof value !== 'object')
        return false;
    const v = value;
    return v.version === 1 && isHex(v.secretKey, SECRET_KEY_HEX_LEN) && hasCommonMeta(v);
}
function deviceFromSecret(secretKey, meta) {
    return {
        publicKey: b4a.from(secretKey.subarray(32, 64)),
        secretKey,
        displayName: meta.displayName,
        deviceType: meta.deviceType,
        createdAt: meta.createdAt
    };
}
function createDeferred() {
    let resolve;
    const promise = new Promise((res) => {
        resolve = res;
    });
    return { promise, resolve };
}
export class DeviceIdentityStore {
    root;
    filePath;
    defaults;
    cache = null;
    opQueue = Promise.resolve();
    dirEnsured = null;
    injected = createDeferred();
    secretToSeal = null;
    constructor(root, defaults = {}) {
        this.root = root;
        this.filePath = `${root}/device.json`;
        this.defaults = {
            displayName: defaults.displayName ?? 'Unknown Device',
            deviceType: defaults.deviceType ?? 'unknown'
        };
    }
    async provideSecret(init) {
        this.injected.resolve(init);
        await this.getOrCreate();
        const seal = this.secretToSeal;
        this.secretToSeal = null;
        return seal;
    }
    async getOrCreate() {
        return this.run(async () => {
            if (this.cache)
                return this.cache;
            const init = await this.injected.promise;
            this.cache = await this.materialize(init);
            return this.cache;
        });
    }
    async materialize(init) {
        const stored = await this.loadFile();
        if (init.mode === 'legacy') {
            if (stored?.kind === 'legacy')
                return stored.identity;
            if (stored?.kind === 'meta') {
                console.warn('DeviceIdentityStore: legacy mode but secret is keychain-only — regenerating');
            }
            const fresh = this.makeFresh();
            await this.saveLegacy(fresh);
            return fresh;
        }
        if (init.secret) {
            if (isHex(init.secret, SECRET_KEY_HEX_LEN)) {
                const secretKey = b4a.from(init.secret, 'hex');
                const id = deviceFromSecret(secretKey, stored?.meta ?? this.freshMeta());
                if (stored?.kind !== 'meta')
                    await this.saveMeta(id);
                return id;
            }
            console.warn('DeviceIdentityStore: injected secret is malformed — recovering from disk or regenerating');
        }
        if (stored?.kind === 'legacy') {
            this.secretToSeal = b4a.toString(stored.identity.secretKey, 'hex');
            await this.saveMeta(stored.identity);
            return stored.identity;
        }
        const fresh = this.makeFresh();
        this.secretToSeal = b4a.toString(fresh.secretKey, 'hex');
        await this.saveMeta(fresh);
        return fresh;
    }
    freshMeta() {
        return {
            displayName: this.defaults.displayName,
            deviceType: this.defaults.deviceType,
            createdAt: Date.now()
        };
    }
    makeFresh() {
        const kp = crypto.keyPair();
        return {
            publicKey: kp.publicKey,
            secretKey: kp.secretKey,
            ...this.freshMeta()
        };
    }
    run(fn) {
        const next = this.opQueue.catch(() => undefined).then(fn);
        this.opQueue = next;
        return next;
    }
    async loadFile() {
        try {
            const raw = (await fs.promises.readFile(this.filePath, 'utf8'));
            const parsed = JSON.parse(raw);
            if (isMeta(parsed)) {
                const { publicKey, displayName, deviceType, createdAt } = parsed;
                return { kind: 'meta', meta: { publicKey, displayName, deviceType, createdAt } };
            }
            if (isLegacy(parsed)) {
                const { publicKey, secretKey, displayName, deviceType, createdAt } = parsed;
                const sk = b4a.from(secretKey, 'hex');
                return {
                    kind: 'legacy',
                    meta: { publicKey, displayName, deviceType, createdAt },
                    identity: deviceFromSecret(sk, { displayName, deviceType, createdAt })
                };
            }
            console.warn('DeviceIdentityStore: identity file shape mismatch — regenerating');
            return null;
        }
        catch (err) {
            const code = err?.code;
            if (code !== 'ENOENT') {
                console.warn('DeviceIdentityStore: failed to read identity file', err);
            }
            return null;
        }
    }
    saveMeta(id) {
        return this.writeFile({
            version: 2,
            publicKey: b4a.toString(id.publicKey, 'hex'),
            displayName: id.displayName,
            deviceType: id.deviceType,
            createdAt: id.createdAt
        });
    }
    saveLegacy(id) {
        return this.writeFile({
            version: 1,
            publicKey: b4a.toString(id.publicKey, 'hex'),
            secretKey: b4a.toString(id.secretKey, 'hex'),
            displayName: id.displayName,
            deviceType: id.deviceType,
            createdAt: id.createdAt
        });
    }
    async writeFile(payload) {
        await this.ensureDir();
        const tmpPath = `${this.filePath}.tmp`;
        try {
            await fs.promises.writeFile(tmpPath, JSON.stringify(payload), 'utf8');
            await fs.promises.rename(tmpPath, this.filePath);
        }
        catch (err) {
            try {
                await fs.promises.unlink(tmpPath);
            }
            catch { }
            throw err;
        }
    }
    ensureDir() {
        if (this.dirEnsured)
            return this.dirEnsured;
        const promise = fs.promises
            .mkdir(this.root, { recursive: true })
            .then(() => undefined)
            .catch((err) => {
            this.dirEnsured = null;
            throw err;
        });
        this.dirEnsured = promise;
        return promise;
    }
}
