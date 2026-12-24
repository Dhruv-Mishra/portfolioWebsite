import { HAND_HIDDEN_Y, type DoodleFrame, type DoodlePainter } from '@/components/voice/doodleDrawing';
import { BLINK, REST, type ChannelName, type DoodlePose, type HeldProp } from '@/components/voice/doodlePoses';
import type { MouthShape } from '@/lib/mouthTrack';

/** How each joint moves: frequency in Hz, damping (1 settles without overshoot), and how softly it sets off in ms. */
const MOTION: Record<ChannelName, readonly [hz: number, damping: number, ease: number]> = {
  headTurn: [1.7, 0.85, 90], headX: [1.6, 0.9, 90], headY: [2, 0.85, 60], faceX: [2, 0.9, 60], faceY: [2, 0.9, 60],
  eyeX: [9, 1, 0], eyeY: [9, 1, 0], lids: [6, 0.9, 0], happy: [4, 1, 0],
  browL: [4.5, 0.75, 0], browLTilt: [4.5, 0.8, 0], browR: [4.5, 0.75, 0], browRTilt: [4.5, 0.8, 0],
  mouthWidth: [5, 0.85, 0], mouthCurve: [5, 0.85, 0], mouthOpen: [5, 0.9, 0], mouthRound: [5, 1, 0], mouthTeeth: [5, 1, 0], mouthSmirk: [4, 0.8, 0], tongue: [4, 0.9, 0],
  hair: [2.6, 0.24, 0],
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
const LANDING_S = 0.6;
const FLIGHT_SHARPNESS = 2.5;
/** A joint sleeps once it is this close to its goal: about a tenth of a pixel for positions and turns, and less for the
   channels that run from 0 to 1. His hair would otherwise go on quivering, unseen, for another second. */
const STILL = 0.012;
const STILL_UNITS = 0.05;
const STILL_HAIR = 0.2;
const IN_UNITS = /(Turn|Tilt|[a-z]X|[a-z]Y|Width|Bend|^thumb)$/;
const stillness = (name: ChannelName) => (name === 'hair' ? STILL_HAIR : IN_UNITS.test(name) && !/^(eye|face)/.test(name) ? STILL_UNITS : STILL);

const NECK = { x: 48, y: 80 };
const EAR = { x: 79, y: 53 };
const CHIN = { x: 49, y: 68 };
const RAD = Math.PI / 180;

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
  private readonly still: number;

  constructor(readonly name: ChannelName) {
    const [hz, damping, ease] = MOTION[name];
    const w = 2 * Math.PI * hz;
    this.x = this.goal = this.led = REST[name];
    this.pull = w * w;
    this.drag = 2 * damping * w;
    this.ease = ease / 1000;
    this.still = stillness(name);
  }

  aim(goal: number) {
    if (goal === this.goal) return;
    this.goal = goal;
    this.asleep = false;
  }

  kick(speed: number) {
    this.speed += speed;
    if (Math.abs(this.speed) > this.still * 10) this.asleep = false;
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
    if (Math.abs(this.x - this.goal) < this.still && Math.abs(this.speed) < this.still * 10) this.snap();
  }
}

export interface DoodleRig {
  /** Connects a drawing. The pose carries over, so a second portrait can take over from the first mid-movement. */
  attach(painter: DoodlePainter, options: { readMouth: () => MouthShape | null; still: boolean; small: boolean }): () => void;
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
/** A slow, never-repeating wander between -1 and 1. */
const drift = (t: number, seed: number) => Math.sin(t * 1.27 + seed) * 0.6 + Math.sin(t * 2.31 + seed * 2.7) * 0.4;

/**
 * Works out where every part of him is, frame by frame, for doodleDrawing.ts to paint. Every joint is a spring that heads for the current pose and keeps its speed when
 * the pose changes, so no movement ever restarts or jumps. On top of the pose come the things that follow a clock or the
 * voice: talking, waving, writing, a ringing handset. The loop sleeps when everything is still; breathing and swaying are
 * CSS and carry on without it.
 */
export function createDoodleRig(): DoodleRig {
  const joints = CHANNELS.map((name) => new Joint(name));
  const at = Object.fromEntries(joints.map((joint) => [joint.name, joint])) as Record<ChannelName, Joint>;
  const now: DoodleFrame = {
    headX: 0, headY: 0, headTurn: 0, faceX: 0, faceY: 0, noseX: 0, noseY: 0, hair: 0,
    lids: 1, happy: 0, eyeX: 0, eyeY: 0, browL: 0, browLTilt: 0, browR: 0, browRTilt: 0,
    mouthWidth: 0, mouthCurve: 0, mouthOpen: 0, mouthRound: 0, mouthSmirk: 0, mouthLift: 0, teeth: 0, tongue: 0, dimples: 0,
    phoneX: 0, phoneY: 0, phoneTurn: 0, handX: 0, handY: 0, handTurn: 0, handFlip: 1, elbowX: 0, elbowY: 0,
    index: { angle: 0, length: 0, bend: 0 }, middle: { angle: 0, length: 0, bend: 0 }, ring: { angle: 0, length: 0, bend: 2 },
    pinky: { angle: 0, length: 0, bend: 5 }, thumb: { angle: 0, length: 0, bend: -22 },
    held: null, pad: 0, written: 0, writtenInk: 0, near: 0, far: 0,
  };
  let painter: DoodlePainter | null = null;
  let flying = false;
  let landsAt = 0;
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

  const poseFace = (beat: number) => {
    const t = at.talking.x;
    const since = (clock - blinkAt) * 1000;
    const shut = since < BLINK.close ? since / BLINK.close
      : since < BLINK.close + BLINK.hold ? 1
        : clamp(1 - (since - BLINK.close - BLINK.hold) / BLINK.open);
    now.lids = Math.max(0, at.lids.x) * (1 - shut * shut * (3 - 2 * shut));
    now.happy = clamp(at.happy.x);
    now.eyeX = at.eyeX.x;
    now.eyeY = at.eyeY.x;
    now.browL = at.browL.x - beat * t * 1.5;
    now.browLTilt = at.browLTilt.x;
    now.browR = at.browR.x - beat * t * 1.5;
    now.browRTilt = at.browRTilt.x;
    now.noseX = at.faceX.x * 0.7;
    now.noseY = at.faceY.x * 0.4;

    now.mouthWidth = mix(at.mouthWidth.x, mix(8.2, 14.6, speech.wide) - speech.open * 1.2, t);
    now.mouthOpen = Math.max(0, mix(at.mouthOpen.x, speech.open, t));
    now.mouthRound = clamp(mix(at.mouthRound.x, (1 - speech.wide) * 0.8 + speech.open * 0.3, t));
    now.mouthCurve = mix(at.mouthCurve.x, 0.6 + at.mouthCurve.x * 0.45, t);
    now.mouthSmirk = at.mouthSmirk.x;
    now.mouthLift = speech.open * t * 0.8;
    now.teeth = mix(at.mouthTeeth.x, Math.max(speech.teeth, 0.3), t);
    now.tongue = at.tongue.x * (1 - t);
    now.dimples = clamp(now.mouthCurve * 0.55 + at.mouthSmirk.x * 0.4) * (1 - now.mouthOpen * t * 0.6);
  };

  const poseBody = (beat: number) => {
    const t = at.talking.x;
    const turn = at.headTurn.x + drift(clock, 1) * 2.4 * t + Math.sin(clock * 2 * Math.PI / 1.5) * at.swaying.x * 4;
    const headX = at.headX.x + drift(clock * 0.8, 4) * 0.7 * t;
    const headY = at.headY.x + (beat * 1.9 + drift(clock * 0.9, 2) * 0.35) * t;
    now.headX = headX;
    now.headY = headY;
    now.headTurn = turn;
    now.faceX = (at.faceX.x + drift(clock * 0.7, 6) * 0.35 * t) * 1.7;
    now.faceY = at.faceY.x * 1.5 + beat * t * 0.3;
    now.hair = clamp(at.hair.x, -5, 5);

    const cos = Math.cos(turn * RAD);
    const sin = Math.sin(turn * RAD);
    /** How far a point on his head has moved from where it was drawn. */
    const carriedX = (x: number, y: number) => headX + NECK.x + (x - NECK.x) * cos - (y - NECK.y) * sin - x;
    const carriedY = (x: number, y: number) => headY + NECK.y + (x - NECK.x) * sin + (y - NECK.y) * cos - y;

    const shake = burst();
    now.phoneTurn = at.phoneTurn.x + turn * at.phoneAtEar.x + Math.sin(clock * 74) * shake * 3.4;
    now.phoneX = EAR.x + at.phoneX.x + carriedX(EAR.x, EAR.y) * at.phoneAtEar.x;
    now.phoneY = EAR.y + at.phoneY.x + carriedY(EAR.x, EAR.y) * at.phoneAtEar.x - shake * 1.2;

    const wave = Math.sin(clock * 2 * Math.PI * 1.9) * at.waving.x;
    const stroke = clock * 2 * Math.PI;
    const line = (clock / 1.9) % 1;
    // A pencil line across the page, then a quick glide back to its start.
    const across = line < 0.82 ? line / 0.82 : 0.5 + 0.5 * Math.cos((line - 0.82) / 0.18 * Math.PI);
    const pressing = line < 0.82 ? 1 : 0;
    now.handTurn = at.handTurn.x + wave * 15 + beat * t * 7 + drift(clock * 1.1, 8) * 3 * t;
    now.handX = at.handX.x + carriedX(CHIN.x, CHIN.y) * at.handOnHead.x + wave * 1.6 + drift(clock, 3) * 1.1 * t + at.writing.x * (across * 13 + Math.sin(stroke * 4.1) * 0.5);
    now.handY = at.handY.x + carriedY(CHIN.x, CHIN.y) * at.handOnHead.x + beat * t * 2.6 + drift(clock * 1.2, 5) * 0.8 * t + at.writing.x * (Math.sin(stroke * 5.3) * 0.9 * pressing - (1 - pressing) * 1.4 + across * 0.5);
    now.handFlip = at.handFlip.x;
    now.elbowX = at.elbowX.x;
    now.elbowY = at.elbowY.x;
    now.held = held;
    now.pad = at.pad.x;
    now.written = clamp(line / 0.82) * at.writing.x;
    now.writtenInk = line < 0.82 ? 1 : clamp(1 - (line - 0.82) / 0.14);
    if (now.handY > HAND_HIDDEN_Y) return;

    const tap = Math.max(0, Math.sin(clock * 2 * Math.PI * 1.6)) * at.tapping.x;
    const flutter = (seed: number) => drift(clock * 1.4, seed) * 3 * t - wave * 5;
    const curl = (value: number) => mix(1, 0.2, value);
    now.index.angle = 7 * at.spread.x + flutter(1);
    now.index.length = 10.6 * curl(at.index.x);
    now.index.bend = at.indexBend.x - 4 - tap * 26 - beat * t * 6;
    now.middle.angle = 1.5 * at.spread.x + flutter(1.6);
    now.middle.length = 11.6 * curl(at.middle.x);
    now.middle.bend = -2 - tap * 8;
    now.ring.angle = -5 * at.spread.x + flutter(2.2);
    now.ring.length = 10.8 * curl(at.ring.x);
    now.pinky.angle = -13 * at.spread.x + flutter(2.8);
    now.pinky.length = 8.7 * curl(at.pinky.x);
    now.thumb.angle = at.thumb.x + beat * t * 5;
    now.thumb.length = 10 * at.thumbLength.x;
  };

  const draw = () => {
    const beat = clamp((stress - calm) * 2.4, -0.4, 1);
    poseBody(beat);
    poseFace(beat);
    now.near = near;
    now.far = far;
    painter?.paint(now);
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

  const tick = (time: number) => {
    if (time - last < MIN_FRAME_MS) {
      frame = requestAnimationFrame(tick);
      return;
    }
    const passed = Math.min((time - last) / 1000, MAX_FRAME_S);
    last = time;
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
    if (flying && clock > landsAt) {
      flying = false;
      painter?.sharpen(1);
    }
    draw();
    frame = 0;
    if (isStill()) return;
    if (small && pace() < QUIET_PACE) waiting = setTimeout(() => { waiting = undefined; frame = requestAnimationFrame(tick); }, QUIET_WAIT_MS);
    else frame = requestAnimationFrame(tick);
  };

  const wake = () => {
    if (frame || waiting || still || !painter) return;
    last = performance.now();
    frame = requestAnimationFrame(tick);
  };

  return {
    attach(next, { readMouth, still: holdStill, small: inDock }) {
      painter = next;
      mouthOf = readMouth;
      still = holdStill;
      small = inDock;
      // The dock portrait starts out blown up to the size of the large one, so it is drawn sharper until it has landed.
      flying = small && placed && !still;
      landsAt = clock + LANDING_S;
      painter.sharpen(flying ? FLIGHT_SHARPNESS : 1);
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
        painter = null;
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
