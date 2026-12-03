// The scene and the offline preview use the same seeded geometry and camera.
export const TAU = Math.PI * 2;
export const HOME_TARGET = [0, -0.85, 0];
export const HOME_DIRECTION = unit([11, 5.5, 17]);
export const COTTAGE_DIRECTION = unit([0.48, 0.27, 0.87]);
export const SUN_DIRECTION = unit([-0.365, -0.042, -0.93]);
export const MOON_DIRECTION = unit([-0.70, -0.057, -0.713]);
export const KEY_DIRECTION = unit([-0.48, 0.82, -0.46]);
export const FOV = 35;

export const add = (a, b) => a.map((value, i) => value + b[i]);
export const sub = (a, b) => a.map((value, i) => value - b[i]);
export const scale = (a, factor) => a.map(value => value * factor);
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export function cross(a, b) {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}
export function unit(a) { return a.map(value => value / Math.hypot(...a)); }
export const mix = (a, b, t) => a + (b - a) * t;
export const clamp = (t, low = 0, high = 1) => Math.min(high, Math.max(low, t));
export function smooth(low, high, t) {
  const x = clamp((t - low) / (high - low));
  return x * x * (3 - 2 * x);
}

export function randomSeed(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let n = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    n ^= n + Math.imul(n ^ (n >>> 7), 61 | n);
    return ((n ^ (n >>> 14)) >>> 0) / 4294967296;
  };
}

export function frameFor(width, height, close = false) {
  const aspect = width / height;
  const portrait = aspect < 1 && width <= 740;
  const fit = Math.max(1, (portrait ? 0.86 : 0.80) / aspect);
  return {
    fit,
    distance: (close ? 8.9 : 27.2) * fit,
    x: portrait ? -0.014 : mix(0.06, 0.174, smooth(0.95, 1.55, aspect)),
    y: portrait ? 0.13 : -0.04,
  };
}

const SIDES = 56;
const SPILL_ANGLE = TAU * 5 / SIDES;
const UP = [0, 1, 0];

function shore(angle) {
  const r = 1 + 0.077 * Math.cos(3 * angle + 0.4) + 0.046 * Math.sin(5 * angle + 1.3)
    + 0.033 * Math.cos(7 * angle - 1) + 0.014 * Math.sin(13 * angle);
  return [5.65 * r * Math.cos(angle), 4.15 * r * Math.sin(angle)];
}

export function ground(x, z) {
  return 0.26 + 0.56 * Math.exp(-((x + 1.25) ** 2 + (z + 0.65) ** 2) / 11)
    + 0.30 * Math.exp(-((x - 0.6) ** 2 + (z + 2.6) ** 2) / 3.8)
    + 0.088 * Math.sin(x * 1.21 + z * 0.73) + 0.046 * Math.cos(z * 1.65 - x * 0.38)
    - 0.17 * Math.exp(-((x - 3.4) ** 2 + (z - 0.28) ** 2) / 2.25);
}

const [spillX, spillZ] = shore(SPILL_ANGLE);
const spillDirection = unit([spillX, 0, spillZ]);
const spillSide = [spillDirection[2], 0, -spillDirection[0]];
export const spillEnd = [spillX + 0.87 * spillDirection[0], -7.95, spillZ + 0.87 * spillDirection[2]];
export function fallPoint(t, s) {
  const y = mix(ground(spillX, spillZ) + 0.068, spillEnd[1], t);
  const out = 0.03 + 0.56 * (1 - Math.exp(-t * 15)) + 0.28 * t;
  const width = mix(0.77, 1.24, t) + 0.042 * Math.sin(17 * t);
  const across = (s - 0.5) * width + Math.sin(t * 6.1) * 0.07 * t;
  return add([spillX, y, spillZ], add(scale(spillDirection, out), scale(spillSide, across)));
}

function tint(color, factor) {
  const channel = shift => Math.round(clamp(((color >>> shift) & 255) * factor, 0, 255));
  return channel(16) * 0x10000 + channel(8) * 0x100 + channel(0);
}

function curve(knots, t) {
  const pos = clamp(t) * (knots.length - 1);
  const i = Math.min(knots.length - 2, Math.floor(pos));
  const u = pos - i;
  const a = knots[Math.max(0, i - 1)], b = knots[i], c = knots[i + 1], d = knots[Math.min(knots.length - 1, i + 2)];
  return b.map((v, k) => 0.5 * ((2 * v) + (-a[k] + c[k]) * u +
    (2 * a[k] - 5 * v + 4 * c[k] - d[k]) * u ** 2 + (-a[k] + 3 * v - 3 * c[k] + d[k]) * u ** 3));
}

const stream = [[1.75, -2.51, 0.012], [2.13, -2.18, 0.45], [2.31, -1.67, 0.64],
  [2.22, -1.04, 0.46], [2.39, -0.55, 0.28], [2.78, -0.15, 0.26], [3.12, 0.46, 0.30],
  [3.39, 0.97, 0.35], [3.88, 1.53, 0.38], [spillX + 0.06, spillZ + 0.022, 0.381]];

function bank(knots, t) {
  const [x, z, width] = curve(knots, t);
  const a = curve(knots, t - 0.006), b = curve(knots, t + 0.006);
  const tangent = unit([b[0] - a[0], 0, b[1] - a[1]]);
  return { x, z, width, tangent, side: [tangent[2], 0, -tangent[0]] };
}

function drape(sample, across, lift) {
  const x = sample.x + sample.side[0] * across;
  const z = sample.z + sample.side[2] * across;
  return [x, ground(x, z) + lift, z];
}

export function buildIsland() {
  const rng = randomSeed(831975);
  const range = (a, b) => mix(a, b, rng());
  const pick = list => list[Math.floor(rng() * list.length)];
  const meshes = Object.fromEntries(['land', 'details', 'cottage', 'lake', 'ripples', 'glass', 'falls'].map(name =>
    [name, { positions: [], colors: [], uv: [] }]));
  let layer = 'land';

  function tri(a, b, c, color) {
    meshes[layer].positions.push(...a, ...b, ...c);
    meshes[layer].colors.push(color, color, color);
  }
  function quad(a, b, c, d, color, alt = color) {
    tri(a, b, c, color);
    tri(a, c, d, alt);
  }
  function prism(points, color) {
    const [a, b, c, d, e, f, g, h] = points;
    quad(e, f, g, h, color);
    quad(b, a, d, c, tint(color, 0.92));
    quad(f, b, c, g, tint(color, 0.95));
    quad(a, e, h, d, tint(color, 0.91));
    quad(a, b, f, e, tint(color, 0.82));
    quad(h, g, c, d, tint(color, 1.07));
  }
  function box(center, w, h, d, color, yaw = 0) {
    const sin = Math.sin(yaw), cos = Math.cos(yaw);
    prism([[-1, -1, -1], [1, -1, -1], [1, 1, -1], [-1, 1, -1], [-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]].map(([ix, iy, iz]) => {
      const x = ix * w * 0.5, y = iy * h * 0.5, z = iz * d * 0.5;
      return [center[0] + x * cos + z * sin, center[1] + y, center[2] - x * sin + z * cos];
    }), color);
  }
  function beam(a, b, w, d, color) {
    const dir = unit(sub(b, a));
    const right = unit(cross(dir, Math.abs(dir[1]) > 0.94 ? [0, 0, 1] : UP));
    const front = cross(right, dir);
    const point = (end, x, z) => add(end, add(scale(right, x * w * 0.5), scale(front, z * d * 0.5)));
    prism([point(a, -1, -1), point(a, 1, -1), point(b, 1, -1), point(b, -1, -1),
      point(a, -1, 1), point(a, 1, 1), point(b, 1, 1), point(b, -1, 1)], color);
  }
  function band(lower, upper, palette, variation = 0.1) {
    for (let i = 0; i < lower.length; i++) {
      const j = (i + 1) % lower.length;
      const color = tint(pick(palette), range(1 - variation, 1 + variation));
      if (rng() < 0.5) quad(lower[i], upper[i], upper[j], lower[j], color, tint(color, range(0.90, 1.10)));
      else quad(upper[i], upper[j], lower[j], lower[i], color, tint(color, range(0.90, 1.10)));
    }
  }
  function stone(center, rx, ry, rz, color, sides = 6) {
    const turn = range(0, TAU);
    const belt = Array.from({ length: sides }, (_, i) => {
      const a = turn + i * TAU / sides;
      return add(center, [rx * Math.cos(a) * range(0.79, 1.19), ry * range(-0.22, 0.2), rz * Math.sin(a) * range(0.77, 1.19)]);
    });
    const peak = add(center, [rx * range(-0.38, 0.38), ry * range(0.57, 1.05), rz * range(-0.32, 0.32)]);
    const base = add(center, [rx * range(-0.40, 0.40), -ry, rz * range(-0.40, 0.40)]);
    for (let i = 0; i < sides; i++) {
      const j = (i + 1) % sides;
      tri(belt[i], peak, belt[j], tint(color, range(0.91, 1.13)));
      tri(base, belt[i], belt[j], tint(color, range(0.76, 1.05)));
    }
  }

  // Grass cap with a broken edge, then several irregular layers of bedrock.
  const rim = Array.from({ length: SIDES }, (_, i) => {
    const [x, z] = shore(TAU * i / SIDES);
    return [x, ground(x, z), z];
  });
  const rings = [0.15, 0.32, 0.49, 0.66, 0.83, 1].map((r, k) => k === 5 ? rim : rim.map(([sx, , sz], i) => {
    const [x, z] = shore((i + (k % 2 ? 0.33 : -0.12)) * TAU / SIDES);
    const f = r + range(-0.026, 0.026);
    return [x * f, ground(x * f, z * f), z * f];
  }));
  function turf(x, z) {
    const wave = Math.sin(x * 0.89 + z * 0.65) + 0.47 * Math.cos(z * 1.65 - x * 0.55);
    return tint(wave > 0.62 ? 0x889854 : wave < -0.51 ? 0x637f51 : 0x778c51, range(0.93, 1.08));
  }
  for (let i = 0; i < SIDES; i++) {
    const j = (i + 1) % SIDES;
    tri([0, ground(0, 0), 0], rings[0][j], rings[0][i], turf(rings[0][i][0], rings[0][i][2]));
    for (let r = 1; r < rings.length; r++) {
      const a = rings[r - 1][i], b = rings[r - 1][j], c = rings[r][j], d = rings[r][i];
      const color = turf((a[0] + c[0]) / 2, (a[2] + c[2]) / 2);
      quad(a, b, c, d, color, tint(color, range(0.96, 1.04)));
    }
  }
  let previous = rim;
  const shelves = [
    [1.006, -0.29, 0.0, 0.00, 0.09, 0.012, [0x526b44, 0x66774c, 0x6a7650, 0x7d8054]],
    [0.974, -0.99, -0.04, 0.02, 0.32, 0.067, [0x987b6c, 0x886e65, 0x8a726b, 0x796565]],
    [0.864, -2.02, -0.13, -0.1, 0.36, 0.074, [0x6f6170, 0x866d70, 0x7c6875, 0x8a746e]],
    [0.663, -3.4, -0.36, 0.02, 0.55, 0.078, [0x786679, 0x6a5c70, 0x5e5469]],
    [0.442, -4.62, -0.75, 0.13, 0.43, 0.090, [0x62556a, 0x554b65, 0x736178]],
    [0.225, -5.53, -0.94, 0.21, 0.39, 0.105, [0x594e65, 0x65586c, 0x4c465e]],
  ];
  for (const [r, y, dx, dz, amplitude, wobble, colors] of shelves) {
    const next = rim.map(([x, cap, z], i) => {
      const a = i * TAU / SIDES;
      const f = r + wobble * (0.57 * Math.sin(a * 8 + y) + range(-0.58, 0.67));
      return [x * f + dx + range(-0.16, 0.16) * wobble * 6, y + cap * 0.52 +
        amplitude * (0.48 * Math.sin(a * 7.5 - y) + range(-0.74, 0.79)), z * f + dz];
    });
    band(next, previous, colors);
    previous = next;
  }
  for (let i = 0; i < SIDES; i++) {
    const end = [-1.48, -6.52, 0.05];
    tri(end, previous[i], previous[(i + 1) % SIDES], tint(0x554b64, range(0.73, 1.10)));
  }
  for (const a of [0.29, 0.86, 1.26, 1.94, 2.27, 2.92, 3.64, 4.02, 5.02, 5.82]) {
    const [x, z] = shore(a);
    stone([x * 0.87, -1.65 + range(-0.5, 0.54), z * 0.90], range(0.38, 0.86), range(0.51, 0.98), range(0.44, 0.70), pick([0x786578, 0x8a706d, 0x766778]));
  }
  for (const [x, y, z, r] of [[-6.2,-3.5,0.55,0.62], [-6.75,-4.38,1.32,0.24], [-5.82,-5.03,2.17,0.18],
    [5.94,-3,-2.82,0.36], [6.31,-3.89,-2.67,0.20], [4.78,-4.63,-2.85,0.25], [-2.72,-6.38,1.75,0.30]]) {
    stone([x,y,z], r, r * 0.83, r * 0.76, 0x7b6e85);
  }

  function ribbon(knots, segments, lift, palette) {
    for (let i = 0; i < segments; i++) {
      const a = bank(knots, i / segments), b = bank(knots, (i + 1) / segments);
      const color = tint(pick(palette), range(0.96, 1.06));
      quad(drape(a, -a.width, lift), drape(b, -b.width, lift), drape(b, b.width, lift), drape(a, a.width, lift), color);
    }
  }
  layer = 'lake';
  ribbon(stream, 64, 0.059, [0x458f8b, 0x4b9d95, 0x529d96, 0x4a9591, 0x54978d]);
  layer = 'ripples';
  for (let i = 0; i < 43; i++) {
    const t = range(0.05, 0.984), a = bank(stream, t), b = bank(stream, Math.min(1, t + range(0.011, 0.056)));
    const offset = range(-0.81, 0.81), width = range(0.031, 0.106);
    tri(drape(a, a.width * (offset - width), 0.070), drape(b, b.width * offset, 0.071),
      drape(a, a.width * (offset + width), 0.070), pick([0x8dc9bb, 0xb9d6b8, 0x5caeaa]));
  }
  layer = 'falls';
  for (let y = 0; y < 46; y++) {
    for (let x = 0; x < 10; x++) {
      const t = y / 46, u = (y + 1) / 46, s = x / 10, v = (x + 1) / 10;
      const color = tint(x === 0 || x === 9 ? 0x95c5d1 : pick([0xb0dcdd, 0x78b4c4, 0x94c9d1, 0xbad8d8]), range(0.97, 1.03));
      quad(fallPoint(t, s), fallPoint(u, s), fallPoint(u, v), fallPoint(t, v), color);
      meshes.falls.uv.push(s, t, s, u, v, u, s, t, v, u, v, t);
    }
  }

  layer = 'details';
  const trail = [[-0.5,0.91,0.33], [-0.70,1.43,0.30], [-1.16,1.74,0.29], [-1.67,1.84,0.25],
    [-2.02,2.28,0.25], [-2.52,2.63,0.22], [-3.41,2.52,0.14], [-3.70,2.35,0.015]];
  ribbon(trail, 37, 0.047, [0xb5a076, 0xb8a076, 0xc2a87e, 0xada174]);
  for (let i = 1; i < 12; i++) {
    const at = bank(trail, i * 0.065);
    const [x, y, z] = drape(at, range(-0.16, 0.16), 0.043);
    stone([x,y,z], range(0.07, 0.15), range(0.024, 0.054), range(0.05, 0.12), 0xc1b394, 5);
  }

  const bridge = bank(stream, 0.646);
  const bridgeCenter = [bridge.x, ground(bridge.x, bridge.z) + 0.15, bridge.z];
  const bridgePoint = (s, across, dy = 0) => add(bridgeCenter, add(scale(bridge.side, s),
    add(scale(bridge.tangent, across), [0, dy + .089 * (1 - (s / .62) ** 2), 0])));
  for (let i = 0; i < 11; i++) {
    const s = -0.56 + i * 0.112;
    beam(bridgePoint(s, -0.29), bridgePoint(s, 0.29), 0.104, 0.063, tint(0x9c724f, range(0.89, 1.12)));
  }
  for (const side of [-0.29, 0.29]) {
    for (const s of [-0.52, 0, 0.52]) beam(bridgePoint(s, side), bridgePoint(s, side, 0.34), 0.056, 0.056, 0x674a39);
    beam(bridgePoint(-0.57, side, 0.32), bridgePoint(0, side, 0.32), 0.052, 0.047, 0xaa7c54);
    beam(bridgePoint(0, side, 0.32), bridgePoint(0.57, side, 0.32), 0.052, 0.047, 0xaa7c54);
  }

  function pine(x, z, height, hue) {
    const y = ground(x, z) - 0.035, lean = range(-0.15, 0.15), turn = range(0, TAU);
    beam([x,y,z], [x + lean,y + height * 0.92,z - lean * 0.3], height * 0.049, height * 0.043, 0x6a523f);
    const sides = 7;
    const greens = hue === 'sage' ? [0x596f5b, 0x687e62, 0x718867] : [0x355d50, 0x416d58, 0x557961];
    for (let tier = 0; tier < 4; tier++) {
      const h = y + height * (0.24 + tier * 0.174);
      const radius = height * (0.277 - tier * 0.047) * range(0.89, 1.11);
      const lower = [], upper = [];
      for (let i = 0; i < sides; i++) {
        const a = turn + i * TAU / sides + tier * 0.65;
        const r = radius * range(0.87, 1.12);
        lower.push([x + lean * 0.47 + Math.cos(a) * r, h + range(-0.095, 0.066), z + Math.sin(a) * r]);
        upper.push([x + lean * 0.55 + Math.cos(a + 0.13) * r * 0.56, h + height * 0.118, z + Math.sin(a + 0.13) * r * 0.56]);
      }
      band(lower, upper, greens, 0.13);
      const peak = [x + lean * (0.6 + 0.12 * tier), h + height * (tier === 3 ? 0.277 : 0.298), z - lean * 0.15];
      const bottom = [x + lean * 0.55, h - height * 0.045, z];
      for (let i = 0; i < sides; i++) {
        const j = (i + 1) % sides;
        tri(upper[i], peak, upper[j], tint(pick(greens), range(1.05, 1.20)));
        tri(bottom, lower[i], lower[j], tint(greens[0], range(0.76, 0.99)));
      }
    }
  }
  for (const [x,z,h,hue] of [
    [-3.39,-0.96,3.54], [-3.92,-0.12,2.57,'sage'], [-2.84,-2.34,2.92], [-3.5,-2.15,1.77],
    [-1.71,-3.00,1.88,'sage'], [-4.36,1.05,2.12], [-4.41,1.67,1.30,'sage'], [-3.48,2.64,1.60],
    [-2.58,2.92,1.34,'sage'], [-1.81,3.24,0.98], [1.01,-3.29,2.33], [2.82,-2.81,3.03],
    [3.48,-2.15,2.32,'sage'], [3.63,-1.49,1.53], [4.23,-0.89,1.22], [3.95,-1.10,0.87,'sage'],
    [2.38,2.52,1.28,'sage'], [1.92,2.83,0.88], [0.96,3.41,0.82,'sage'],
  ]) pine(x, z, h, hue);

  function autumnTree(x, z) {
    const y = ground(x,z);
    beam([x,y,z], [x - 0.17,y + 1.54,z + 0.08], 0.115, 0.094, 0x76523e);
    beam([x - 0.08,y + 0.79,z + 0.035], [x + 0.36,y + 1.56,z - 0.04], 0.072, 0.069, 0x76523e);
    beam([x - 0.11,y + 0.99,z + 0.051], [x - 0.56,y + 1.70,z + 0.10], 0.070, 0.064, 0x76523e);
    for (const [dx,dy,dz,r,c] of [[-.28,1.81,.06,.53,0xbd8a55], [.20,1.70,-.14,.46,0xc68b52],
      [-.53,1.58,.21,.36,0xaf754d], [.04,2.03,.12,.47,0xc39659], [.02,1.60,.39,.38,0xad794f],
      [.38,1.52,.08,.32,0xc89a57], [-.31,2.10,-.19,.36,0xbd8d51]]) {
      stone([x+dx,y+dy,z+dz], r, r * 0.84, r * 0.82, c, 7);
    }
  }
  autumnTree(-2.58, 0.82);

  function fence(points) {
    let old;
    for (const [x,z] of points) {
      const y = ground(x,z);
      beam([x,y-0.05,z], [x,y+0.47,z], 0.084, 0.084, 0x8c634c);
      if (old) for (const h of [0.16,0.35]) beam([old[0],old[1]+h,old[2]], [x,y+h,z], 0.050, 0.058, 0x987652);
      old = [x,y,z];
    }
  }
  fence([[-3.79,2.86],[-3.3,3.06],[-2.85,3.24],[-2.34,3.36],[-1.91,3.38]]);
  for (let i = 0; i < 145; i++) {
    const a = range(0, TAU), r = range(0.32, 0.95);
    const [sx,sz] = shore(a), x = sx * r, z = sz * r;
    if (Math.hypot(x + 0.82, (z + 0.57) * 0.85) < 1.55 || Math.hypot(x + 1.9, (z - 2.2) * 1.9) < 1.2 ||
      x > 1.58 && z > -2.8 && z < 1.95 && Math.abs(x - 0.48 * z - 3.0) < 0.74) continue;
    const y = ground(x,z);
    if (i < 28) {
      const size = range(0.07, 0.27);
      stone([x,y-0.015,z], size, size * 0.67, size * 0.80, pick([0x9a9680, 0x82796e, 0xa99e83]), 5);
    } else {
      const grass = pick([0x8ca461, 0xa2aa65, 0x657c4b, 0x798d55]);
      for (let j = 0; j < 4; j++) {
        const d = range(0, TAU), w = range(0.019, 0.048), h = range(0.08, 0.28);
        const dx = Math.cos(d) * w, dz = Math.sin(d) * w;
        tri([x-dx,y-0.015,z-dz], [x+dx,y-0.015,z+dz], [x+dz*2.6,y+h,z-dx*2.6], grass);
        tri([x+dx,y-0.015,z+dz], [x-dx,y-0.015,z-dz], [x+dz*2.6,y+h,z-dx*2.6], tint(grass,0.92));
      }
      if (i % 6 === 0) for (let j = 0; j < 4; j++) {
        const px = x + range(-0.11, 0.11), pz = z + range(-0.12, 0.12), h = range(0.16, 0.27);
        beam([px,y,pz], [px+0.022,y+h,pz], 0.013, 0.013, 0x5e794b);
        stone([px+0.022,y+h,pz], 0.037, 0.024, 0.034, pick([0xe3c276, 0xdbae8f, 0xe5d9ad]), 5);
      }
    }
  }

  // Timber cabin, with real thickness on the roof, porch, and window frames.
  layer = 'cottage';
  const cabin = [-0.64, 0.90, -0.64], yaw = 0.12;
  const at = ([x,y,z]) => [cabin[0] + x*Math.cos(yaw) + z*Math.sin(yaw), cabin[1] + y, cabin[2] - x*Math.sin(yaw) + z*Math.cos(yaw)];
  const timber = (p,w,h,d,color) => box(at(p), w,h,d,color,yaw);
  const rail = (a,b,w,d,color) => beam(at(a),at(b),w,d,color);
  const panel = (a,b,c,d,color) => quad(at(a),at(b),at(c),at(d),color);
  const halfW = 1.17, halfD = 0.82, eaves = 1.45, ridge = 2.40;
  const siding = [0xa86f51, 0xaf7551, 0x9b6348, 0xb67c56, 0xb07753];
  timber([0,-0.13,0], 2.39,0.26,1.68,0x877c71);
  timber([0,0.69,0], 2.33,1.45,1.63,0x9b6549);
  for (let i=0; i<15; i++) {
    const x = -1.08 + 0.154*i;
    for (const z of [-0.825,0.825]) timber([x,0.70,z],0.147,1.39,0.033,pick(siding));
  }
  for (let i=0; i<11; i++) {
    const z = -.75 + .15*i, gable = ridge - (ridge-eaves)*Math.abs(z)/halfD;
    for (const x of [-1.17,1.17]) timber([x,gable/2-0.026,z],0.040,gable-0.052,0.144,pick(siding));
  }
  for (const x of [-1.185,1.185]) for (const z of [-0.839,0.839]) timber([x,0.721,z],0.104,1.47,0.095,0x68493a);
  for (const z of [-.85,.85]) timber([0,1.399,z],2.49,.109,.080,0x76513e);

  const roofColors = [0x475663,0x516473,0x3e5160,0x546976,0x435865,0x4d6069];
  const roofX = 1.36, roofZ = 1.02, roofY = 1.348, top = ridge + .12;
  for (const side of [1,-1]) {
    const edge = side * roofZ;
    const yAt = t => mix(top, roofY, t);
    const surface = (x,t,extra=0) => [x,yAt(t)+extra,edge*t];
    for (let row=0; row<4; row++) for (let i=0; i<11; i++) {
      const a = i/11*roofX*2-roofX, b = (i+1)/11*roofX*2-roofX, s = row/4, t = (row+1)/4;
      const points = [surface(a,s),surface(a,t),surface(b,t),surface(b,s)];
      if (side < 0) points.reverse();
      panel(...points, pick(roofColors));
    }
    for (let i=0; i<=11; i++) {
      const x=-roofX + (2*roofX/11)*i;
      rail(surface(x,0,.024),surface(x,1,.024),i===0||i===11?.068:.022,.036,i===0||i===11?0x687078:0x66747c);
    }
    rail([-roofX,roofY-.035,edge],[roofX,roofY-.035,edge],.088,.100,0x6b5147);
    for (const x of [-1.27,1.27]) rail([x,top-.057,0],[x,roofY-.049,edge],.092,.079,0x775443);
  }
  rail([-roofX-.016,top+.021,0],[roofX+.016,top+.021,0],.099,.070,0x68767c);
  timber([-.69,2.48,-.29],.31,.73,.37,0x7b6259);
  for (let i=0; i<4; i++) {
    timber([-.69,2.31+i*.138,-.29],.316,.024,.376,0x66554f);
  }
  timber([-.69,2.87,-.29],.405,.11,.465,0x9b8070);
  timber([-.69,2.929,-.29],.237,.012,.292,0x4d4244);

  timber([0,-0.049,1.18],2.60,.146,.77,0x79543e);
  for (let i=0; i<15; i++) {
    timber([-1.21+i*.173,.032,1.18],.164,.040,.81,tint(0xa37955,range(.87,1.08)));
  }
  timber([.02,-.14,1.62],.91,.12,.32,0xa17b5b);
  timber([.02,-.239,1.78],1.02,.101,.25,0x957452);
  for (const x of [-1.14,1.14]) {
    timber([x,-0.168,1.43],.11,.39,.115,0x75503f);
    timber([x,0.282,1.49],.065,.46,.073,0x886247);
    const inner = Math.sign(x)*.57;
    timber([inner,0.251,1.49],.054,.40,.062,0x886247);
    rail([x,.455,1.49],[inner,.455,1.49],.054,.063,0xa67d55);
  }

  timber([.19,.535,.858],.605,1.045,.076,0x5d4135);
  timber([.19,.532,.902],.470,.949,.032,0x83593f);
  for (const x of [0.01,0.13,0.25,0.37]) timber([x,.531,.927],.101,.89,.026,0x9b6947);
  timber([.352,.503,.955],.049,.049,.035,0xc7a36b);
  const glow = (p,w,h,d,c) => { layer = 'glass'; timber(p,w,h,d,c); layer = 'cottage'; };
  function windowOn(p,w,h,side=false) {
    const [x,y,z] = p;
    const pane = (dx,dy,dn,ww,hh,depth,color,isGlow=false) => {
      const point = side ? [x+dn,y+dy,z+dx] : [x+dx,y+dy,z+dn];
      (isGlow?glow:timber)(point, side?depth:ww, hh, side?ww:depth, color);
    };
    pane(0,0,.022,w+.11,h+.11,.050,0x6b4737);
    pane(0,0,.052,w,h,.018,0xf5a751,true);
    pane(0,-h*.21,.063,w-.045,h*.45,.006,0xffd291,true);
    pane(0,0,.074,.038,h+.028,.028,0x795442);
    pane(0,0,.076,w+.012,.044,.025,0x795442);
    pane(0,-h*.54,.063,w+.15,.057,.132,0x9c6a4f);
  }
  windowOn([-.62,.857,.846],.465,.508);
  windowOn([1.193,.821,.283],.447,.536,true);
  windowOn([1.193,1.792,0],.235,.275,true);
  glow([.191,.792,.946],.186,.201,.016,0xffc678);
  timber([.758,1.184,.882],.125,.038,.168,0x6c4a39);
  glow([.758,1.092,.982],.094,.147,.091,0xffcc82);
  timber([.758,1.174,.985],.126,.032,.128,0x574237);
  timber([.758,1.008,.985],.122,.032,.118,0x644b39);

  return {
    meshes,
    cottageFocus: at([0,0.96,0.18]),
    chimney: at([-.69,3.0,-.29]),
    windows: [at([-.61,.80,1.062]),at([.76,1.092,1.11]),at([1.38,.83,.283])],
  };
}

export const cloudBanks = [
  [-23,-9.0,-7,14.2,3.4,.48], [-15,-9.4,-13,12,3,.49], [9,-8.9,-17,17,4,.58],
  [19,-9.5,-5,15,4,.52], [18,-8.5,4,16,3.6,.58], [-11,-8.1,3.5,13,3.1,.68],
  [-13,-8.3,9,11.8,3.7,.53], [11,-8.1,6.3,12.5,3.3,.58], [3.4,-8.6,8.6,12,2.7,.68],
  [-2.9,-8.8,8.8,11.2,3.1,.50], [8,-7.7,1.3,8,2.15,.44], [-7.2,-7.8,-3.0,8.1,2.6,.51],
  [-0.7,-8.5,-1.8,11,2.8,.59], [4.6,-8.0,4.0,5.1,1.7,.40], [6.3,-7.7,0.6,7.3,2.15,.38],
  [-21,-5.7,1,17,4.7,.84], [-13,-6.0,-7,15,4.0,.76], [-17,-6.5,-26,24,5.4,.82],
  [-6,-7.1,-35,21,4.1,.79], [4,-6.6,-30,21,4.2,.77], [10,-6.7,-10,16,3.6,.77],
  [6.1,-7.25,7.9,17,4.2,.89], [-6.1,-7.8,6.2,12,3.5,.71], [12.6,-7.3,4.4,11,3.65,.70],
];
