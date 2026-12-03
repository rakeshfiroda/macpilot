import { PROTOCOL_VERSION } from '@macpilot/protocol';

export default defineEventHandler(() => ({ status: 'ok', protocolVersion: PROTOCOL_VERSION }));
