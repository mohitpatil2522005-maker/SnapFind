#!/usr/bin/env node
import { createInterface } from 'node:readline';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { mkdtemp, mkdir, writeFile, readFile } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import { format } from 'node:util';
import { TransferOrchestrator } from './vendor/worklet/transfer/orchestrator.js';
function parseArgs(argv) {
    const out = { selfTest: false };
    for (let i = 0; i < argv.length; i++) {
        const arg = argv[i];
        if (arg === '--self-test') {
            out.selfTest = true;
            continue;
        }
        const eq = arg.indexOf('=');
        const flag = eq === -1 ? arg : arg.slice(0, eq);
        const value = eq === -1 ? undefined : arg.slice(eq + 1);
        if (flag === '--storage') {
            out.storage = value ?? argv[++i];
        }
        else if (flag === '--identity') {
            out.identity = value ?? argv[++i];
        }
    }
    return out;
}
function writeLine(payload) {
    process.stdout.write(JSON.stringify(payload) + '\n');
}
const kLineCap = 8000;
function writeLog(level, message) {
    if (message.length > kLineCap)
        message = message.slice(0, kLineCap) + '…';
    writeLine({ kind: 'log', level, message });
}
function stringifyArgs(args) {
    try {
        return args.map((a) => (typeof a === 'string' ? a : format(a))).join(' ');
    }
    catch {
        return String(args);
    }
}
const origWarn = console.warn.bind(console);
const origError = console.error.bind(console);
console.warn = (...args) => {
    writeLog('warn', stringifyArgs(args));
    origWarn(...args);
};
console.error = (...args) => {
    writeLog('error', stringifyArgs(args));
    origError(...args);
};
function parseRequest(line) {
    try {
        const parsed = JSON.parse(line);
        if (!parsed || typeof parsed !== 'object')
            return null;
        const req = parsed;
        return { id: req.id, method: req.method, args: req.args };
    }
    catch {
        return null;
    }
}
function badRequest(message) {
    throw new Error(`BAD_REQUEST: ${message}`);
}
const dispatch = {
    host: (orch) => orch.host(),
    join: (orch, args) => {
        const topic = args?.topic;
        if (typeof topic !== 'string' || topic.length === 0)
            badRequest('args.topic (string) is required');
        return orch.join(topic);
    },
    shareFiles: (orch, args) => {
        const requests = args?.requests;
        if (!Array.isArray(requests))
            badRequest('args.requests (array) is required');
        return orch.shareFiles(requests);
    },
    downloadFiles: (orch, args) => {
        const files = args?.files;
        if (!Array.isArray(files))
            badRequest('args.files (array) is required');
        return orch.downloadFiles(files);
    },
    pauseDownload: (orch, args) => {
        const fileId = args?.fileId;
        if (typeof fileId !== 'string' || fileId.length === 0)
            badRequest('args.fileId (string) is required');
        return orch.pauseDownload(fileId);
    },
    disconnect: (orch) => orch.disconnect(),
    status: () => snapshot()
};
const mirror = {
    role: null,
    topic: null,
    peers: 0,
    state: null,
    transferId: null
};
function snapshot() {
    return { ...mirror };
}
function mirrorEvent(message) {
    if (message.type === 'role') {
        mirror.role = message.role;
        return;
    }
    if (message.type === 'status') {
        mirror.state = message.state;
        if (typeof message.peers === 'number')
            mirror.peers = message.peers;
        if (message.state === 'sharing' && typeof message.transferId === 'string') {
            mirror.transferId = message.transferId;
        }
        return;
    }
    if (message.type === 'transfer-start') {
        mirror.transferId = message.transferId;
    }
}
function makeEmit(onEvent) {
    return (message) => {
        mirrorEvent(message);
        onEvent?.(message);
        writeLine({ kind: 'event', event: message });
    };
}
let orch = null;
let shuttingDown = false;
let pendingReplies = 0;
async function drainPending(timeoutMs = 5000) {
    const start = Date.now();
    while (pendingReplies > 0 && Date.now() - start < timeoutMs) {
        await delay(25);
    }
}
async function startServer(identityRoot) {
    await mkdir(identityRoot, { recursive: true });
    orch = new TransferOrchestrator(makeEmit(), identityRoot, {});
    const rl = createInterface({ input: process.stdin, crlfDelay: Infinity });
    const replied = new Set();
    rl.on('line', (line) => {
        if (!line.trim())
            return;
        void (async () => {
            pendingReplies++;
            try {
                const req = parseRequest(line);
                if (!req) {
                    writeLine({ kind: 'reply', id: null, ok: false, error: { code: 'BAD_REQUEST', message: 'Malformed request line (expected JSON)' } });
                    return;
                }
                const id = typeof req.id === 'string' ? req.id : String(req.id);
                if (replied.has(id))
                    return;
                replied.add(id);
                if (typeof req.method !== 'string') {
                    writeLine({ kind: 'reply', id, ok: false, error: { code: 'BAD_REQUEST', message: 'method must be a string' } });
                    return;
                }
                const handler = dispatch[req.method];
                if (!handler) {
                    writeLine({ kind: 'reply', id, ok: false, error: { code: 'UNKNOWN_COMMAND', message: `Unknown command: ${req.method}` } });
                    return;
                }
                if (!orch) {
                    writeLine({ kind: 'reply', id, ok: false, error: { code: 'INTERNAL_ERROR', message: 'Orchestrator not ready' } });
                    return;
                }
                try {
                    const data = await handler(orch, req.args);
                    writeLine({ kind: 'reply', id, ok: true, data });
                }
                catch (err) {
                    const message = err instanceof Error ? err.message : String(err);
                    if (message.startsWith('BAD_REQUEST:')) {
                        writeLine({ kind: 'reply', id, ok: false, error: { code: 'BAD_REQUEST', message: message.slice('BAD_REQUEST:'.length).trim() } });
                    }
                    else {
                        writeLine({ kind: 'reply', id, ok: false, error: { code: 'INTERNAL_ERROR', message } });
                    }
                }
            }
            finally {
                pendingReplies--;
            }
        })();
    });
    rl.on('close', () => {
        if (!shuttingDown) {
            void drainPending().then(() => shutdown(0));
        }
    });
}
async function shutdown(code) {
    if (shuttingDown)
        return;
    shuttingDown = true;
    try {
        await orch?.destroy();
    }
    catch (err) {
        writeLog('error', `destroy failed: ${err instanceof Error ? err.message : String(err)}`);
    }
    await new Promise((resolve) => {
        // stdout to a pipe is async; flush buffered NDJSON before exiting.
        process.stdout.write('', () => resolve());
    });
    process.exit(code);
}
process.on('SIGTERM', () => void shutdown(0));
process.on('SIGINT', () => void shutdown(0));
process.on('uncaughtException', (err) => {
    writeLog('error', `uncaughtException: ${err.stack ?? err}`);
    process.exit(1);
});
process.on('unhandledRejection', (reason) => {
    writeLog('error', `unhandledRejection: ${reason instanceof Error ? reason.stack ?? reason : String(reason)}`);
    process.exit(1);
});
function delay(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}
async function waitFor(cond, timeoutMs, what) {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
        if (cond())
            return;
        await delay(100);
    }
    throw new Error(`timed out waiting for ${what}`);
}
async function runSelfTest() {
    const root = await mkdtemp(join(tmpdir(), 'snapfind-qr-self-test-'));
    const hostDir = join(root, 'host');
    const joinDir = join(root, 'join');
    const outDir = join(root, 'out');
    await mkdir(hostDir, { recursive: true });
    await mkdir(joinDir, { recursive: true });
    await mkdir(outDir, { recursive: true });
    const payloadPath = join(root, 'payload.bin');
    const payload = randomBytes(256 * 1024);
    await writeFile(payloadPath, payload);
    const hostEvents = [];
    const joinEvents = [];
    const host = new TransferOrchestrator((m) => hostEvents.push(m), hostDir, {});
    const joiner = new TransferOrchestrator((m) => joinEvents.push(m), joinDir, {});
    try {
        await host.initDeviceSecret({ mode: 'legacy' });
        await joiner.initDeviceSecret({ mode: 'legacy' });
        const { topic } = await host.host();
        if (!topic)
            throw new Error('host() returned no topic');
        // The host only challenges peers when it is already in the `sender` role,
        // so share first and let the joiner connect afterwards.
        const share = await host.shareFiles([{ path: payloadPath }]);
        if (!share || share.acceptedFiles !== 1)
            throw new Error(`shareFiles returned ${JSON.stringify(share)}`);
        await joiner.join(topic);
        await waitFor(() => hostEvents.some((e) => e.type === 'status' && e.state === 'peer-connected'), 45000, 'host peer connection');
        let ready = null;
        await waitFor(() => {
            ready = joinEvents.find((e) => e.type === 'transfer-ready' && Array.isArray(e.files) && e.files.length > 0) ?? null;
            return ready !== null;
        }, 15000, 'transfer-ready offer');
        const file = ready.files[0];
        if (file.kind !== 'file')
            throw new Error('expected a file offer, got text');
        const dl = await joiner.downloadFiles([
            {
                transferId: file.transferId,
                fileId: file.id,
                path: file.path,
                name: file.name,
                size: file.size,
                targetDir: outDir,
                overwrite: true
            }
        ]);
        const result = dl.files[0];
        if (!result.ok || !result.savedTo) {
            throw new Error(`download failed: ${JSON.stringify(result)}`);
        }
        const got = await readFile(result.savedTo);
        if (got.length !== payload.length || !got.equals(payload)) {
            throw new Error(`payload mismatch: got ${got.length} bytes, expected ${payload.length}`);
        }
        writeLine({ kind: 'self-test', ok: true });
    }
    finally {
        try {
            await host.destroy();
        }
        catch { }
        try {
            await joiner.destroy();
        }
        catch { }
    }
}
async function main() {
    const args = parseArgs(process.argv.slice(2));
    if (args.selfTest) {
        try {
            await runSelfTest();
        }
        catch (err) {
            writeLine({ kind: 'self-test', ok: false, error: err instanceof Error ? err.message : String(err) });
            process.exit(1);
        }
        process.exit(0);
    }
    const identityRoot = args.identity ?? args.storage ?? join(tmpdir(), 'snapfind-qr-sidecar');
    await startServer(identityRoot);
}
void main().catch((err) => {
    writeLog('error', `startup failed: ${err instanceof Error ? err.stack ?? err : String(err)}`);
    process.exit(1);
});
