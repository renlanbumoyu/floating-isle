import { add, clamp, COTTAGE_DIRECTION, dot, frameFor, HOME_DIRECTION, HOME_TARGET, mix, scale, sub, TAU, unit } from './island.js';
import { cameraUniforms, createRenderData } from './render-data.js';

const MIN_ELEVATION = -0.08;
const MAX_ELEVATION = 1.24;
const wrap = radians => ((radians + Math.PI) % TAU + TAU) % TAU - Math.PI;
const angles = ([x,y,z]) => ({ azimuth: Math.atan2(x,z), elevation: Math.atan2(y,Math.hypot(x,z)) });
const direction = (azimuth, elevation) => [Math.sin(azimuth)*Math.cos(elevation), Math.sin(elevation), Math.cos(azimuth)*Math.cos(elevation)];

export function mountScene(createRenderer) {
  const doc = document;
  const stage = doc.querySelector('#stage');
  const canvas = doc.querySelector('#world');
  const status = doc.querySelector('#scene-status');
  const sceneControls = [...doc.querySelectorAll('[data-scene-control]')];
  const times = [...doc.querySelectorAll('[data-time]')];
  const cottage = doc.querySelector('#cottage-view');
  const orbit = doc.querySelector('#orbit');
  const motion = doc.querySelector('#motion');
  const reset = doc.querySelector('#reset');
  const fullscreen = doc.querySelector('#fullscreen');
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  const title = (button, label) => { button.setAttribute('aria-label', label); button.title = label; };
  const pressed = (button, flag) => button.setAttribute('aria-pressed', String(flag));
  const icon = (button, name) => button.querySelector('use').setAttribute('href', `#icon-${name}`);
  const label = (button, text) => { button.querySelector('span').textContent = text; };
  let stopped = false;
  let frameId = 0;

  let noteTimer;
  function notice(message) {
    if (stopped) return;
    status.textContent = message;
    clearTimeout(noteTimer);
    noteTimer = setTimeout(() => { if (!stopped) status.textContent = ''; }, 3000);
  }

  function fail(reason) {
    if (stopped) return;
    stopped = true;
    cancelAnimationFrame(frameId);
    sceneControls.forEach(button => { button.disabled = true; });
    doc.body.dataset.renderState = 'still';
    stage.setAttribute('aria-busy', 'false');
    status.textContent = '实时 3D 不可用，已切换到静态预览。';
    if (reason) console.warn('Floating Isle switched to still preview:', reason);
  }

  if (doc.fullscreenEnabled && doc.documentElement.requestFullscreen) {
    fullscreen.hidden = false;
    fullscreen.addEventListener('click', async () => {
      try {
        if (doc.fullscreenElement) await doc.exitFullscreen();
        else await doc.documentElement.requestFullscreen();
      } catch { notice('浏览器未能切换全屏。'); }
    });
    doc.addEventListener('fullscreenchange', () => {
      const active = !!doc.fullscreenElement;
      icon(fullscreen, active ? 'fullscreen-exit' : 'fullscreen');
      label(fullscreen, active ? '退出全屏' : '全屏');
      title(fullscreen, active ? '退出全屏' : '进入全屏');
    });
  }

  let data, renderer;
  try {
    data = createRenderData();
    renderer = createRenderer(canvas, data);
  } catch (error) { fail(error); return; }
  canvas.addEventListener('webglcontextlost', () => fail('WebGL context lost'));

  const state = {
    ...angles(HOME_DIRECTION), distance: frameFor(1000, 700).distance,
    target: [...HOME_TARGET], x: 0, y: 0, night: 0,
  };
  const desired = { ...state, target: [...state.target] };
  let close = false;
  let paused = reduce.matches;
  let orbiting = false;
  let elapsed = 0;
  let width = 1, height = 1, pixelHeight = 1, fit = 1;
  let dirty = true;
  let last = null;
  let view;

  function setOrbit(flag) {
    orbiting = flag;
    pressed(orbit, flag);
    invalidate();
  }
  function setPaused(flag) {
    paused = flag;
    if (flag) setOrbit(false);
    pressed(motion, flag);
    label(motion, flag ? '播放' : '暂停');
    icon(motion, flag ? 'play' : 'pause');
    title(motion, flag ? '继续动效' : '暂停动效');
    invalidate();
  }
  function setNight(name) {
    doc.body.dataset.sky = name;
    desired.night = Number(name === 'night');
    for (const button of times) pressed(button, button.dataset.time === name);
    invalidate();
  }
  function setCottage(flag) {
    close = flag;
    const frame = frameFor(width,height,close);
    Object.assign(desired, angles(flag ? COTTAGE_DIRECTION : HOME_DIRECTION), {
      distance: frame.distance, target: [...(flag ? data.cottageFocus : HOME_TARGET)], x: frame.x, y: frame.y,
    });
    setOrbit(false);
    pressed(cottage, flag);
    label(cottage, flag ? '返回全景' : '飞近木屋');
    invalidate();
  }
  function size(initial) {
    const rect = stage.getBoundingClientRect();
    width = Math.max(1, rect.width);
    height = Math.max(1, rect.height);
    const ratio = Math.min(devicePixelRatio || 1, 1.5, Math.sqrt(1850000/(width*height)));
    pixelHeight = Math.max(1, Math.round(height*ratio));
    renderer.resize(Math.max(1, Math.round(width*ratio)), pixelHeight);
    const frame = frameFor(width,height,close);
    desired.distance *= frame.fit / fit;
    fit = frame.fit;
    desired.x = frame.x;
    desired.y = frame.y;
    if (initial) Object.assign(state, { distance: frame.distance, x: frame.x, y: frame.y });
    invalidate();
  }
  function zoom(factor) {
    desired.distance = clamp(desired.distance*factor, 4.7*fit, 42*fit);
    invalidate();
  }
  function rotate(x, y) {
    desired.azimuth = wrap(desired.azimuth+x);
    desired.elevation = clamp(desired.elevation+y, MIN_ELEVATION, MAX_ELEVATION);
    invalidate();
  }

  function update(t) {
    frameId = 0;
    if (stopped) return;
    const dt = last === null ? 1/60 : clamp((t-last)/1000, 0.001, 0.06);
    last = t;
    if (!paused) elapsed += dt;
    if (orbiting) desired.azimuth = wrap(desired.azimuth+dt*0.20);
    const ease = reduce.matches ? 1 : 1-Math.exp(-dt*8.2);
    let moving = false;
    const step = (a,b) => {
      if (Math.abs(a-b)<0.0005) return b;
      moving = true;
      return mix(a,b,ease);
    };
    state.azimuth = wrap(step(state.azimuth,state.azimuth+wrap(desired.azimuth-state.azimuth)));
    for (const name of ['elevation','distance','x','y','night']) state[name] = step(state[name],desired[name]);
    state.target = state.target.map((v,i) => step(v,desired.target[i]));
    const eye = add(state.target,scale(direction(state.azimuth,state.elevation),state.distance));
    view = cameraUniforms({ position: eye, target: state.target, aspect: width/height, shift: [2*state.x,-2*state.y], pixelHeight });
    if (dirty || !paused || moving || orbiting) {
      try { renderer.draw(view,elapsed,state.night); }
      catch (error) { fail(error); return; }
      dirty = false;
    }
    if (!paused || moving || orbiting) frameId = requestAnimationFrame(update);
    else last = null;
  }
  function invalidate() {
    dirty = true;
    if (!frameId && !stopped) frameId = requestAnimationFrame(update);
  }

  const pointers = new Map();
  let gestureMoved = false;
  const two = () => [...pointers.values()];
  const distanceBetween = ([a,b]) => Math.hypot(a.x-b.x,a.y-b.y);
  canvas.addEventListener('pointerdown', event => {
    if (stopped || (event.pointerType === 'mouse' && event.button !== 0)) return;
    if (!pointers.size) gestureMoved = false;
    else gestureMoved = true;
    setOrbit(false);
    canvas.setPointerCapture(event.pointerId);
    pointers.set(event.pointerId, { x:event.clientX, y:event.clientY, startX:event.clientX, startY:event.clientY });
  });
  canvas.addEventListener('pointermove', event => {
    const p = pointers.get(event.pointerId);
    if (!p || stopped) return;
    const x = event.clientX, y = event.clientY;
    const oldDistance = pointers.size === 2 ? distanceBetween(two()) : 1;
    const dx = x-p.x, dy = y-p.y;
    p.x = x; p.y = y;
    if (Math.hypot(x-p.startX,y-p.startY)>4) gestureMoved = true;
    if (pointers.size === 2) zoom(oldDistance / Math.max(8,distanceBetween(two())));
    else if (pointers.size === 1 && gestureMoved) rotate(-dx*0.0068,dy*0.0048);
  });
  function pickCottage(event) {
    if (!view || close) return;
    const box = canvas.getBoundingClientRect();
    const x = ((event.clientX-box.left)/box.width*2-1-view.uShift[0])*view.uLens[0];
    const y = (1-(event.clientY-box.top)/box.height*2-view.uShift[1])*view.uLens[1];
    const ray = unit(add(view.uForward,add(scale(view.uRight,x),scale(view.uUp,y))));
    const offset = sub(data.cottageFocus,view.uEye), distance = dot(offset,ray);
    if (distance>0 && Math.hypot(...sub(offset,scale(ray,distance)))<1.2) setCottage(true);
  }
  canvas.addEventListener('pointerup', event => {
    if (pointers.delete(event.pointerId) && !pointers.size && !gestureMoved && !stopped) pickCottage(event);
  });
  for (const type of ['pointercancel','lostpointercapture']) canvas.addEventListener(type,event => { pointers.delete(event.pointerId); });
  canvas.addEventListener('wheel', event => {
    if (stopped || event.ctrlKey || event.metaKey) return;
    event.preventDefault();
    const px = event.deltaY*(event.deltaMode===1 ? 16 : event.deltaMode===2 ? height : 1);
    zoom(Math.exp(clamp(px*0.0010,-0.36,0.36)));
  }, { passive:false });
  canvas.addEventListener('keydown', event => {
    if (stopped || event.altKey || event.ctrlKey || event.metaKey) return;
    switch (event.key) {
      case 'ArrowLeft': case 'ArrowRight': setOrbit(false); rotate(event.key==='ArrowLeft' ? -.15 : .15,0); break;
      case 'ArrowDown': case 'ArrowUp': setOrbit(false); rotate(0,event.key==='ArrowUp' ? .11 : -.11); break;
      case '+': case '=': zoom(0.87); break;
      case '-': zoom(1.15); break;
      case 'Home': setCottage(false); break;
      default: return;
    }
    event.preventDefault();
  });

  for (const button of times) button.addEventListener('click', () => setNight(button.dataset.time));
  cottage.addEventListener('click', () => setCottage(!close));
  reset.addEventListener('click', () => setCottage(false));
  motion.addEventListener('click', () => setPaused(!paused));
  orbit.addEventListener('click', () => {
    if (paused) setPaused(false);
    setOrbit(!orbiting);
  });
  reduce.addEventListener('change', event => setPaused(event.matches));
  addEventListener('resize', () => { if (!stopped) size(false); });

  setPaused(paused);
  size(true);
  cancelAnimationFrame(frameId);
  try {
    update(performance.now());
    if (stopped) return;
    sceneControls.forEach(button => { button.disabled = false; });
    stage.setAttribute('aria-busy', 'false');
    doc.body.dataset.renderState = 'ready';
    status.textContent = '';
  } catch (error) { fail(error); }
}
