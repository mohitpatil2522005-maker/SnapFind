import fs from '../../../port/bare-shims.js';
import { mergeRememberedPeer, isValidRememberedPeer } from './remembered-peer.js';
import { normalizeKey } from './normalize-key.js';
export class RememberedPeerStore {
    filePath;
    closed = false;
    degraded = false;
    opQueue = Promise.resolve();
    constructor(root) {
        this.filePath = `${root}/remembered.json`;
    }
    async list() {
        return this.run(async () => {
            const peers = await this.load();
            return peers;
        });
    }
    async get(pubkeyHex) {
        return this.run(async () => {
            const key = normalizeKey(pubkeyHex);
            const peers = await this.load();
            return peers.find((p) => p.remoteDevicePubkey === key) ?? null;
        });
    }
    async remember(peer) {
        return this.run(async () => {
            const key = normalizeKey(peer.remoteDevicePubkey);
            const peers = await this.load();
            const existing = peers.find((p) => p.remoteDevicePubkey === key) ?? null;
            const merged = mergeRememberedPeer(existing, { ...peer, remoteDevicePubkey: key });
            await this.save([...peers.filter((p) => p.remoteDevicePubkey !== key), merged]);
            return merged;
        });
    }
    async forget(pubkeyHex) {
        await this.run(async () => {
            const key = normalizeKey(pubkeyHex);
            const peers = await this.load();
            await this.save(peers.filter((p) => p.remoteDevicePubkey !== key));
        });
    }
    async clear() {
        await this.run(async () => {
            await this.save([]);
        });
    }
    setBlocked(pubkeyHex, blocked) {
        return this.patch(pubkeyHex, { blocked });
    }
    rename(pubkeyHex, displayName) {
        const trimmed = displayName.trim();
        if (trimmed.length === 0) {
            throw new Error('RememberedPeerStore: displayName must not be empty');
        }
        return this.patch(pubkeyHex, { displayName: trimmed });
    }
    setMine(pubkeyHex, isMine) {
        return this.patch(pubkeyHex, { isMine });
    }
    setAutoAccept(pubkeyHex, autoAccept) {
        return this.patch(pubkeyHex, { autoAccept });
    }
    touch(pubkeyHex, lastSeenAt) {
        return this.patch(pubkeyHex, { lastSeenAt });
    }
    async close() {
        await this.run(async () => {
            this.closed = true;
        });
    }
    patch(pubkeyHex, patch) {
        return this.run(async () => {
            const key = normalizeKey(pubkeyHex);
            const peers = await this.load();
            const existing = peers.find((p) => p.remoteDevicePubkey === key) ?? null;
            if (!existing)
                return null;
            const next = { ...existing, ...patch };
            await this.save([...peers.filter((p) => p.remoteDevicePubkey !== key), next]);
            return next;
        });
    }
    async load() {
        if (this.closed)
            throw new Error('RememberedPeerStore: store is closed');
        if (this.degraded)
            return [];
        try {
            const raw = (await fs.promises.readFile(this.filePath, 'utf8'));
            const parsed = JSON.parse(raw);
            if (!Array.isArray(parsed)) {
                console.warn('RememberedPeerStore: store file shape mismatch — starting fresh');
                return [];
            }
            return parsed.filter(isValidRememberedPeer).map((p) => ({ ...p, remoteDevicePubkey: normalizeKey(p.remoteDevicePubkey) }));
        }
        catch (err) {
            const code = err?.code;
            if (code === 'ENOENT')
                return [];
            this.degraded = true;
            console.warn('RememberedPeerStore: store unavailable; continuing without persistence', err);
            return [];
        }
    }
    async save(peers) {
        const dir = this.filePath.slice(0, Math.max(this.filePath.lastIndexOf('/'), this.filePath.lastIndexOf('\\')));
        await fs.promises.mkdir(dir, { recursive: true });
        const tmpPath = `${this.filePath}.tmp`;
        try {
            await fs.promises.writeFile(tmpPath, JSON.stringify(peers), 'utf8');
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
    run(fn) {
        const next = this.opQueue.catch(() => undefined).then(fn);
        this.opQueue = next;
        return next;
    }
}
