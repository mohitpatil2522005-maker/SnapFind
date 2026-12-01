import fs from '../../../../port/fs-promises.js';
import { readRange } from './read-range.js';
export class DiskReader {
    path;
    opening = null;
    closed = false;
    constructor(path) {
        this.path = path;
    }
    handle() {
        if (this.closed)
            throw new Error('DiskReader is closed');
        if (!this.opening)
            this.opening = fs.open(this.path, 'r');
        return this.opening;
    }
    async size() {
        return (await fs.stat(this.path)).size;
    }
    async read(offset, length) {
        return readRange(await this.handle(), offset, length);
    }
    async close() {
        this.closed = true;
        const pending = this.opening;
        this.opening = null;
        if (!pending)
            return;
        try {
            await (await pending).close();
        }
        catch { }
    }
}
