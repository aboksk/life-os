export const browserTimeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
export function timeZones(current: string) {
  const all = new Set(['UTC', ...Intl.supportedValuesOf('timeZone'), current]);
  return [...all].sort().map((z) => [z, z.replaceAll('_', ' ')] as const);
}
