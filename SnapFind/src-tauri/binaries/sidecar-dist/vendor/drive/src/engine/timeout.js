export class Timeout {
    ms;
    onExpire;
    timer = null;
    constructor(ms, onExpire) {
        this.ms = ms;
        this.onExpire = onExpire;
    }
    start() {
        if (this.timer)
            return;
        this.schedule();
    }
    restart() {
        this.stop();
        this.schedule();
    }
    stop() {
        if (!this.timer)
            return;
        clearTimeout(this.timer);
        this.timer = null;
    }
    schedule() {
        this.timer = setTimeout(() => {
            this.timer = null;
            this.onExpire();
        }, this.ms);
        this.timer.unref?.();
    }
}
