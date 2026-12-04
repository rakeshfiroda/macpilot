import { describe, expect, it } from 'vitest';
import { validateDeviceState } from '../src/generated/validators.js';

const phase2State = {
  device: {
    name: 'MacBook Air',
    model: 'MacBookAir10,1',
    osVersion: '14.4',
    architecture: 'arm64',
  },
  connection: { remoteAccessPaused: false },
  audio: {
    output: {
      deviceId: 'BuiltInSpeakerDevice',
      deviceName: 'MacBook Air Speakers',
      volume: 40,
      muted: false,
      devices: [{ id: 'BuiltInSpeakerDevice', name: 'MacBook Air Speakers' }],
    },
    input: {
      deviceId: 'BuiltInMicrophoneDevice',
      deviceName: 'MacBook Air Microphone',
      volume: 60,
      muted: null,
      devices: [],
    },
  },
  power: {
    battery: { percent: 80, charging: true, pluggedIn: true, minutesRemaining: null },
    thermalState: 'nominal',
    keepAwake: {
      enabled: true,
      until: null,
      onlyWhileCharging: false,
      minBatteryPercent: 20,
      reason: 'user',
    },
  },
  monitor: {
    live: true,
    sampledAt: 1,
    cpuPercent: 12,
    memory: { usedBytes: 1, totalBytes: 2, pressure: 'normal' },
    disk: { freeBytes: 1, totalBytes: 2 },
    uptimeSeconds: 100,
  },
  apps: { running: [{ bundleId: 'com.apple.Safari', name: 'Safari', active: true }] },
  permissions: { accessibility: false },
  capabilities: { 'system.sleep': { supported: true, enabled: true } },
};

describe('Phase 2 device state', () => {
  it('accepts a full snapshot', () => {
    expect(validateDeviceState(phase2State)).toBe(true);
  });
  it('accepts a desktop Mac without a battery', () => {
    expect(validateDeviceState({ power: { battery: null } })).toBe(true);
  });
  it('rejects unknown fields and out-of-range values', () => {
    expect(validateDeviceState({ power: { thermalState: 'hot' } })).toBe(false);
    expect(validateDeviceState({ monitor: { cpuPercent: 101 } })).toBe(false);
    expect(validateDeviceState({ apps: { running: [{ bundleId: 'x', name: 'y' }] } })).toBe(false);
    expect(validateDeviceState({ audio: { input: { gain: 3 } } })).toBe(false);
  });
});
