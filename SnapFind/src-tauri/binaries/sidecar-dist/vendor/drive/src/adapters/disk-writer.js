import fs from '../../../../port/fs-promises.js';
import path from '../../../../port/path.js';
import { firstFreePath } from '../engine/paths.js';
export class DiskWriter {
    targetPath;
    partPath;
    overwrite;
    handle = null;
    constructor(targetPath, { overwrite = false } = {}) {
        this.targetPath = targetPath;
        this.partPath = `${targetPath}.part`;
        this.overwrite = overwrite;
    }
    async allocate(size) {
        await fs.mkdir(path.dirname(this.partPath), { recursive: true });
        try {
            this.handle = await fs.open(this.partPath, 'r+');
        }
        catch (err) {
            if (err.code !== 'ENOENT')
                throw err;
            this.handle = await fs.open(this.partPath, 'w+');
        }
        await this.handle.truncate(size);
    }
    async write(offset, data) {
        if (!this.handle)
            throw new Error('DiskWriter.write before allocate');
        const { bytesWritten } = await this.handle.write(data, 0, data.length, offset);
        if (bytesWritten !== data.length) {
            throw new Error(`Short write at ${offset}: ${bytesWritten} of ${data.length} bytes`);
        }
    }
    async finalize() {
        await this.closeHandle();
        const destination = this.overwrite ? this.targetPath : await freePath(this.targetPath);
        await fs.rename(this.partPath, destination);
        return destination;
    }
    async abort() {
        await this.closeHandle();
    }
    async closeHandle() {
        if (!this.handle)
            return;
        await this.handle.close();
        this.handle = null;
    }
}
async function exists(path) {
    try {
        await fs.stat(path);
        return true;
    }
    catch {
        return false;
    }
}
function freePath(targetPath) {
    return firstFreePath(targetPath, async (candidate) => !(await exists(candidate)));
}
export function partialPath(targetPath) {
    return `${targetPath}.part`;
}
export async function discardPartial(targetPath) {
    try {
        await fs.unlink(partialPath(targetPath));
    }
    catch (err) {
        if (err?.code !== 'ENOENT') {
            console.warn('discardPartial: failed to remove', targetPath, err);
        }
    }
}
