import fs from '../../../port/bare-shims.js';
export function fileExists(filePath) {
    return new Promise((resolve) => {
        ;
        fs.stat(filePath, (err) => resolve(!err));
    });
}
