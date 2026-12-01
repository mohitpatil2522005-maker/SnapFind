export const DEVICE_TYPES = new Set([
    'desktop',
    'laptop',
    'phone',
    'tablet',
    'unknown'
]);
export function isDeviceType(value) {
    return typeof value === 'string' && DEVICE_TYPES.has(value);
}
