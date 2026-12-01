export class RateLimiter {
    bytesPerSecond;
    now;
    nextSlotAt = 0;
    constructor(bytesPerSecond, now = Date.now) {
        this.bytesPerSecond = bytesPerSecond;
        this.now = now;
    }
    take(bytes) {
        const now = this.now();
        const start = Math.max(now, this.nextSlotAt);
        this.nextSlotAt = start + (bytes / this.bytesPerSecond) * 1000;
        const wait = start - now;
        if (wait <= 0)
            return Promise.resolve();
        return new Promise((resolve) => setTimeout(resolve, wait));
    }
}
