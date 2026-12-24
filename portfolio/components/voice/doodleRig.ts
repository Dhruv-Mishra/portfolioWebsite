import { BLINK, REST, type ChannelName, type DoodlePose, type HeldProp } from '@/components/voice/doodlePoses';
import type { MouthShape } from '@/lib/mouthTrack';

/** How each joint moves: frequency in Hz, damping (1 settles without overshoot), and how softly it sets off in ms. */
const MOTION: Record<ChannelName, readonly [hz: number, damping: number, ease: number]> = {
  headTurn: [1.7, 0.85, 90], headX: [1.6, 0.9, 90], headY: [2, 0.85, 60], faceX: [2, 0.9, 60], faceY: [2, 0.9, 60],
  eyeX: [9, 1, 0], eyeY: [9, 1, 0], lids: [6, 0.9, 0], happy: [4, 1, 0],
  browL: [4.5, 0.75, 0], browLTilt: [4.5, 0.8, 0], browR: [4.5, 0.75, 0], browRTilt: [4.5, 0.8, 0],
  mouthWidth: [5, 0.85, 0], mouthCurve: [5, 0.85, 0], mouthOpen: [5, 0.9, 0], mouthRound: [5, 1, 0], mouthTeeth: [5, 1, 0], mouthSmirk: [4, 0.8, 0], tongue: [4, 0.9, 0],
  shoulders: [1.8, 0.85, 80], hair: [2.6, 0.24, 0],
  phoneX: [1.7, 0.9, 80], phoneY: [1.5, 0.84, 80], phoneTurn: [1.8, 0.8, 110], phoneAtEar: [2, 1, 60],
  handX: [1.75, 0.9, 80], handY: [1.6, 0.86, 80], handTurn: [1.9, 0.72, 130], handFlip: [2, 1, 60], handOnHead: [2, 1, 60], elbowX: [1.5, 1, 80], elbowY: [1.5, 1, 80],
  index: [4, 0.8, 40], indexBend: [4, 0.8, 40], middle: [3.8, 0.8, 60], ring: [3.6, 0.8, 80], pinky: [3.4, 0.8, 100], spread: [3.5, 0.8, 50], thumb: [3.6, 0.8, 40], thumbLength: [3.6, 0.9, 40],
  pad: [1.8, 0.9, 40],
  talking: [3.5, 1, 0], waving: [3, 1, 0], writing: [3, 1, 0], ringing: [4, 1, 0], swaying: [1.6, 0.95, 60], tapping: [3, 1, 0],
};
const CHANNELS = Object.keys(MOTION) as ChannelName[];
/** While one of these is up, he moves on his own and the loop keeps running. */
const LIVELY: readonly ChannelName[] = ['talking', 'waving', 'writing', 'ringing', 'swaying', 'tapping'];

const STEP_S = 1 / 60;
/** On a 120 Hz screen, every other frame is plenty; breathing still runs at the full rate. */
const MIN_FRAME_MS = 10;
/** In the dock he is 72px tall. Unless a hand is on the move nothing travels a pixel per frame, so 30 a second look the
   same. Waiting before asking for a frame, rather than skipping one, saves the browser the work of an empty frame. */
const QUIET_WAIT_MS = 19;
const QUIET_PACE = 45;
const MAX_FRAME_S = 0.064;
const STILL = 0.015;
/** Below this the hand is out of the picture, where it can pick something up or put it down unseen. */
const HAND_HIDDEN_Y = 112;

const NECK = { x: 48, y: 80 };
const EAR = { x: 79, y: 53 };
/** From the middle of the handset down to the wrist that holds it. */
const PHONE_WRIST = 27.5;
const HAND_SIZE = 1.14;
const RAD = Math.PI / 180;

const PARTS = [
  'waveNear', 'waveFar', 'torso', 'head', 'features', 'hair', 'nose', 'lashL', 'lashR', 'whiteL', 'whiteR', 'lidClipL', 'lidClipR', 'irisL', 'irisR', 'browL', 'browR',
  'mouth', 'mouthLine', 'teeth', 'tongue', 'tip', 'lip', 'dimples',
  'phone', 'phoneArm', 'arm', 'hand', 'crease', 'thumbBack', 'thumbFront', 'index', 'middle', 'ring', 'pinky', 'pencil', 'shaker', 'pad', 'scribble',
] as const;
type PartName = (typeof PARTS)[number];
const ATTRIBUTES = ['transform', 'opacity', 'd', 'visibility', 'stroke-dashoffset'] as const;
type Attribute = (typeof ATTRIBUTES)[number];

/** One moving part of him: a damped spring with a soft start. */
class Joint {
  x: number;
  goal: number;
  asleep = true;
  private led: number;
  speed = 0;
  private readonly pull: number;
  private readonly drag: number;
  private readonly ease: number;

  constructor(readonly name: ChannelName) {
    const [hz, damping, ease] = MOTION[name];
    const w = 2 * Math.PI * hz;
    this.x = this.goal = this.led = REST[name];
    this.pull = w * w;
    this.drag = 2 * damping * w;
    this.ease = ease / 1000;
  }

  aim(goal: number) {
    if (goal === this.goal) return;
    this.goal = goal;
    this.asleep = false;
  }

  kick(speed: number) {
    this.speed += speed;
    if (Math.abs(speed) > STILL) this.asleep = false;
  }

  snap() {
    this.x = this.led = this.goal;
    this.speed = 0;
    this.asleep = true;
  }

  /** Moves on by `dt` seconds. Drag is applied implicitly, so a long frame cannot overshoot. */
  step(dt: number) {
    if (this.asleep) return;
    this.led = this.ease ? this.led + (this.goal - this.led) * (1 - Math.exp(-dt / this.ease)) : this.goal;
    this.speed = (this.speed + this.pull * (this.led - this.x) * dt) / (1 + this.drag * dt);
    this.x += this.speed * dt;
    if (Math.abs(this.x - this.goal) < STILL && Math.abs(this.speed) < STILL * 10) this.snap();
  }
}

export interface DoodleRig {
  /** Connects the drawing. The pose carries over, so a second portrait can take over from the first mid-movement. */
  attach(root: Element, readMouth: () => MouthShape | null, still: boolean): () => void;
  /** Moves toward a pose from wherever he is. */
  pose(next: DoodlePose): void;
  blink(): void;
  /** True the first time only: he says hello once per call. */
  greets(): boolean;
  /** Starts the loop; it stops by itself once he is still. */
  wake(): void;
}

const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const clamp = (value: number, low = 0, high = 1) => Math.min(high, Math.max(low, value));
/** Drawing steps per unit, set so that one step is about a tenth of a pixel at the size he is shown. */
const GRAIN = { hero: 20, dock: 8 } as const;
let grain: number = GRAIN.hero;
const n = (value: number) => Math.round(value * grain) / grain;
const fine = (value: number) => Math.round(value * 200) / 200;
/** A slow, never-repeating wander between -1 and 1. */
const drift = (t: number, seed: number) => Math.sin(t * 1.27 + seed) * 0.6 + Math.sin(t * 2.31 + seed * 2.7) * 0.4;

/** A finger from its knuckle: two joints, a rounded tip, and no line across the base so it grows out of the palm. */
function finger(x: number, y: number, angle: number, length: number, bend: number, half: number): string {
  const a = angle * RAD;
  const b = (angle + bend) * RAD;
  const mx = x + Math.sin(a) * length * 0.5;
  const my = y - Math.cos(a) * length * 0.5;
  const tx = mx + Math.sin(b) * length * 0.5;
  const ty = my - Math.cos(b) * length * 0.5;
  const m = (a + b) / 2;
  const [ax, ay, bx, by, kx, ky] = [Math.cos(a) * half, Math.sin(a) * half, Math.cos(b) * half * 0.92, Math.sin(b) * half * 0.92, Math.cos(m) * half, Math.sin(m) * half];
  return `M${n(x - ax)} ${n(y - ay)}Q${n(mx - kx)} ${n(my - ky)} ${n(tx - bx)} ${n(ty - by)}A${n(half * 0.92)} ${n(half * 0.92)} 0 0 1 ${n(tx + bx)} ${n(ty + by)}Q${n(mx + kx)} ${n(my + ky)} ${n(x + ax)} ${n(y + ay)}`;
}

/** Eye outline and lash line, from the outer corner to the inner one. `side` is 1 for the eye on the left. */
function eye(side: 1 | -1, lids: number, happy: number): { white: string; lash: string } {
  const at = (x: number) => n(side === 1 ? x : 98 - x);
  const low = 51.8 - happy * 7.4;
  const high = low - 8.4 * lids * (1 - happy * 0.45);
  const lash = `M${at(34.9)} ${n(mix(48.3, 48.9, happy))}Q${at(40.2)} ${n(high)} ${at(45.2)} 48.6`;
  return { lash, white: `${lash}Q${at(40.4)} ${n(low)} ${at(34.9)} 48.4Z` };
}

/**
 * Moves the drawing in VoiceDoodle.tsx. Every joint is a spring that heads for the current pose and keeps its speed when
 * the pose changes, so no movement ever restarts or jumps. On top of the pose come the things that follow a clock or the
 * voice: talking, waving, writing, a ringing handset. The loop sleeps when everything is still; breathing and swaying are
 * CSS and carry on without it.
 */
export function createDoodleRig(): DoodleRig {
  const joints = CHANNELS.map((name) => new Joint(name));
  const at = Object.fromEntries(joints.map((joint) => [joint.name, joint])) as Record<ChannelName, Joint>;
  let parts: Partial<Record<PartName, Element>> = {};
  let drawn = {} as Record<Attribute, Partial<Record<PartName, string>>>;
  let small = false;
  let mouthOf: () => MouthShape | null = () => null;
  let target: DoodlePose = {};
  let held: HeldProp | null = null;
  let still = false;
  let swapping = false;
  let placed = false;
  let greeted = false;
  let frame = 0;
  let waiting: ReturnType<typeof setTimeout> | undefined;
  let last = 0;
  let clock = 0;
  let blinkAt = -Infinity;
  const speech: MouthShape = { open: 0, wide: 0.5, teeth: 0 };
  let stress = 0;
  let calm = 0;
  let near = 0;
  let far = 0;

  const set = (part: PartName, name: Attribute, value: string) => {
    const seen = drawn[name];
    if (seen[part] === value) return;
    seen[part] = value;
    const element = parts[part];
    if (!element) return;
    if (element instanceof HTMLElement && (name === 'transform' || name === 'opacity')) element.style[name] = value;
    else element.setAttribute(name, value);
  };
  /** Starts a drawing from scratch, so everything is written once. */
  const blank = () => Object.fromEntries(ATTRIBUTES.map((name) => [name, {}])) as Record<Attribute, Partial<Record<PartName, string>>>;

  const aim = () => {
    const wanted = target.held ?? null;
    let goals = { ...REST, ...target.to };
    // Changing what he holds happens out of sight: the hand goes down, swaps, and comes back up.
    if (wanted !== held) {
      if (at.handY.x >= HAND_HIDDEN_Y || still || !placed) held = wanted;
      else goals = { ...goals, handX: at.handX.goal, handY: REST.handY + 6, handOnHead: 0, handTurn: at.handTurn.goal, handFlip: at.handFlip.goal, writing: 0 };
    }
    swapping = wanted !== held;
    for (const joint of joints) if (joint.name !== 'talking') joint.aim(goals[joint.name]);
  };

  /** "Brring brring", with the timing of the bell in VOICE_SOUND_TOKENS, then a rest. */
  const burst = () => {
    const since = clock % 1.9;
    const into = since < 0.56 ? since : since - 0.56;
    return into < 0.42 ? Math.sin(into / 0.42 * Math.PI) * at.ringing.x : 0;
  };

  const listen = (dt: number) => {
    const shape = mouthOf();
    at.talking.aim(shape ? 1 : 0);
    const follow = 1 - Math.exp(-dt / 0.024);
    const heard = shape ?? { open: 0, wide: 0.5, teeth: 0 };
    speech.open += (heard.open - speech.open) * follow;
    speech.wide += (heard.wide - speech.wide) * follow * 0.7;
    speech.teeth += (heard.teeth - speech.teeth) * follow;
    stress += (heard.open - stress) * (1 - Math.exp(-dt / 0.11));
    calm += (heard.open - calm) * (1 - Math.exp(-dt / 0.7));
    // The nearer arc answers first and the farther one follows it out.
    near += (Math.max(heard.open, burst()) - near) * (1 - Math.exp(-dt / 0.07));
    far += (near - far) * (1 - Math.exp(-dt / 0.11));
  };

  const drawFace = (beat: number) => {
    const t = at.talking.x;
    const since = (clock - blinkAt) * 1000;
    const shut = since < BLINK.close ? since / BLINK.close
      : since < BLINK.close + BLINK.hold ? 1
        : clamp(1 - (since - BLINK.close - BLINK.hold) / BLINK.open);
    const lids = Math.max(0, at.lids.x) * (1 - shut * shut * (3 - 2 * shut));
    for (const [side, white, lash, clip, iris] of [[1, 'whiteL', 'lashL', 'lidClipL', 'irisL'], [-1, 'whiteR', 'lashR', 'lidClipR', 'irisR']] as const) {
      const shape = eye(side, lids, clamp(at.happy.x));
      set(white, 'd', shape.white);
      set(clip, 'd', shape.white);
      set(lash, 'd', shape.lash);
      set(iris, 'transform', `translate(${n(at.eyeX.x * 2.3)} ${n(at.eyeY.x * 1.35)})`);
    }
    const lift = Math.round(beat * t * 10) * 0.15;
    set('browL', 'transform', `translate(0 ${n(at.browL.x - lift)}) rotate(${n(at.browLTilt.x)} 40 43)`);
    set('browR', 'transform', `translate(0 ${n(at.browR.x - lift)}) rotate(${n(at.browRTilt.x)} 58 43)`);
    set('nose', 'transform', `translate(${n(at.faceX.x * 0.7)} ${n(at.faceY.x * 0.4)})`);

    const width = mix(at.mouthWidth.x, mix(8.2, 14.6, speech.wide) - speech.open * 1.2, t);
    const open = Math.max(0, mix(at.mouthOpen.x, speech.open, t));
    const round = clamp(mix(at.mouthRound.x, (1 - speech.wide) * 0.8 + speech.open * 0.3, t));
    const curve = mix(at.mouthCurve.x, 0.6 + at.mouthCurve.x * 0.45, t);
    const height = open * 11;
    const left = 49 - width / 2;
    const right = 49 + width / 2;
    const leftY = 64.2 - curve * 0.25;
    const rightY = leftY - at.mouthSmirk.x;
    const reach = width * mix(0.32, 0.04, round);
    const top = curve * (1 - round) - round * height * 0.42 - speech.open * t * 0.8;
    const low = top + height;
    const upper = `M${n(left)} ${n(leftY)}C${n(left + reach)} ${n(leftY + top)} ${n(right - reach)} ${n(rightY + top)} ${n(right)} ${n(rightY)}`;
    const back = (drop: number) => `C${n(right - reach)} ${n(rightY + drop)} ${n(left + reach)} ${n(leftY + drop)} ${n(left)} ${n(leftY)}Z`;
    set('mouth', 'd', upper + back(low));
    set('mouthLine', 'd', upper);
    const bite = mix(at.mouthTeeth.x, Math.max(speech.teeth, 0.3), t);
    set('teeth', 'd', height > 1.4 ? upper + back(top + Math.min(height, 1.4 + bite * height)) : '');
    const floor = (leftY + rightY) / 2 + low * 0.75;
    set('tongue', 'd', height > 3 ? `M${n(49 - width * 0.28)} ${n(floor - height * 0.14)}Q49 ${n(floor - height * 0.5)} ${n(49 + width * 0.28)} ${n(floor - height * 0.14)}Q49 ${n(floor + height * 0.1)} ${n(49 - width * 0.28)} ${n(floor - height * 0.14)}Z` : '');
    set('lip', 'd', `M${n(49 - width * 0.27)} ${n(floor - 0.2)}Q49 ${n(floor + 3.6)} ${n(49 + width * 0.27)} ${n(floor - 0.2)}Q49 ${n(floor + 0.9)} ${n(49 - width * 0.27)} ${n(floor - 0.2)}Z`);
    const tip = at.tongue.x * (1 - t);
    set('tip', 'd', tip > 0.04 ? `M51.4 ${n(floor - 0.5)}q${n(0.4 * tip)} ${n(4.6 * tip)} ${n(2.6)} ${n(4.2 * tip)}t2 ${n(-4.8 * tip)}Z` : '');
    set('dimples', 'd', `M${n(left - 1.3)} ${n(leftY - 1.3)}q-.8 1.1 0 2.4M${n(right + 1.1)} ${n(rightY - 1.4)}q.9 1.1.2 2.5`);
    set('dimples', 'opacity', String(fine(clamp(curve * 0.55 + at.mouthSmirk.x * 0.4) * (1 - open * t * 0.6))));
  };

  const drawBody = (beat: number) => {
    const t = at.talking.x;
    const turn = at.headTurn.x + drift(clock, 1) * 2.4 * t + Math.sin(clock * 2 * Math.PI / 1.5) * at.swaying.x * 4;
    const headX = at.headX.x + drift(clock * 0.8, 4) * 0.7 * t;
    const headY = at.headY.x + (beat * 1.9 + drift(clock * 0.9, 2) * 0.35) * t;
    const faceX = at.faceX.x + drift(clock * 0.7, 6) * 0.35 * t;
    set('torso', 'transform', `translateY(${n(at.shoulders.x + beat * t * 0.35)}%)`);
    set('head', 'transform', `translate(${n(headX)}%, ${n(headY)}%) rotate(${n(turn)}deg)`);
    set('features', 'transform', `translate(${n(faceX * 1.7)}%, ${n(at.faceY.x * 1.5 + beat * t * 0.3)}%)`);
    set('hair', 'transform', `skewX(${n(clamp(at.hair.x, -5, 5))}deg)`);

    const cos = Math.cos(turn * RAD);
    const sin = Math.sin(turn * RAD);
    /** How far a point on his head has moved from where it was drawn. */
    const carried = (x: number, y: number) => ({
      x: headX + NECK.x + (x - NECK.x) * cos - (y - NECK.y) * sin - x,
      y: headY + NECK.y + (x - NECK.x) * sin + (y - NECK.y) * cos - y,
    });

    const shake = burst();
    const ear = carried(EAR.x, EAR.y);
    const phoneTurn = at.phoneTurn.x + turn * at.phoneAtEar.x + Math.sin(clock * 74) * shake * 3.4;
    const phoneX = EAR.x + at.phoneX.x + ear.x * at.phoneAtEar.x;
    const phoneY = EAR.y + at.phoneY.x + ear.y * at.phoneAtEar.x - shake * 1.2;
    set('phone', 'transform', `translate(${n(phoneX)} ${n(phoneY)}) rotate(${n(phoneTurn)})`);
    const [wx, wy] = [phoneX + PHONE_WRIST * -Math.sin(phoneTurn * RAD), phoneY + PHONE_WRIST * Math.cos(phoneTurn * RAD)];
    set('phoneArm', 'transform', `translate(${n(wx)} ${n(wy)}) rotate(${n(Math.atan2(wx - 87, Math.max(134 - wy, 30)) / RAD)})`);

    const wave = Math.sin(clock * 2 * Math.PI * 1.9) * at.waving.x;
    const stroke = clock * 2 * Math.PI;
    const line = (clock / 1.9) % 1;
    // A pencil line across the page, then a quick glide back to its start.
    const across = line < 0.82 ? line / 0.82 : 0.5 + 0.5 * Math.cos((line - 0.82) / 0.18 * Math.PI);
    const pressing = line < 0.82 ? 1 : 0;
    const contact = carried(49, 68);
    const handTurn = at.handTurn.x + wave * 15 + beat * t * 7 + drift(clock * 1.1, 8) * 3 * t;
    const handX = at.handX.x + contact.x * at.handOnHead.x + wave * 1.6 + drift(clock, 3) * 1.1 * t + at.writing.x * (across * 13 + Math.sin(stroke * 4.1) * 0.5);
    const handY = at.handY.x + contact.y * at.handOnHead.x + beat * t * 2.6 + drift(clock * 1.2, 5) * 0.8 * t + at.writing.x * (Math.sin(stroke * 5.3) * 0.9 * pressing - (1 - pressing) * 1.4 + across * 0.5);
    const hidden = handY > HAND_HIDDEN_Y;
    set('arm', 'transform', `translate(${n(handX)} ${n(handY)}) rotate(${n(Math.atan2(handX - at.elbowX.x, at.elbowY.x - handY) / RAD)}) scale(${HAND_SIZE})`);
    set('hand', 'transform', `translate(${n(handX)} ${n(handY)}) rotate(${n(handTurn)}) scale(${fine(at.handFlip.x * HAND_SIZE)} ${HAND_SIZE})`);
    set('arm', 'visibility', hidden ? 'hidden' : 'visible');
    set('hand', 'visibility', hidden ? 'hidden' : 'visible');
    if (hidden) return;
    const tap = Math.max(0, Math.sin(clock * 2 * Math.PI * 1.6)) * at.tapping.x;
    const flutter = (seed: number) => drift(clock * 1.4, seed) * 3 * t - wave * 5;
    const curl = (value: number) => mix(1, 0.2, value);
    set('index', 'd', finger(4.1, -10.2, 7 * at.spread.x + flutter(1), 10.6 * curl(at.index.x), at.indexBend.x - 4 - tap * 26 - beat * t * 6, 1.95));
    set('middle', 'd', finger(1.4, -11, 1.5 * at.spread.x + flutter(1.6), 11.6 * curl(at.middle.x), -2 - tap * 8, 2));
    set('ring', 'd', finger(-1.5, -10.9, -5 * at.spread.x + flutter(2.2), 10.8 * curl(at.ring.x), 2, 1.95));
    set('pinky', 'd', finger(-4.2, -9.7, -13 * at.spread.x + flutter(2.8), 8.7 * curl(at.pinky.x), 5, 1.75));
    const thumb = finger(3.2, -4.4, at.thumb.x + beat * t * 5, 10 * at.thumbLength.x, -22, 2.15);
    set('thumbFront', 'd', at.handFlip.x > 0 ? thumb : '');
    set('thumbBack', 'd', at.handFlip.x > 0 ? '' : thumb);
    set('crease', 'opacity', String(fine(clamp(at.handFlip.x))));
    set('pencil', 'visibility', held === 'pencil' ? 'inherit' : 'hidden');
    set('shaker', 'visibility', held === 'shaker' ? 'inherit' : 'hidden');
  };

  const drawPad = () => {
    set('pad', 'transform', `translate(0 ${n((1 - at.pad.x) * 26)})`);
    set('pad', 'visibility', at.pad.x > 0.02 ? 'visible' : 'hidden');
    if (at.pad.x <= 0.02) return;
    const line = (clock / 1.9) % 1;
    set('scribble', 'stroke-dashoffset', String(fine(1 - clamp(line / 0.82) * at.writing.x)));
    set('scribble', 'opacity', String(fine(line < 0.82 ? 1 : clamp(1 - (line - 0.82) / 0.14))));
  };

  const draw = () => {
    grain = small ? GRAIN.dock : GRAIN.hero;
    const beat = clamp((stress - calm) * 2.4, -0.4, 1);
    drawBody(beat);
    drawFace(beat);
    drawPad();
    for (const [part, loud] of [['waveNear', near], ['waveFar', far]] as const) {
      set(part, 'opacity', String(fine(clamp(loud * 1.3))));
      set(part, 'transform', `scale(${fine(0.94 + loud * 0.09)})`);
    }
  };

  /** How fast the parts that travel furthest are going, in units a second. */
  const pace = () => Math.abs(at.handX.speed) + Math.abs(at.handY.speed) + Math.abs(at.handTurn.speed) * 0.4
    + Math.abs(at.phoneX.speed) + Math.abs(at.phoneY.speed) + Math.abs(at.headTurn.speed) * 0.6 + (at.waving.x + at.ringing.x) * 99;

  const isStill = () => !swapping
    && far < STILL
    && clock - blinkAt > (BLINK.close + BLINK.hold + BLINK.open) / 1000
    && joints.every((joint) => joint.asleep && (joint.x === 0 || !LIVELY.includes(joint.name)));

  /** Takes the pose at once, for his first one and for visitors who prefer no motion. */
  const settle = () => {
    aim();
    for (const joint of joints) {
      const lively = LIVELY.includes(joint.name);
      if (lively && still) joint.aim(0);
      if (!lively || still) joint.snap();
    }
    draw();
  };

  const tick = (now: number) => {
    if (now - last < MIN_FRAME_MS) {
      frame = requestAnimationFrame(tick);
      return;
    }
    const passed = Math.min((now - last) / 1000, MAX_FRAME_S);
    last = now;
    clock += passed;
    if (swapping) aim();
    listen(passed);
    const steps = Math.ceil(passed / STEP_S - 0.2);
    for (let i = 0; i < steps; i++) {
      const dt = passed / steps;
      for (const joint of joints) joint.step(dt);
      // His hair is dragged along a moment behind the head.
      if (!at.headTurn.asleep) at.hair.kick(-at.headTurn.speed * dt * 9);
    }
    draw();
    frame = 0;
    if (isStill()) return;
    if (small && pace() < QUIET_PACE) waiting = setTimeout(() => { waiting = undefined; frame = requestAnimationFrame(tick); }, QUIET_WAIT_MS);
    else frame = requestAnimationFrame(tick);
  };

  const wake = () => {
    if (frame || waiting || still || !parts.head) return;
    last = performance.now();
    frame = requestAnimationFrame(tick);
  };

  return {
    attach(root, readMouth, holdStill) {
      parts = {};
      for (const name of PARTS) parts[name] = root.querySelector(`[data-part="${name}"]`) ?? undefined;
      drawn = blank();
      small = root.getAttribute('data-size') === 'dock';
      mouthOf = readMouth;
      still = holdStill;
      // The first pose is simply where he is; only later ones are moved to.
      if (still || !placed) settle();
      else draw();
      placed = true;
      wake();
      return () => {
        cancelAnimationFrame(frame);
        clearTimeout(waiting);
        waiting = undefined;
        frame = 0;
        parts = {};
      };
    },
    pose(next) {
      target = next;
      if (still) settle();
      else aim();
      wake();
    },
    blink() {
      blinkAt = clock;
      wake();
    },
    greets() {
      const first = !greeted;
      greeted = true;
      return first;
    },
    wake,
  };
}
