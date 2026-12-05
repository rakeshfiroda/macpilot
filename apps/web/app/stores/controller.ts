import { defineStore } from 'pinia';
import { exportPublicKey, generateControllerKeyPair } from '@macpilot/protocol';
import { api } from '~/utils/api';
import { keyStore, type ControllerIdentity } from '~/utils/keyStore';

export interface DeviceSummary {
  id: string;
  name: string;
  model: string | null;
  osVersion: string | null;
  architecture: 'arm64' | 'x86_64' | null;
  agentVersion: string | null;
  lastSeenAt: string | null;
  createdAt: string;
}

export interface ActivityItem {
  commandId: string;
  type: string;
  status: string;
  risk: string;
  createdAt: string;
  completedAt: string | null;
  errorCode: string | null;
  controllerName: string | null;
}

/** The user's Macs and this browser's controller identities (one per paired Mac). */
export const useControllerStore = defineStore('controller', () => {
  const auth = useAuth();
  const identities = shallowRef<Record<string, ControllerIdentity>>({});
  const devices = ref<DeviceSummary[]>([]);
  const loaded = ref(false);

  const userId = () => {
    const id = auth.session.value?.userId;
    if (!id) throw new Error('Not signed in.');
    return id;
  };

  async function load() {
    const token = await auth.accessToken();
    if (!token) return;
    const [list, ids] = await Promise.all([
      api<{ devices: DeviceSummary[] }>('/api/v1/devices', { accessToken: token }),
      keyStore.all(userId()),
    ]);
    devices.value = list.devices;
    identities.value = Object.fromEntries(ids.map((i) => [i.deviceId, i]));
    loaded.value = true;
  }

  /** Key for an in-progress pairing; persisted so a reload does not lose it. */
  async function pendingKey() {
    const uid = userId();
    const pending = await keyStore.getPending(uid);
    if (pending) return pending;
    const kp = await generateControllerKeyPair();
    const k = { privateKey: kp.privateKey, publicKey: await exportPublicKey(kp.publicKey) };
    await keyStore.putPending(uid, k);
    return k;
  }

  async function savePaired(deviceId: string, controllerId: string, keyId: string, name: string) {
    const uid = userId();
    const k = await pendingKey();
    const id: ControllerIdentity = {
      deviceId,
      controllerId,
      keyId,
      userId: uid,
      name,
      privateKey: k.privateKey,
      publicKey: k.publicKey,
      createdAt: Date.now(),
    };
    await keyStore.put(id);
    await keyStore.removePending(uid);
    identities.value = { ...identities.value, [deviceId]: id };
  }

  async function forget(deviceId: string) {
    await keyStore.remove(userId(), deviceId);
    const { [deviceId]: _, ...rest } = identities.value;
    identities.value = rest;
  }

  /** Short-lived Ably TokenRequest, signed with the controller key for this Mac. */
  async function realtimeToken(deviceId: string) {
    const token = await auth.accessToken();
    const id = identities.value[deviceId];
    if (!token) throw new Error('Your session has expired. Sign in again.');
    if (!id) throw new Error('This phone is not paired with this Mac.');
    const r = await api<{ deviceIds: string[]; tokenRequest: any }>('/api/v1/realtime/token', {
      accessToken: token,
      body: { controllerId: id.controllerId, keyId: id.keyId },
      signWith: id.privateKey,
    });
    return r.tokenRequest;
  }

  /** Report a finished command for the account's activity log (server keeps audited types only). */
  async function reportActivity(
    deviceId: string,
    e: { id: string; type: string; status: string; at: number; error?: { code: string } },
  ) {
    const token = await auth.accessToken();
    const id = identities.value[deviceId];
    if (!token || !id) return;
    const code = e.error?.code;
    await api(`/api/v1/devices/${deviceId}/activity`, {
      accessToken: token,
      body: {
        controllerId: id.controllerId,
        keyId: id.keyId,
        commandId: e.id,
        type: e.type,
        status: e.status,
        sentAt: Math.round(e.at),
        errorCode: code && /^[A-Z0-9_]{1,64}$/.test(code) ? code : null,
      },
      signWith: id.privateKey,
    });
  }

  async function activity(deviceId: string) {
    const token = await auth.accessToken();
    if (!token) throw new Error('Your session has expired. Sign in again.');
    return api<{ items: ActivityItem[] }>(`/api/v1/devices/${deviceId}/activity?limit=50`, {
      accessToken: token,
    });
  }

  return {
    identities,
    devices,
    loaded,
    load,
    pendingKey,
    savePaired,
    forget,
    realtimeToken,
    reportActivity,
    activity,
  };
});
