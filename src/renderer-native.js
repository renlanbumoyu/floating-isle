// Dependency-free WebGL adapter for the standalone preview, not used by the Three.js app.
import { attributeSizes, cloudsFor, fixedUniforms, matrices, shaders, shadowSize } from './render-data.js';

export function createNativeRenderer(canvas, data) {
  const gl = canvas.getContext('webgl2', { alpha: false, antialias: true });
  if (!gl) throw new Error('WebGL 2 is unavailable');

  function compile(type, source) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, `#version 300 es\n${source}`);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader));
    return shader;
  }
  function program([vert, frag]) {
    const p = gl.createProgram();
    const vs = compile(gl.VERTEX_SHADER, vert), fs = compile(gl.FRAGMENT_SHADER, frag);
    gl.attachShader(p, vs); gl.attachShader(p, fs);
    gl.linkProgram(p);
    gl.deleteShader(vs); gl.deleteShader(fs);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    return { p, locations: new Map() };
  }
  const programs = Object.fromEntries(Object.entries(shaders).map(([name, source]) => [name, program(source)]));

  const shadow = gl.createTexture();
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, shadow);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, shadowSize, shadowSize, 0, gl.RGBA, gl.UNSIGNED_BYTE, data.shadow);
  for (const name of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, name, gl.NEAREST);
  for (const name of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, name, gl.CLAMP_TO_EDGE);

  function uniforms(prog, values) {
    for (const [key, value] of Object.entries(values)) {
      const locations = prog.locations;
      if (!locations.has(key)) locations.set(key, gl.getUniformLocation(prog.p, key));
      const loc = locations.get(key);
      if (loc === null) continue;
      if (typeof value === 'number') gl.uniform1f(loc, value);
      else if (value.length === 2) gl.uniform2fv(loc, value);
      else if (value.length === 3) gl.uniform3fv(loc, value);
      else gl.uniformMatrix4fv(loc, false, value);
    }
  }
  for (const prog of Object.values(programs)) {
    gl.useProgram(prog.p);
    uniforms(prog, fixedUniforms);
  }
  gl.useProgram(programs.solid.p);
  gl.uniform1i(gl.getUniformLocation(programs.solid.p, 'uShadow'), 0);

  const draws = new Map(data.draws.map(draw => {
    const prog = programs[draw.shader];
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    for (const [name, array] of Object.entries(draw.attrs)) {
      const attr = gl.getAttribLocation(prog.p, name);
      if (attr < 0) continue;
      const buffer = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bufferData(gl.ARRAY_BUFFER, array, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(attr);
      gl.vertexAttribPointer(attr, attributeSizes[name], gl.FLOAT, false, 0, 0);
    }
    return [draw.key, { ...draw, prog, vao, count: draw.attrs.position.length / 3 }];
  }));
  const opaque = data.draws.filter(draw => !draw.transparent).map(draw => draw.key);
  gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);

  function paint(name, extra) {
    const d = draws.get(name);
    if (d.transparent) gl.enable(gl.BLEND); else gl.disable(gl.BLEND);
    if (d.double) gl.disable(gl.CULL_FACE); else gl.enable(gl.CULL_FACE);
    if (name === 'sky') gl.disable(gl.DEPTH_TEST); else gl.enable(gl.DEPTH_TEST);
    gl.depthMask(!d.transparent && name !== 'sky');
    gl.useProgram(d.prog.p);
    if (extra) uniforms(d.prog, extra);
    if (d.shader === 'solid') uniforms(d.prog, { uEmissive: d.emissive });
    gl.bindVertexArray(d.vao);
    gl.drawArrays(d.points ? gl.POINTS : gl.TRIANGLES, 0, d.count);
  }

  return {
    resize(width, height) { canvas.width = width; canvas.height = height; gl.viewport(0, 0, width, height); },
    draw(view, time, night) {
      const values = { ...view, ...matrices(view), uTime: time, uNight: night };
      for (const prog of Object.values(programs)) {
        gl.useProgram(prog.p);
        uniforms(prog, values);
      }
      gl.depthMask(true);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      for (const key of opaque) paint(key);
      const fallDepth = (5.7 - view.uEye[0]) * view.uForward[0] + (-3.6 - view.uEye[1]) * view.uForward[1] + (2.4 - view.uEye[2]) * view.uForward[2];
      let paintedFalls = false;
      for (const cloud of cloudsFor(data.clouds, view.uEye, view.uForward, time)) {
        if (!paintedFalls && cloud.distance < fallDepth) { paint('falls'); paintedFalls = true; }
        paint(cloud.key, cloud.uniforms);
      }
      if (!paintedFalls) paint('falls');
      paint('particles');
    },
  };
}
