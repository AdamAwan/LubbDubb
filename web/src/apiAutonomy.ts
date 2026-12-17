import type { AutonomyPayload, PassSendBack, SwitchRequest } from '../../src/wire.js';
import { authFetch, json, post } from './apiTransport.js';

// → docs/spec/autonomy.md#in-the-cockpit

export const getAutonomy = (): Promise<AutonomyPayload> =>
  authFetch('/api/autonomy').then((r) => json<AutonomyPayload>(r));

export const setSwitch = (body: SwitchRequest): Promise<AutonomyPayload> =>
  post<AutonomyPayload>('/api/autonomy/switch', body);

export const spotChecked = (): Promise<AutonomyPayload> => post<AutonomyPayload>('/api/autonomy/spot-check');

export const sendBackPass = (id: number, body: PassSendBack): Promise<AutonomyPayload> =>
  post<AutonomyPayload>(`/api/autonomy/passes/${id}/send-back`, body);
