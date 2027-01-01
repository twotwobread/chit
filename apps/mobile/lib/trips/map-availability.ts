export function canMountMap(platform: string, configured: unknown) {
  return platform !== 'android' || configured === true;
}
