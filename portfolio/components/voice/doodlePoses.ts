import type { VoiceAgentPhase } from '@/lib/voiceAgentProtocol';

/**
 * Where every joint sits at rest: on the phone, listening, with a small smile. Positions are in units of the 100-unit
 * drawing, turns in degrees, gazes from -1 to 1, and everything else from 0 to 1.
 */
export const REST = {
  headTurn: 0, headX: 0, headY: 0, faceX: 0, faceY: 0,
  eyeX: 0, eyeY: 0, lids: 1, happy: 0,
  browL: 0, browLTilt: 0, browR: 0, browRTilt: 0,
  mouthWidth: 14.7, mouthCurve: 2.3, mouthOpen: 0, mouthRound: 0, mouthTeeth: 0, mouthSmirk: 0.4, tongue: 0,
  shoulders: 0, hair: 0,
  phoneX: 0, phoneY: 0, phoneTurn: 0, phoneAtEar: 1,
  handX: 20, handY: 116, handTurn: 0, handFlip: 1, handOnHead: 0, elbowX: 24, elbowY: 136,
  index: 0, indexBend: 0, middle: 0, ring: 0, pinky: 0, spread: 1, thumb: 48, thumbLength: 1,
  pad: 0,
  talking: 0, waving: 0, writing: 0, ringing: 0, swaying: 0, tapping: 0,
};
export type ChannelName = keyof typeof REST;
export type HeldProp = 'pencil' | 'shaker';
export interface DoodlePose {
  to?: Partial<Record<ChannelName, number>>;
  held?: HeldProp;
}

/** Lids fall faster than they open. */
export const BLINK = { close: 75, hold: 35, open: 150 } as const;

/** The handset rings in his hand and he looks at it; when the call connects he lifts it to his ear. */
const RINGING: DoodlePose = { to: { phoneX: -3, phoneY: 27, phoneTurn: -30, phoneAtEar: 0, ringing: 1, eyeX: 0.75, eyeY: 1, faceX: 0.6, faceY: 0.7, headTurn: 3, browL: -1.2, browR: -1.4, browLTilt: -3, browRTilt: 3, mouthCurve: 1.6 } };

/** What each part of a call does to him, on top of REST. */
export const PHASE_POSES: Record<VoiceAgentPhase, DoodlePose> = {
  idle: {},
  listening: {},
  entering: RINGING,
  connecting: RINGING,
  speaking: { to: { browL: -0.3, browR: -0.3 } },
  // Finger tapping his chin, eyes on the dots above.
  thinking: { to: { eyeX: -0.75, eyeY: -1, faceX: -0.5, faceY: -0.6, headTurn: -3, browL: -1.6, browLTilt: 4, browR: 0.7, browRTilt: 3, mouthWidth: 9.5, mouthCurve: -0.6, mouthSmirk: 0.9, handX: 35, handY: 94, handTurn: 20, handFlip: -1, handOnHead: 1, elbowX: 22, elbowY: 124, index: -0.05, indexBend: 14, middle: 0.8, ring: 0.85, pinky: 0.9, spread: 0.3, thumb: 30, thumbLength: 0.85, tapping: 1 } },
  // Head down over a notepad, tip of his tongue out.
  acting: { held: 'pencil', to: { eyeX: -0.35, eyeY: 1.2, faceX: -0.5, faceY: 1, headTurn: -4, headY: 1, browL: 1, browLTilt: 5, browR: 1, browRTilt: -5, lids: 0.86, mouthWidth: 12.5, mouthCurve: 1.8, tongue: 1, pad: 1, writing: 1, handX: 18, handY: 87.5, handTurn: 86, handFlip: -1, elbowX: -12, elbowY: 112, index: 0.25, indexBend: 26, middle: 0.5, ring: 0.7, pinky: 0.8, spread: 0.35, thumb: 34, thumbLength: 0.9 } },
  // The line went dead: he takes the handset from his ear and looks at it.
  error: { to: { phoneX: -5, phoneY: 23, phoneTurn: -36, phoneAtEar: 0, eyeX: 0.8, eyeY: 0.9, faceX: 0.7, faceY: 0.7, headTurn: 5, browL: -1.5, browLTilt: -11, browR: -1.2, browRTilt: 9, mouthWidth: 10.5, mouthCurve: -2.6, mouthSmirk: 0, shoulders: 0.8 } },
  // The phone goes down and he waves.
  exiting: { to: { phoneX: 5, phoneY: 62, phoneTurn: -24, phoneAtEar: 0, headTurn: -4, happy: 1, browL: -1.4, browR: -1.4, mouthWidth: 16, mouthCurve: 3.4, mouthOpen: 0.5, mouthTeeth: 1, mouthSmirk: 0, handX: 14.5, handY: 66, handTurn: -8, elbowX: 25, elbowY: 118, spread: 1.5, thumb: 54, waving: 1 } },
};

const OPEN_HAND = { handX: 17, handY: 80, handTurn: -14, elbowX: 27, elbowY: 122, spread: 1.15, ring: 0.18, pinky: 0.22, thumb: 56 } as const;

/** Small things he does between and during lines, each with how long it lasts in ms. */
export const BITS = {
  look: { ms: 1500, to: {} },
  page: { ms: 2100, to: {} },
  brow: { ms: 1200, to: { browR: -1.8, browRTilt: -6, mouthSmirk: 1.3 } },
  tilt: { ms: 2100, to: { headTurn: -6, faceX: -0.3, browL: -0.7, browR: -0.7 } },
  nod: { ms: 260, to: { headY: 3.6, faceY: 0.8 } },
  grin: { ms: 1700, to: { mouthWidth: 16, mouthCurve: 3.2, mouthOpen: 0.5, mouthTeeth: 1, happy: 0.35, browL: -1.2, browR: -1.2, headTurn: 2 } },
  // The time, on the wrist that holds the phone.
  watch: { ms: 1500, to: { eyeX: 1, eyeY: 1.1, faceX: 0.7, faceY: 0.9, headTurn: 2, browL: -1.3 } },
  chin: { ms: 3000, to: { ...PHASE_POSES.thinking.to, eyeX: 0, eyeY: 0, faceX: 0, faceY: 0, browL: -0.6, browR: 0.3, mouthWidth: 12, mouthCurve: 1.4, tapping: 0 } },
  hum: { ms: 3000, to: { swaying: 1, mouthWidth: 4.4, mouthRound: 1, mouthOpen: 0.4, mouthSmirk: 0, happy: 0.3, browL: -1, browR: -1 } },
  sip: { ms: 1500, held: 'shaker', to: { handX: 37, handY: 88, handTurn: 74, handFlip: -1, handOnHead: 1, elbowX: -4, elbowY: 114, spread: 0.35, thumb: 30, eyeX: -0.2, eyeY: 0.9, faceY: 0.4, mouthWidth: 8 } },
  // Gestures while he talks: an open hand, one finger up for a point, a hand on his chest.
  explain: { ms: 2600, to: OPEN_HAND },
  point: { ms: 2100, to: { ...OPEN_HAND, handTurn: -8, handY: 78, index: 0, middle: 0.9, ring: 0.95, pinky: 0.95, spread: 0.4, thumb: 20, thumbLength: 0.75, browL: -1.2, browR: -1.2 } },
  chest: { ms: 2300, to: { handX: 30, handY: 99, handTurn: 48, handFlip: -1, elbowX: 6, elbowY: 122, spread: 0.7, thumb: 38, headTurn: -2 } },
  hello: { ms: 1500, to: { ...PHASE_POSES.exiting.to, phoneX: 0, phoneY: 0, phoneTurn: 0, phoneAtEar: 1, happy: 0.4, headTurn: 3 } },
} as const satisfies Record<string, DoodlePose & { ms: number }>;
export type DoodleBit = keyof typeof BITS;

/** The shaker is at his lips; this tips it up. */
export const SIP_TILT: DoodlePose = { held: 'shaker', to: { ...BITS.sip.to, handTurn: 97, handX: 32, handY: 80, headTurn: -5, faceY: -0.5, lids: 0.55, eyeY: 0.4 } };

/** What he may do in each phase; a repeated entry is likelier. The other phases have a pose of their own to hold. */
export const REPERTOIRE: Partial<Record<VoiceAgentPhase, readonly DoodleBit[]>> = {
  idle: ['look', 'look', 'page', 'page', 'brow', 'tilt', 'nod', 'grin', 'watch', 'chin', 'hum', 'sip'],
  listening: ['look', 'look', 'page', 'page', 'brow', 'tilt', 'nod', 'nod', 'nod', 'grin', 'chin', 'hum', 'sip'],
  speaking: ['explain', 'explain', 'explain', 'point', 'chest', 'look', 'page', 'tilt'],
};
/** He settles in before the ones that need a prop. */
export const SETTLED_BITS: readonly DoodleBit[] = ['sip', 'hum', 'chin'];
