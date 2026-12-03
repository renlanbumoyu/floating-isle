import * as THREE from 'three';
import { attributeSizes, cloudsFor, fixedUniforms, matrices, shaders, shadowSize } from './render-data.js';

export function createThreeRenderer(canvas, data) {
  const renderer = new THREE.WebGLRenderer({ canvas, alpha: false, antialias: true });
  renderer.debug.onShaderError = (gl, program, vertex, fragment) => {
    throw new Error([gl.getProgramInfoLog(program), gl.getShaderInfoLog(vertex), gl.getShaderInfoLog(fragment)].filter(Boolean).join('\n'));
  };
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera();
  camera.matrixAutoUpdate = false;
  const shadow = new THREE.DataTexture(data.shadow, shadowSize, shadowSize, THREE.RGBAFormat);
  shadow.needsUpdate = true;

  const common = Object.fromEntries(Object.entries({ ...fixedUniforms, uShadow: shadow,
    uNight: 0, uTime: 0, uForward: [0,0,0], uRight: [0,0,0], uUp: [0,0,0], uEye: [0,0,0],
    uShift: [0,0], uLens: [0,0], uFocal: 0 }).map(([key, value]) => [key, { value }]));
  const objects = new Map();

  for (const draw of data.draws) {
    const geometry = new THREE.BufferGeometry();
    for (const [name, array] of Object.entries(draw.attrs)) {
      geometry.setAttribute(name, new THREE.BufferAttribute(array, attributeSizes[name]));
    }
    const uniforms = { ...common, uEmissive: { value: draw.emissive ?? 0 } };
    if (draw.center) Object.assign(uniforms, {
      uCenter: { value: draw.center }, uSize: { value: draw.size }, uSeed: { value: draw.seed },
      uOpacity: { value: draw.opacity }, uMist: { value: draw.mist },
    });
    const [vertexShader, fragmentShader] = shaders[draw.shader];
    const material = new THREE.RawShaderMaterial({ vertexShader, fragmentShader, uniforms, glslVersion: THREE.GLSL3,
      side: draw.double ? THREE.DoubleSide : THREE.FrontSide, transparent: !!draw.transparent, forceSinglePass: true,
      depthTest: draw.key !== 'sky', depthWrite: draw.key !== 'sky' && !draw.transparent, toneMapped: false });
    const object = draw.points ? new THREE.Points(geometry, material) : new THREE.Mesh(geometry, material);
    object.frustumCulled = false;
    object.renderOrder = draw.key === 'sky' ? -1 : draw.points ? 1000 : 0;
    objects.set(draw.key, object);
    scene.add(object);
  }

  return {
    resize(width, height) { renderer.setSize(width, height, false); },
    draw(view, time, night) {
      for (const [name, value] of Object.entries({ ...view, uTime: time, uNight: night })) common[name].value = value;
      const { viewMatrix, projectionMatrix } = matrices(view);
      camera.matrixWorldInverse.fromArray(viewMatrix);
      camera.matrix.fromArray(viewMatrix).invert();
      camera.matrixWorld.copy(camera.matrix);
      camera.projectionMatrix.fromArray(projectionMatrix);
      camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
      const falls = objects.get('falls');
      let order = 1;
      const fallDepth = (5.7 - view.uEye[0]) * view.uForward[0]
        + (-3.6 - view.uEye[1]) * view.uForward[1] + (2.4 - view.uEye[2]) * view.uForward[2];
      for (const cloud of cloudsFor(data.clouds, view.uEye, view.uForward, time)) {
        if (falls.renderOrder === 0 && cloud.distance < fallDepth) falls.renderOrder = order++;
        const object = objects.get(cloud.key);
        object.renderOrder = order++;
        for (const [name, value] of Object.entries(cloud.uniforms)) object.material.uniforms[name].value = value;
      }
      if (falls.renderOrder === 0) falls.renderOrder = order;
      renderer.render(scene, camera);
      falls.renderOrder = 0;
    },
  };
}
