/** Realtime channel naming (spec section 22.1). Device IDs are UUIDs. */
export const channels = {
  commands: (deviceId: string) => `device:${deviceId}:commands`,
  results: (deviceId: string) => `device:${deviceId}:results`,
  state: (deviceId: string) => `device:${deviceId}:state`,
  presence: (deviceId: string) => `device:${deviceId}:presence`,
} as const;

export type ChannelRole = 'controller' | 'device';

/**
 * Ably token capability for a principal. Controllers may only publish commands and
 * read results/state/presence; the device is the mirror image. Nobody gets wildcards
 * across devices.
 */
export function capabilityFor(
  role: ChannelRole,
  deviceIds: readonly string[],
): Record<string, string[]> {
  const cap: Record<string, string[]> = {};
  for (const id of deviceIds) {
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(id)) {
      throw new Error('invalid device id');
    }
    if (role === 'controller') {
      cap[channels.commands(id)] = ['publish'];
      cap[channels.results(id)] = ['subscribe'];
      cap[channels.state(id)] = ['subscribe', 'history'];
      cap[channels.presence(id)] = ['subscribe', 'presence'];
    } else {
      cap[channels.commands(id)] = ['subscribe'];
      cap[channels.results(id)] = ['publish'];
      cap[channels.state(id)] = ['publish'];
      cap[channels.presence(id)] = ['presence', 'publish'];
    }
  }
  return cap;
}
