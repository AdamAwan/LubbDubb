import type { AutonomyReading, GoalKind, SignOff, SwitchState } from '../types.js';

// → docs/spec/autonomy.md#in-the-cockpit

export type AutonomyPayload = AutonomyReading;

/** `POST /api/autonomy/switch`: the operator lets a sign-off go, or takes it back. */
export interface SwitchRequest {
  kind: GoalKind;
  signOff: SignOff;
  state: SwitchState;
}

/** `POST /api/autonomy/spot-check`: the newest pass the operator was shown, so one recorded since stays to be checked. */
export interface SpotCheckDone {
  seen: number | null;
}

/** `POST /api/autonomy/passes/:id/send-back`: a pass sent back from the spot-check. */
export interface PassSendBack {
  note: string;
}
