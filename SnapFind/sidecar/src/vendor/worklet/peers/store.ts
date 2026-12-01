import fs from '../../../port/bare-shims.js'
import { type RememberedPeer, mergeRememberedPeer, isValidRememberedPeer } from './remembered-peer.js'
import { normalizeKey } from './normalize-key.js'

// NOTE (vendored adaptation): the upstream `RememberedPeerStore` persists to a
// hyperdb (RocksDB) store opened from `schema/spec/hyperdb/index.js`, which is
// Bare-targeted and depends on native RocksDB bindings. That is out of scope
// for the plain-Node sidecar port (see VENDOR.md), so this file swaps the
// persistence engine for an atomic JSON-file store with the exact same public
// API and semantics (serialized ops, degraded-mode fallback, key
// normalization, merge-on-remember).

type PeerPatch = Partial<Omit<RememberedPeer, 'remoteDevicePubkey'>>

export class RememberedPeerStore {
  private readonly filePath: string
  private closed = false
  private degraded = false
  private opQueue: Promise<unknown> = Promise.resolve()

  constructor(root: string) {
    this.filePath = `${root}/remembered.json`
  }

  async list(): Promise<RememberedPeer[]> {
    return this.run(async () => {
      const peers = await this.load()
      return peers
    })
  }

  async get(pubkeyHex: string): Promise<RememberedPeer | null> {
    return this.run(async () => {
      const key = normalizeKey(pubkeyHex)
      const peers = await this.load()
      return peers.find((p) => p.remoteDevicePubkey === key) ?? null
    })
  }

  async remember(peer: RememberedPeer): Promise<RememberedPeer> {
    return this.run(async () => {
      const key = normalizeKey(peer.remoteDevicePubkey)
      const peers = await this.load()
      const existing = peers.find((p) => p.remoteDevicePubkey === key) ?? null
      const merged = mergeRememberedPeer(existing, { ...peer, remoteDevicePubkey: key })
      await this.save([...peers.filter((p) => p.remoteDevicePubkey !== key), merged])
      return merged
    })
  }

  async forget(pubkeyHex: string): Promise<void> {
    await this.run(async () => {
      const key = normalizeKey(pubkeyHex)
      const peers = await this.load()
      await this.save(peers.filter((p) => p.remoteDevicePubkey !== key))
    })
  }

  async clear(): Promise<void> {
    await this.run(async () => {
      await this.save([])
    })
  }

  setBlocked(pubkeyHex: string, blocked: boolean): Promise<RememberedPeer | null> {
    return this.patch(pubkeyHex, { blocked })
  }

  rename(pubkeyHex: string, displayName: string): Promise<RememberedPeer | null> {
    const trimmed = displayName.trim()
    if (trimmed.length === 0) {
      throw new Error('RememberedPeerStore: displayName must not be empty')
    }
    return this.patch(pubkeyHex, { displayName: trimmed })
  }

  setMine(pubkeyHex: string, isMine: boolean): Promise<RememberedPeer | null> {
    return this.patch(pubkeyHex, { isMine })
  }

  setAutoAccept(pubkeyHex: string, autoAccept: boolean): Promise<RememberedPeer | null> {
    return this.patch(pubkeyHex, { autoAccept })
  }

  touch(pubkeyHex: string, lastSeenAt: number): Promise<RememberedPeer | null> {
    return this.patch(pubkeyHex, { lastSeenAt })
  }

  async close(): Promise<void> {
    await this.run(async () => {
      this.closed = true
    })
  }

  private patch(pubkeyHex: string, patch: PeerPatch): Promise<RememberedPeer | null> {
    return this.run(async () => {
      const key = normalizeKey(pubkeyHex)
      const peers = await this.load()
      const existing = peers.find((p) => p.remoteDevicePubkey === key) ?? null
      if (!existing) return null
      const next = { ...existing, ...patch }
      await this.save([...peers.filter((p) => p.remoteDevicePubkey !== key), next])
      return next
    })
  }

  private async load(): Promise<RememberedPeer[]> {
    if (this.closed) throw new Error('RememberedPeerStore: store is closed')
    if (this.degraded) return []
    try {
      const raw = (await fs.promises.readFile(this.filePath, 'utf8')) as string
      const parsed = JSON.parse(raw) as unknown
      if (!Array.isArray(parsed)) {
        console.warn('RememberedPeerStore: store file shape mismatch — starting fresh')
        return []
      }
      return parsed.filter(isValidRememberedPeer).map((p) => ({ ...p, remoteDevicePubkey: normalizeKey(p.remoteDevicePubkey) }))
    } catch (err) {
      const code = (err as NodeJS.ErrnoException)?.code
      if (code === 'ENOENT') return []
      this.degraded = true
      console.warn('RememberedPeerStore: store unavailable; continuing without persistence', err)
      return []
    }
  }

  private async save(peers: RememberedPeer[]): Promise<void> {
    const dir = this.filePath.slice(0, Math.max(this.filePath.lastIndexOf('/'), this.filePath.lastIndexOf('\\')))
    await fs.promises.mkdir(dir, { recursive: true })
    const tmpPath = `${this.filePath}.tmp`
    try {
      await fs.promises.writeFile(tmpPath, JSON.stringify(peers), 'utf8')
      await fs.promises.rename(tmpPath, this.filePath)
    } catch (err) {
      try {
        await fs.promises.unlink(tmpPath)
      } catch {}
      throw err
    }
  }

  private run<T>(fn: () => Promise<T>): Promise<T> {
    const next = this.opQueue.catch(() => undefined).then(fn)
    this.opQueue = next
    return next
  }
}
