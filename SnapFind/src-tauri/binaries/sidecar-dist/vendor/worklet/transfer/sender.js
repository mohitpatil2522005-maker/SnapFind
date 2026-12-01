import crypto from 'hypercore-crypto';
import fs from '../../../port/bare-shims.js';
import { getFileName, toRelativePath, toSafeFileName } from './utils.js';
function createFileId() {
    return crypto.randomBytes(12).toString('hex');
}
function resolveRelativePath(path, requestedRelativePath, fileName) {
    const normalizedPath = path.replace(/\\/g, '/');
    const relativePath = toRelativePath(requestedRelativePath ?? fileName);
    if (relativePath && normalizedPath.endsWith(`/${relativePath}`))
        return relativePath;
    return fileName;
}
async function readableSize(path) {
    try {
        const stats = await fs.promises.stat(path);
        return stats.isFile() ? stats.size : null;
    }
    catch (err) {
        console.warn(`TransferSender: cannot stat ${path}`, err);
        return null;
    }
}
export class TransferSender {
    sourcePaths = new Map();
    temporaryPaths = new Set();
    localPath(fileId) {
        return this.sourcePaths.get(fileId) ?? null;
    }
    async scanFiles(requests) {
        const files = [];
        const errors = [];
        let totalBytes = 0;
        for (const req of requests) {
            const fileName = getFileName(req.path);
            const displayName = req.name ? toSafeFileName(req.name, fileName) : fileName;
            const size = await readableSize(req.path);
            if (size === null) {
                errors.push(`Could not read file: ${fileName}`);
                continue;
            }
            totalBytes += size;
            files.push({
                fileName,
                displayName,
                inputPath: req.path,
                sourcePath: `/${resolveRelativePath(req.path, req.relativePath, fileName)}`,
                size,
                isTemporary: req.isTemporary
            });
        }
        return { files, totalBytes, errors };
    }
    buildOffers(files, transferId) {
        return files.map((file) => {
            const id = createFileId();
            this.sourcePaths.set(id, file.inputPath);
            if (file.isTemporary)
                this.temporaryPaths.add(file.inputPath);
            return {
                id,
                transferId,
                name: file.displayName,
                path: file.sourcePath,
                size: file.size,
                kind: 'file'
            };
        });
    }
    async reset() {
        this.sourcePaths.clear();
        const temporaries = Array.from(this.temporaryPaths);
        this.temporaryPaths.clear();
        for (const path of temporaries) {
            await this.tryDeleteFile(path);
        }
    }
    async tryDeleteFile(filePath) {
        try {
            await fs.promises.unlink(filePath);
        }
        catch (err) {
            console.warn(`TransferSender: failed to delete temporary file ${filePath}`, err);
        }
    }
}
