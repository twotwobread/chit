// The share extension wakes the app with a transport URL. The receiver reads the native payload.
export function redirectSystemPath({ path, initial }: { path: string; initial: boolean }) {
  if (/^ium:\/\/dataUrl=iumShareKey#/i.test(path)) return initial ? '/' : '';
  return path;
}
