/**
 * Textured quads in perspective, for the picture layers the title screen tilts and pushes back into the
 * scene. The original draws every 2D picture as two triangles through Direct3D 9 with one camera
 * (sub_0043e390) and the render states of sub_0043c500: depth test on (less-or-equal, depth written), alpha
 * test on (a pixel whose alpha is under 1/255 is not drawn and leaves no depth), source-alpha blending,
 * bilinear sampling with clamped texture coordinates. A 2D canvas cannot do the perspective or the depth
 * test, so these layers are drawn here with WebGL into a canvas of their own, which the stage then puts on
 * the game canvas where the original's frame has them.
 *
 * Matrices are Direct3D's: row vectors, a point goes through world, view and projection left to right.
 */

const VS = `
attribute vec2 aPos;
uniform mat4 uMvp;
uniform vec2 uSize;
uniform vec2 uHalfPixel;
varying vec2 vUv;
void main() {
  // the quad runs from (0, 0) to (w, h) with y up; the top of the picture is at y = h
  vec4 p = uMvp * vec4(aPos * uSize, 0.0, 1.0);
  // Direct3D 9 counts a pixel's centre as its coordinate, so everything lands half a pixel right of and
  // below where OpenGL would put it
  p.x += uHalfPixel.x * p.w;
  p.y -= uHalfPixel.y * p.w;
  // Direct3D's depth runs 0..1, OpenGL's -1..1
  gl_Position = vec4(p.x, p.y, 2.0 * p.z - p.w, p.w);
  vUv = vec2(aPos.x, 1.0 - aPos.y);
}`;

const FS = `
precision mediump float;
uniform sampler2D uTex;
uniform float uAlpha;
varying vec2 vUv;
void main() {
  vec4 c = texture2D(uTex, vUv);
  float a = c.a * uAlpha;
  if (a < 1.0 / 255.0) discard;
  gl_FragColor = vec4(c.rgb, a);
}`;

/** Row-vector 4x4 matrices as arrays of 16, row by row (Direct3D layout). */
export const M = {
  identity: () => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
  mul(a, b) {
    const o = new Array(16);
    for (let r = 0; r < 4; r++) {
      for (let c = 0; c < 4; c++) {
        o[r * 4 + c] = a[r * 4] * b[c] + a[r * 4 + 1] * b[4 + c] + a[r * 4 + 2] * b[8 + c] + a[r * 4 + 3] * b[12 + c];
      }
    }
    return o;
  },
  chain(...ms) { return ms.reduce((a, b) => M.mul(a, b)); },
  translate: (x, y, z) => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1],
  scale: (x, y, z) => [x, 0, 0, 0, 0, y, 0, 0, 0, 0, z, 0, 0, 0, 0, 1],
  rotX(a) { const c = Math.cos(a), s = Math.sin(a); return [1, 0, 0, 0, 0, c, s, 0, 0, -s, c, 0, 0, 0, 0, 1]; },
  rotY(a) { const c = Math.cos(a), s = Math.sin(a); return [c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 0, 0, 0, 1]; },
  rotZ(a) { const c = Math.cos(a), s = Math.sin(a); return [c, s, 0, 0, -s, c, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]; },
  /** D3DXMatrixLookAtLH */
  lookAt(eye, at, up) {
    const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
    const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    const norm = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
    const z = norm(sub(at, eye));
    const x = norm(cross(up, z));
    const y = cross(z, x);
    return [x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -dot(x, eye), -dot(y, eye), -dot(z, eye), 1];
  },
  /** D3DXMatrixPerspectiveFovLH */
  perspective(fovY, aspect, zn, zf) {
    const ys = 1 / Math.tan(fovY / 2);
    const xs = ys / aspect;
    return [xs, 0, 0, 0, 0, ys, 0, 0, 0, 0, zf / (zf - zn), 1, 0, 0, -zn * zf / (zf - zn), 0];
  },
  /** Where a point of the quad's plane lands on a w x h window, in pixels with y down (for hit tests and checks). */
  project(m, x, y, w, h) {
    const cx = x * m[0] + y * m[4] + m[12];
    const cy = x * m[1] + y * m[5] + m[13];
    const cw = x * m[3] + y * m[7] + m[15];
    return { x: (cx / cw + 1) * w / 2, y: (1 - cy / cw) * h / 2 };
  },
};

export class QuadGL {
  constructor(width, height) {
    this.width = width;
    this.height = height;
    this.canvas = typeof OffscreenCanvas === 'function' ? new OffscreenCanvas(width, height) : Object.assign(document.createElement('canvas'), { width, height });
    const gl = this.canvas.getContext('webgl', { alpha: true, depth: true, antialias: false, premultipliedAlpha: true });
    this.gl = gl;
    this.ok = !!gl;
    if (!gl) return;
    const sh = (type, src) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      return s;
    };
    const p = gl.createProgram();
    gl.attachShader(p, sh(gl.VERTEX_SHADER, VS));
    gl.attachShader(p, sh(gl.FRAGMENT_SHADER, FS));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    gl.useProgram(p);
    this.u = {
      mvp: gl.getUniformLocation(p, 'uMvp'),
      size: gl.getUniformLocation(p, 'uSize'),
      half: gl.getUniformLocation(p, 'uHalfPixel'),
      alpha: gl.getUniformLocation(p, 'uAlpha'),
    };
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(p, 'aPos');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    gl.uniform2f(this.u.half, 1 / width, 1 / height);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.enable(gl.BLEND);
    // colour as Direct3D blends it; the alpha channel is kept so the result can be laid over the 2D canvas
    gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.depthMask(true);
    gl.disable(gl.CULL_FACE);
    this._tex = new WeakMap();
    this.used = false;
  }

  _texture(img) {
    const gl = this.gl;
    let t = this._tex.get(img);
    if (t) return t;
    t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    this._tex.set(img, t);
    return t;
  }

  begin() {
    const gl = this.gl;
    gl.viewport(0, 0, this.width, this.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clearDepth(1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    this.used = false;
  }

  /**
   * @param img   straight-alpha picture (ImageBitmap made with premultiplyAlpha 'none')
   * @param mvp   world x view x projection, Direct3D layout
   * @param w,h   size of the quad in world units before `mvp`
   * @param alpha 0..1, the quad's own fade
   */
  draw(img, mvp, w, h, alpha) {
    if (!img || alpha <= 0) return;
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, this._texture(img));
    // a row-major row-vector matrix is exactly the column-major column-vector matrix OpenGL wants
    gl.uniformMatrix4fv(this.u.mvp, false, new Float32Array(mvp));
    gl.uniform2f(this.u.size, w, h);
    gl.uniform1f(this.u.alpha, Math.min(1, alpha));
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    this.used = true;
  }
}
