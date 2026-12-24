/** Everything the drawing needs for one frame. Positions are units of the 100-unit drawing, turns are degrees. */
export interface DoodleFrame {
  headX: number; headY: number; headTurn: number;
  /** How far his face has turned: the features slide by this over the skull, and the nose a little further. */
  faceX: number; faceY: number; noseX: number; noseY: number;
  hair: number;
  lids: number; happy: number; eyeX: number; eyeY: number;
  browL: number; browLTilt: number; browR: number; browRTilt: number;
  mouthWidth: number; mouthCurve: number; mouthOpen: number; mouthRound: number; mouthSmirk: number; mouthLift: number;
  teeth: number; tongue: number; dimples: number;
  phoneX: number; phoneY: number; phoneTurn: number;
  handX: number; handY: number; handTurn: number; handFlip: number; elbowX: number; elbowY: number;
  index: Finger; middle: Finger; ring: Finger; pinky: Finger; thumb: Finger;
  held: 'pencil' | 'shaker' | null;
  /** The notepad: how far it has come up, how much of the line is written, and how faded the line is. */
  pad: number; written: number; writtenInk: number;
  /** Loudness of the two sound arcs. */
  near: number; far: number;
}
interface Finger { angle: number; length: number; bend: number }
export interface DoodlePainter {
  paint(frame: DoodleFrame): void;
  /** Sets the canvas resolution, as a multiple of what his size on screen needs. */
  sharpen(scale: number): void;
}

const INK = '#2a1c17';
const SKIN = '#dca67e';
const HAIR = '#33231c';
const WARM = '#9a5c3d';
const SHADE = '#8f5236';
const WHITE = '#fffaf2';
const TONGUE = '#dd7b74';

const RAD = Math.PI / 180;
/** Room around the drawing for hands and sound arcs that reach out of the frame. Matches .doodle-ink in voice-doodle.css. */
const MARGIN = 22;
const MAX_PIXEL_RATIO = 3;
/** Below this the hand is out of the picture, where it can pick something up or put it down unseen. */
export const HAND_HIDDEN_Y = 112;
/** From the middle of the handset down to the wrist that holds it, and where that arm's elbow is. */
const PHONE_WRIST = 27.5;
const PHONE_ELBOW = { x: 87, y: 134 };
const HAND_SIZE = 1.14;

type Art = readonly [path: Path2D, fill: string | null, stroke: string | null, width: number, opacity: number];
const art = (d: string, fill: string | null, stroke: string | null = INK, width = 1.7, opacity = 1): Art => [new Path2D(d), fill, stroke, width, opacity];

/** The parts that never change shape, drawn from a photo. Light comes from the top left, so there is one hard shade on the right. */
const createScene = () => ({
  /** Hands may reach out over the top of the frame but never through the bottom. */
  frame: new Path2D('M-60-60H160V66H93.1A46 46 0 0 1 6.9 66H-60Z'),
  waveNear: new Path2D('M-4 38q-6 12 0 24M104 38q6 12 0 24'),
  waveFar: new Path2D('M-11 32q-10 18 0 36M111 32q10 18 0 36'),
  skull: [
    art('M32.5 45c-4.3-2.3-5.7 1-5 5.3.7 4 2.5 7 5.8 6M65.5 45c4.3-2.3 5.7 1 5 5.3-.7 4-2.5 7-5.8 6', SKIN),
    art('M29.8 48.5q.9 1.8.9 4.3M68.2 48.5q-.9 1.8-.9 4.3', null, WARM, 1.3),
    art('M32 36c-.5 8-.4 14.5.3 19.3.4 3.4 1.3 6.4 2.9 8.9 1.9 3 4.5 6 7.3 8.2 1.7 1.4 3.9 2.1 6.5 2.1s4.8-.7 6.5-2.1c2.8-2.2 5.4-5.2 7.3-8.2 1.6-2.5 2.5-5.5 2.9-8.9.7-4.8.8-11.3.3-19.3-2-10-32-10-34 0Z', SKIN),
    art('M66 36c.5 8 .4 14.5-.3 19.3-.4 3.4-1.3 6.4-2.9 8.9-1.9 3-4.5 6-7.3 8.2-1.7 1.4-3.9 2.1-6.5 2.1 4.3-1.5 7.5-4.5 9.2-8.5 1.5-3.7 4-6.5 4.6-11 .5-5 .4-12-1.3-17Z', SHADE, null, 0, 0.26),
    art('M32.8 57c3 1.3 5.4 3.7 6.3 6.8.7 2.7 2 5.7 3.8 8.7-3-2.3-5.7-5.3-7.7-8.3-1.3-2-2-4.4-2.4-7.2Z', SHADE, null, 0, 0.17),
    art('M37 66.5c3 2 7.5 3.3 12 3.3s9-1.3 12-3.3c-1.7 2.2-3.6 4.3-5.5 5.9-1.7 1.4-3.9 2.1-6.5 2.1s-4.8-.7-6.5-2.1c-1.9-1.6-3.8-3.7-5.5-5.9Z', '#3a2a22', null, 0, 0.13),
    art('M29.6 30c-.5 6 .2 11.5 2.2 17l1.7-.3c-.3-4 .2-7 1.7-10ZM68.4 30c.5 6-.2 11.5-2.2 17l-1.7-.3c.3-4-.2-7-1.7-10Z', HAIR, null, 0, 0.62),
  ],
  hair: [
    art('M31 41c-1.9-3-2.9-6.3-2.8-9.5-1.5-2.5-1.3-5.9.4-8.1-.3-3.2 1.7-5.9 4.7-6.7.9-2.8 4.1-4.5 7.1-3.9 2.3-1.9 6.2-2.2 8.9-.9 2.9-1.2 7-.3 9.1 2 3.3.2 6.2 2.7 6.8 5.9 2.7 1.5 4.2 4.9 3.5 8 1.2 4.5.4 8.9-1.7 13.2-.4-1.9-1-3.5-2.2-4.8-1.7.4-3.3.1-4.6-.9-2.2 1.5-5 1.9-7.3 1-1.5 2-4.3 3-7.2 2.4l.4-1.3c-2.3.5-4.6-.1-6.4-1.5-1.5 1.4-3.9 1.4-5.7 1.8-1.3.9-2.3 1.9-3 3.3Z', HAIR),
    art('M31.5 26q1-4 4.5-6.5M35.8 29q1.3-5.5 6-8.5M41.5 29q2-5 7-7.5M48 28.5q3-4.8 8-5M55 29q3.2-3 7-2M40 16.8q3.5-1.8 7-.8M51.5 16q4.2-.3 7 2.2M61.5 21q2.6 1.2 3.6 4.2M38.5 33.5q2-1.7 4.5-1.7M58 32.8q2-1 4-.6', null, '#7a5541', 1.5),
  ],
  browL: [art('M34.8 42.3c3-2.5 7-2.3 11 .2l-.4 2.1c-3.6-1.7-7-2.1-10.3-1.3Z', INK, INK, 0.7)],
  browR: [art('M63.2 42.3c-3-2.5-7-2.3-11 .2l.4 2.1c3.6-1.7 7-2.1 10.3-1.3Z', INK, INK, 0.7)],
  nose: [
    art('M51.3 47.5c.4 3.5 1.5 6 1.6 8.5', null, WARM, 1.3),
    art('M45.3 56.8q-1 1.8.9 2.1 2.8 1.5 5.6 0 1.9-.3.9-2.1', null, '#7a4229', 1.5),
  ],
  iris: [
    art('M38.1 47.9a2.4 2.4 0 1 0 4.8 0a2.4 2.4 0 1 0-4.8 0', '#2f1a12', null),
    art('M40.55 47a.75.75 0 1 0 1.5 0a.75.75 0 1 0-1.5 0', '#fff', null),
  ],
  /** From the wrist down, with the sleeve pushed up. */
  forearm: [
    art('M-3.6-1.5C-3.9 7-5.2 13-5.7 22H5.7C5.2 13 3.9 7 3.6-1.5', SKIN),
    art('M3.6-1.5C3.9 7 5.2 13 5.7 22H2.2C2.6 13 1.7 7 1.3-1.5Z', SHADE, null, 0, 0.26),
    art('M-6.7 15.5q6.7 2.6 13.4 0L9.5 62h-19Z', '#4c5b50'),
    art('M-6.9 19q6.9 2.6 13.8 0', null, '#34403a', 1.4),
  ],
  phone: [
    art('M75.4 81C75.6 76 78 71.5 79.5 67L84.5 42.5C89 40.5 92.5 43.5 93 48 94 60 88 72 82.8 81', SKIN),
    art('M65.5 37q0-4 4-4h4c10 2 13 10 13 18.5S83.5 68 73.5 70h-4q-4 0-4-4v-3.5q0-3.5 4-3.5h2c4-1 5.5-3.5 5.5-7.5s-1.5-6.5-5.5-7.5h-2q-4 0-4-3.5Z', '--color-pin-red'),
    art('M86.2 56l-7.6-1.2a2.2 2.2 0 0 0-.5 4.35l7.6 1.2M88 51.6l-10-1.2a2.2 2.2 0 0 0-.5 4.35l10 1.2M88.6 47.2l-10.6-1.2a2.2 2.2 0 0 0-.5 4.35l10.6 1.2M88 42.8l-9.4-1.2a2.2 2.2 0 0 0-.5 4.35l9.4 1.2', SKIN, INK, 1.4),
  ],
  watch: [
    art('M-4.6-2.6h9.2v5.2h-9.2Z', '#17181a'),
    art('M-1.5-3.7h3a1.9 1.9 0 0 1 1.9 1.9v3.6a1.9 1.9 0 0 1-1.9 1.9h-3a1.9 1.9 0 0 1-1.9-1.9v-3.6a1.9 1.9 0 0 1 1.9-1.9Z', '#8fb4cc', INK, 1.5),
  ],
  pad: [art('M33 84.5 62 82l6 20-33 3Z', '#fdf3dc', INK, 2.6)],
  palm: [
    art('M-3.6 1.5C-3.8-3-6.2-5-6.1-10.2Q0-13.5 6-10.5C6.1-6 3.8-3 3.6 1.5Z', SKIN, null),
    art('M-3.6 1C-3.8-3-6.2-5-6.1-10.2M6-10.5C6.1-6 3.8-3 3.6 1', null),
  ],
  crease: [art('M-4-6.3q3-2.2 7.6-.6M1.8-.5q-1-3 .8-5', null, WARM, 1.3)],
  shaker: [
    art('M37.5 67h17l-1.5 21q-.3 3-3 3h-8q-2.7 0-3-3Z', '#c3ccd2'),
    art('M41.3 70.5l1 16', null, '#fff', 1.8),
    art('M36.3 62q0-2 2-2h15.4q2 0 2 2v5H36.3ZM42 60l.8-3.7h6.4L50 60Z', '#24272a'),
  ],
  pencil: [
    art('M4.5-1.9H19v3.8H4.5Z', '--color-pin-amber', INK, 1.4),
    art('M19-1.9h2.2q1.6 0 1.6 1.9T21.2 1.9H19Z', '#e58f86', INK, 1.4),
    art('M0 0 4.5-1.9v3.8Z', '#f3d9ae', INK, 1.4),
  ],
});
let scene: ReturnType<typeof createScene> | undefined;
/** Parts that only ever move as a whole are drawn once and stamped: [left, top, width, height] of each. */
const STAMPS = { skull: [25, 24, 48, 54], hair: [25, 9, 48, 36], phone: [63, 30, 33, 55], forearm: [-11, -4, 22, 68] } as const;

/** Where each finger leaves the palm, and half its width. */
const KNUCKLES = {
  index: [4.1, -10.2, 1.95], middle: [1.4, -11, 2], ring: [-1.5, -10.9, 1.95], pinky: [-4.2, -9.7, 1.75], thumb: [3.2, -4.4, 2.15],
} as const;

/**
 * Paints every part of him that moves onto one canvas. However many parts there are, the page has one layer to manage and
 * no styles or layout to work out.
 */
export function createDoodlePainter(root: HTMLElement): DoodlePainter {
  const canvas = root.querySelector('canvas');
  const screen = canvas?.getContext('2d');
  if (!canvas || !screen) return { paint() {}, sharpen() {} };
  let g = screen;
  const s = (scene ??= createScene());
  const styles = getComputedStyle(root);
  const siteColours: Record<string, string> = {};
  for (const name of ['--color-pin-red', '--color-pin-amber']) siteColours[name] = styles.getPropertyValue(name);
  let unit = 1;
  let theme: string | null = null;
  let waveInk = '';

  const stroke = (colour: string, width: number, path?: Path2D) => {
    g.strokeStyle = colour;
    g.lineWidth = width;
    if (path) g.stroke(path);
    else g.stroke();
  };
  const fill = (colour: string) => {
    g.fillStyle = colour;
    g.fill();
  };
  const draw = (parts: readonly Art[]) => {
    for (const [path, colour, line, width, opacity] of parts) {
      if (colour) {
        g.globalAlpha = opacity;
        g.fillStyle = siteColours[colour] ?? colour;
        g.fill(path);
        g.globalAlpha = 1;
      }
      if (line) stroke(line, width, path);
    }
  };
  /** Draws with the paper moved and turned about a point. */
  const at = (x: number, y: number, turn: number, body: () => void) => {
    g.save();
    g.translate(x, y);
    g.rotate(turn * RAD);
    body();
    g.restore();
  };

  /** A finger from its knuckle: two joints, a rounded tip, and no line across the base so it grows out of the palm. */
  const finger = ([x, y, half]: readonly [number, number, number], { angle, length, bend }: Finger, width: number) => {
    const a = angle * RAD;
    const b = a + bend * RAD;
    const m = (a + b) / 2;
    const mx = x + Math.sin(a) * length * 0.5;
    const my = y - Math.cos(a) * length * 0.5;
    const tx = mx + Math.sin(b) * length * 0.5;
    const ty = my - Math.cos(b) * length * 0.5;
    const tip = half * 0.92;
    g.beginPath();
    g.moveTo(x - Math.cos(a) * half, y - Math.sin(a) * half);
    g.quadraticCurveTo(mx - Math.cos(m) * half, my - Math.sin(m) * half, tx - Math.cos(b) * tip, ty - Math.sin(b) * tip);
    g.arc(tx, ty, tip, b + Math.PI, b + Math.PI * 2);
    g.quadraticCurveTo(mx + Math.cos(m) * half, my + Math.sin(m) * half, x + Math.cos(a) * half, y + Math.sin(a) * half);
    fill(SKIN);
    stroke(INK, width);
  };

  /** `side` is 1 for the eye on the left and -1 for its mirror image. */
  const eye = (side: 1 | -1, f: DoodleFrame) => {
    const across = (x: number) => (side === 1 ? x : 98 - x);
    const low = 51.8 - f.happy * 7.4;
    const high = low - 8.4 * f.lids * (1 - f.happy * 0.45);
    const lash = () => {
      g.beginPath();
      g.moveTo(across(34.9), 48.3 + f.happy * 0.6);
      g.quadraticCurveTo(across(40.2), high, across(45.2), 48.6);
    };
    if (f.lids > 0.03) {
      g.save();
      lash();
      g.quadraticCurveTo(across(40.4), low, across(34.9), 48.4);
      g.closePath();
      fill(WHITE);
      g.clip();
      g.translate(f.eyeX * 2.3 + (side === 1 ? 0 : 17), f.eyeY * 1.35);
      draw(s.iris);
      g.restore();
    }
    lash();
    stroke(INK, 1.9);
  };

  const mouth = (f: DoodleFrame) => {
    const width = f.mouthWidth;
    const height = f.mouthOpen * 11;
    const left = 49 - width / 2;
    const right = 49 + width / 2;
    const leftY = 64.2 - f.mouthCurve * 0.25;
    const rightY = leftY - f.mouthSmirk;
    const reach = width * (0.32 - 0.28 * f.mouthRound);
    const top = f.mouthCurve * (1 - f.mouthRound) - f.mouthRound * height * 0.42 - f.mouthLift;
    const low = top + height;
    const floor = (leftY + rightY) / 2 + low * 0.75;
    const upperLip = () => {
      g.beginPath();
      g.moveTo(left, leftY);
      g.bezierCurveTo(left + reach, leftY + top, right - reach, rightY + top, right, rightY);
    };
    const andBack = (drop: number) => {
      g.bezierCurveTo(right - reach, rightY + drop, left + reach, leftY + drop, left, leftY);
      g.closePath();
    };
    /** A shape between two curves that meet at the same corners. */
    const lens = (half: number, y: number, first: number, second: number) => {
      g.beginPath();
      g.moveTo(49 - half, y);
      g.quadraticCurveTo(49, first, 49 + half, y);
      g.quadraticCurveTo(49, second, 49 - half, y);
    };

    if (f.dimples > 0.02) {
      g.globalAlpha = f.dimples;
      g.beginPath();
      g.moveTo(left - 1.3, leftY - 1.3);
      g.quadraticCurveTo(left - 2.1, leftY - 0.2, left - 1.3, leftY + 1.1);
      g.moveTo(right + 1.1, rightY - 1.4);
      g.quadraticCurveTo(right + 2, rightY - 0.3, right + 1.3, rightY + 1.1);
      stroke(WARM, 1.3);
      g.globalAlpha = 1;
    }
    lens(width * 0.27, floor - 0.2, floor + 3.6, floor + 0.9);
    fill('#c0705c');
    upperLip();
    andBack(low);
    fill('#6b2732');
    stroke(INK, 1.7);
    if (height > 3) {
      lens(width * 0.28, floor - height * 0.14, floor - height * 0.5, floor + height * 0.1);
      fill(TONGUE);
    }
    if (height > 1.4) {
      upperLip();
      andBack(top + Math.min(height, 1.4 + f.teeth * height));
      fill(WHITE);
      stroke(INK, 0.9);
      upperLip();
      stroke(INK, 1.7);
    }
    // The tip of his tongue, out while he concentrates.
    if (f.tongue > 0.04) {
      const y = floor - 0.5;
      g.beginPath();
      g.moveTo(51.4, y);
      g.quadraticCurveTo(51.4 + 0.4 * f.tongue, y + 4.6 * f.tongue, 54, y + 4.2 * f.tongue);
      g.quadraticCurveTo(56.6 - 0.4 * f.tongue, y + 3.8 * f.tongue, 56, y - 0.6 * f.tongue);
      g.closePath();
      fill(TONGUE);
      stroke(INK, 1.3);
    }
  };

  const stamps = {} as Record<keyof typeof STAMPS, HTMLCanvasElement>;
  const stamp = (name: keyof typeof STAMPS) => {
    const [left, top, width, height] = STAMPS[name];
    g.drawImage(stamps[name], left, top, width, height);
  };
  const cutStamps = () => {
    for (const name of Object.keys(STAMPS) as Array<keyof typeof STAMPS>) {
      const [left, top, width, height] = STAMPS[name];
      const sheet = document.createElement('canvas');
      sheet.width = Math.ceil(width * unit);
      sheet.height = Math.ceil(height * unit);
      g = sheet.getContext('2d')!;
      g.lineCap = g.lineJoin = 'round';
      g.scale(sheet.width / width, sheet.height / height);
      g.translate(-left, -top);
      draw(s[name]);
      if (name === 'phone') at(80, 76.5, 7, () => draw(s.watch));
      stamps[name] = sheet;
    }
    g = screen;
  };

  const head = (f: DoodleFrame) => at(f.headX + 48, f.headY + 80, f.headTurn, () => {
    g.translate(-48, -80);
    stamp('skull');
    at(f.faceX, f.faceY, 0, () => {
      eye(1, f);
      eye(-1, f);
      at(40, 43 + f.browL, f.browLTilt, () => { g.translate(-40, -43); draw(s.browL); });
      at(58, 43 + f.browR, f.browRTilt, () => { g.translate(-58, -43); draw(s.browR); });
      at(f.noseX, f.noseY, 0, () => draw(s.nose));
      mouth(f);
    });
    const skew = Math.tan(f.hair * RAD);
    g.transform(1, 0, skew, 1, -40 * skew, 0);
    stamp('hair');
  });

  /** A forearm from the wrist toward an elbow that is out of the picture. */
  const forearm = (x: number, y: number, elbowX: number, elbowDrop: number, size: number) => at(x, y, Math.atan2(x - elbowX, elbowDrop) / RAD, () => {
    g.scale(size, size);
    stamp('forearm');
  });

  const phoneArm = (f: DoodleFrame) => {
    const turn = f.phoneTurn * RAD;
    const wristX = f.phoneX - PHONE_WRIST * Math.sin(turn);
    const wristY = f.phoneY + PHONE_WRIST * Math.cos(turn);
    forearm(wristX, wristY, PHONE_ELBOW.x, Math.max(PHONE_ELBOW.y - wristY, 30), 1);
    at(f.phoneX, f.phoneY, f.phoneTurn, () => {
      g.translate(-79, -53);
      stamp('phone');
    });
  };

  const notepad = (f: DoodleFrame) => at(0, (1 - f.pad) * 26, 0, () => {
    draw(s.pad);
    if (f.written < 0.01 || f.writtenInk < 0.01) return;
    g.globalAlpha = f.writtenInk;
    g.beginPath();
    g.moveTo(40, 90);
    for (let x = 0.5; x < f.written * 15; x += 0.5) g.lineTo(40 + x, 90 - Math.sin(x * Math.PI / 3) - x * 0.04);
    stroke('#4f6fa8', 1.2);
    g.globalAlpha = 1;
  });

  const freeArm = (f: DoodleFrame) => {
    forearm(f.handX, f.handY, f.elbowX, f.elbowY - f.handY, HAND_SIZE);
    at(f.handX, f.handY, f.handTurn, () => {
      g.scale(f.handFlip * HAND_SIZE, HAND_SIZE);
      // Seen from the back, his thumb is behind the palm.
      if (f.handFlip <= 0) finger(KNUCKLES.thumb, f.thumb, 1.7);
      draw(s.palm);
      if (f.handFlip > 0.02) draw(s.crease);
      if (f.held === 'shaker') at(0, -12, 0, () => {
        g.scale(-1, 1);
        g.rotate(-74 * RAD);
        g.scale(0.84, 0.84);
        g.translate(-45.3, -78);
        draw(s.shaker);
      });
      finger(KNUCKLES.pinky, f.pinky, 1.4);
      finger(KNUCKLES.ring, f.ring, 1.4);
      finger(KNUCKLES.middle, f.middle, 1.4);
      if (f.held === 'pencil') at(-6.5, -18.9, 29, () => draw(s.pencil));
      finger(KNUCKLES.index, f.index, 1.4);
      if (f.handFlip > 0) finger(KNUCKLES.thumb, f.thumb, 1.7);
    });
  };

  const wave = (path: Path2D, loud: number) => {
    if (loud < 0.01) return;
    const size = 0.94 + loud * 0.09;
    at(50, 50, 0, () => {
      g.scale(size, size);
      g.translate(-50, -50);
      g.globalAlpha = Math.min(1, loud * 1.3);
      stroke(waveInk, 3, path);
    });
  };

  return {
    paint(f) {
      const className = document.documentElement.className;
      if (className !== theme) {
        theme = className;
        waveInk = getComputedStyle(canvas).color;
      }
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.clearRect(0, 0, canvas.width, canvas.height);
      g.setTransform(unit, 0, 0, unit, MARGIN * unit, MARGIN * unit);
      wave(s.waveNear, f.near);
      wave(s.waveFar, f.far);
      head(f);
      g.save();
      g.clip(s.frame);
      phoneArm(f);
      if (f.pad > 0.02) notepad(f);
      if (f.handY <= HAND_HIDDEN_Y) freeArm(f);
      g.restore();
    },
    sharpen(scale) {
      const size = Math.round(root.clientWidth * (1 + MARGIN / 50) * Math.min(devicePixelRatio, MAX_PIXEL_RATIO) * scale);
      canvas.width = canvas.height = size;
      unit = size / (100 + MARGIN * 2);
      // Resizing a canvas resets its pen.
      g.lineCap = g.lineJoin = 'round';
      cutStamps();
    },
  };
}
