import b4a from 'b4a';
import fs from '../../../port/bare-shims.js';
import crypto from 'hypercore-crypto';
import { isValidHexKey } from './utils.js';
const HEX_RE = /^[0-9a-f]+$/i;
function isHexString(value) {
    return (typeof value === 'string' && value.length > 0 && value.length % 2 === 0 && HEX_RE.test(value));
}
function isValidSerializedKeyPair(value) {
    if (!value || typeof value !== 'object')
        return false;
    const v = value;
    return isHexString(v.publicKey) && isHexString(v.secretKey);
}
function sanitizeTopics(raw) {
    const valid = {};
    let dropped = 0;
    for (const [topicHex, entry] of Object.entries(raw)) {
        if (isValidHexKey(topicHex) && isValidSerializedKeyPair(entry)) {
            valid[topicHex.toLowerCase()] = entry;
        }
        else {
            dropped++;
        }
    }
    if (dropped > 0) {
        console.warn(`PeerIdentityStore: dropped ${dropped} invalid identity entries`);
    }
    return valid;
}
export class PeerIdentityStore {
    root;
    filePath;
    cache = null;
    opQueue = Promise.resolve();
    dirEnsured = null;
    constructor(root) {
        this.root = root;
        this.filePath = `${root}/topic-keys.json`;
    }
    async getOrCreate(topicHex) {
        const key = normalizeTopic(topicHex);
        return this.run(async () => {
            const file = await this.load();
            const existing = file.topics[key];
            if (existing)
                return deserialize(existing);
            const fresh = crypto.keyPair();
            const next = {
                version: 1,
                topics: { ...file.topics, [key]: serialize(fresh) }
            };
            await this.save(next);
            return fresh;
        });
    }
    async delete(topicHex) {
        const key = normalizeTopic(topicHex);
        await this.run(async () => {
            const file = await this.load();
            if (!(key in file.topics))
                return;
            const remaining = {};
            for (const [k, v] of Object.entries(file.topics)) {
                if (k !== key)
                    remaining[k] = v;
            }
            await this.save({ version: 1, topics: remaining });
        });
    }
    async clear() {
        await this.run(async () => {
            await this.save({ version: 1, topics: {} });
        });
    }
    run(fn) {
        const next = this.opQueue.catch(() => undefined).then(fn);
        this.opQueue = next;
        return next;
    }
    async load() {
        if (this.cache)
            return this.cache;
        try {
            const raw = (await fs.promises.readFile(this.filePath, 'utf8'));
            const parsed = JSON.parse(raw);
            if (parsed?.version === 1 && parsed.topics && typeof parsed.topics === 'object') {
                this.cache = { version: 1, topics: sanitizeTopics(parsed.topics) };
                return this.cache;
            }
            console.warn('PeerIdentityStore: identity file shape mismatch — starting fresh');
        }
        catch (err) {
            const code = err?.code;
            if (code !== 'ENOENT') {
                console.warn('PeerIdentityStore: failed to read identity file', err);
            }
        }
        this.cache = { version: 1, topics: {} };
        return this.cache;
    }
    async save(file) {
        await this.ensureDir();
        const tmpPath = `${this.filePath}.tmp`;
        try {
            await fs.promises.writeFile(tmpPath, JSON.stringify(file), 'utf8');
            await fs.promises.rename(tmpPath, this.filePath);
            this.cache = file;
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
function normalizeTopic(topicHex) {
    if (!isValidHexKey(topicHex)) {
        throw new Error(`PeerIdentityStore: invalid topic ${topicHex}`);
    }
    return topicHex.toLowerCase();
}
function serialize(keyPair) {
    return {
        publicKey: b4a.toString(keyPair.publicKey, 'hex'),
        secretKey: b4a.toString(keyPair.secretKey, 'hex')
    };
}
function deserialize(serialized) {
    return {
        publicKey: b4a.from(serialized.publicKey, 'hex'),
        secretKey: b4a.from(serialized.secretKey, 'hex')
    };
}
