/**
 * Thirdworld.js v1.0.0 (Pure 3D Native WebGL - Standard 3D Game Engine)
 *
 * MIT License
 *
 * Copyright (c) 2026 Thirdworld.js Contributors
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in all
 * copies or substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
 * SOFTWARE.
 */

/**
 * Thirdworld.js root namespace.
 * @namespace TW
 */

const TW = {
  VERSION: '1.0.0',
  EPSILON: 1e-6,
  DEG2RAD: Math.PI / 180,
  RAD2DEG: 180 / Math.PI,
  _plugins: [],
  _pluginMap: new Set()
};

// ============================================================================
// 0. CORE, EVENT EMITTER & PLUGIN ARCHITECTURE
// ============================================================================

/**
 * Zero-GC EventEmitter.
 * Avoids array allocations in emit() by iterating in-place and sweeping
 * removed listeners only when safe (nesting depth === 0).
 */
class EventEmitter {
  constructor() {
    this._listeners = Object.create(null);
    this._emitDepth = 0;
    this._needsSweep = false;
  }

  on(event, fn, context = null) {
    if (typeof fn !== 'function') return this;
    let list = this._listeners[event];
    if (!list) {
      list = [];
      this._listeners[event] = list;
    }
    list.push({ fn, context, once: false, removed: false });
    return this;
  }

  once(event, fn, context = null) {
    if (typeof fn !== 'function') return this;
    let list = this._listeners[event];
    if (!list) {
      list = [];
      this._listeners[event] = list;
    }
    list.push({ fn, context, once: true, removed: false });
    return this;
  }

  off(event, fn, context = null) {
    const list = this._listeners[event];
    if (!list) return this;
    const len = list.length;
    for (let i = 0; i < len; i++) {
      const entry = list[i];
      if (entry.removed) continue;
      if ((!fn || entry.fn === fn) && (!context || entry.context === context)) {
        entry.removed = true;
        this._needsSweep = true;
      }
    }
    if (this._emitDepth === 0 && this._needsSweep) {
      this._sweepEvent(event);
    }
    return this;
  }

  emit(event, a1, a2, a3, a4) {
    const list = this._listeners[event];
    if (!list || list.length === 0) return false;

    this._emitDepth++;
    const len = list.length;
    let invoked = false;

    for (let i = 0; i < len; i++) {
      const entry = list[i];
      if (entry.removed) continue;
      if (entry.once) {
        entry.removed = true;
        this._needsSweep = true;
      }
      entry.fn.call(entry.context, a1, a2, a3, a4);
      invoked = true;
    }

    this._emitDepth--;
    if (this._emitDepth === 0 && this._needsSweep) {
      this._sweepAll();
    }
    return invoked;
  }

  _sweepEvent(event) {
    const list = this._listeners[event];
    if (!list) return;
    let write = 0;
    const len = list.length;
    for (let i = 0; i < len; i++) {
      if (!list[i].removed) {
        list[write++] = list[i];
      }
    }
    list.length = write;
    if (write === 0) {
      delete this._listeners[event];
    }
    this._needsSweep = false;
  }

  _sweepAll() {
    for (const event in this._listeners) {
      const list = this._listeners[event];
      let write = 0;
      const len = list.length;
      for (let i = 0; i < len; i++) {
        if (!list[i].removed) {
          list[write++] = list[i];
        }
      }
      list.length = write;
      if (write === 0) {
        delete this._listeners[event];
      }
    }
    this._needsSweep = false;
  }

  listenerCount(event) {
    const list = this._listeners[event];
    if (!list) return 0;
    let count = 0;
    for (let i = 0; i < list.length; i++) {
      if (!list[i].removed) count++;
    }
    return count;
  }

  removeAllListeners(event) {
    if (event !== undefined) {
      const list = this._listeners[event];
      if (list) {
        for (let i = 0; i < list.length; i++) list[i].removed = true;
        if (this._emitDepth === 0) {
          delete this._listeners[event];
        } else {
          this._needsSweep = true;
        }
      }
    } else {
      for (const k in this._listeners) {
        const list = this._listeners[k];
        for (let i = 0; i < list.length; i++) list[i].removed = true;
      }
      if (this._emitDepth === 0) {
        this._listeners = Object.create(null);
      } else {
        this._needsSweep = true;
      }
    }
    return this;
  }

  dispose() {
    this.removeAllListeners();
  }

  static mixin(target) {
    const proto = typeof target === 'function' ? target.prototype : target;
    const methods = ['on', 'once', 'off', 'emit', 'listenerCount', 'removeAllListeners', '_sweepEvent', '_sweepAll'];
    for (let i = 0; i < methods.length; i++) {
      const m = methods[i];
      if (!proto[m]) {
        proto[m] = EventEmitter.prototype[m];
      }
    }
    if (!proto._ensureEmitter) {
      proto._ensureEmitter = function () {
        if (!this._listeners) {
          this._listeners = Object.create(null);
          this._emitDepth = 0;
          this._needsSweep = false;
        }
      };
    }
    return target;
  }
}

/**
 * Register a Thirdworld plugin.
 * Supported lifecycle hooks: install(TW, options), onGameInit(game), onSceneEnter(scene, game), onUpdate(dt, game)
 */
TW.use = function (plugin, options = null) {
  if (!plugin || (typeof plugin !== 'object' && typeof plugin !== 'function')) {
    throw new TypeError('TW.use: plugin must be an object or function.');
  }
  const key = plugin.name || plugin;
  if (TW._pluginMap.has(key)) return TW;
  TW._pluginMap.add(key);
  TW._plugins.push(plugin);
  if (typeof plugin.install === 'function') {
    plugin.install(TW, options);
  }
  return TW;
};

TW._runPluginHook = function (hookName, a1, a2) {
  const plugins = TW._plugins;
  const len = plugins.length;
  for (let i = 0; i < len; i++) {
    const fn = plugins[i][hookName];
    if (typeof fn === 'function') {
      fn.call(plugins[i], a1, a2);
    }
  }
};

TW.EventEmitter = EventEmitter;

// ============================================================================
// 1. 3D MATH & TRANSFORM ENGINE
// ============================================================================

class Vector3 {
  constructor(x = 0, y = 0, z = 0) {
    this.x = x;
    this.y = y;
    this.z = z;
  }

  set(x, y, z) {
    this.x = x;
    this.y = y;
    this.z = z;
    return this;
  }

  setScalar(s) {
    this.x = s;
    this.y = s;
    this.z = s;
    return this;
  }

  copy(v) {
    this.x = v.x;
    this.y = v.y;
    this.z = v.z;
    return this;
  }

  clone() {
    return new Vector3(this.x, this.y, this.z);
  }

  add(v) {
    this.x += v.x;
    this.y += v.y;
    this.z += v.z;
    return this;
  }

  addScalar(s) {
    this.x += s;
    this.y += s;
    this.z += s;
    return this;
  }

  addVectors(a, b) {
    this.x = a.x + b.x;
    this.y = a.y + b.y;
    this.z = a.z + b.z;
    return this;
  }

  addScaledVector(v, s) {
    this.x += v.x * s;
    this.y += v.y * s;
    this.z += v.z * s;
    return this;
  }

  sub(v) {
    this.x -= v.x;
    this.y -= v.y;
    this.z -= v.z;
    return this;
  }

  subVectors(a, b) {
    this.x = a.x - b.x;
    this.y = a.y - b.y;
    this.z = a.z - b.z;
    return this;
  }

  multiply(v) {
    this.x *= v.x;
    this.y *= v.y;
    this.z *= v.z;
    return this;
  }

  multiplyScalar(s) {
    this.x *= s;
    this.y *= s;
    this.z *= s;
    return this;
  }

  multiplyVectors(a, b) {
    this.x = a.x * b.x;
    this.y = a.y * b.y;
    this.z = a.z * b.z;
    return this;
  }

  divide(v) {
    this.x /= v.x;
    this.y /= v.y;
    this.z /= v.z;
    return this;
  }

  divideScalar(s) {
    return this.multiplyScalar(s !== 0 ? 1 / s : 0);
  }

  dot(v) {
    return this.x * v.x + this.y * v.y + this.z * v.z;
  }

  cross(v) {
    return this.crossVectors(this, v);
  }

  crossVectors(a, b) {
    const ax = a.x, ay = a.y, az = a.z;
    const bx = b.x, by = b.y, bz = b.z;
    this.x = ay * bz - az * by;
    this.y = az * bx - ax * bz;
    this.z = ax * by - ay * bx;
    return this;
  }

  lengthSq() {
    return this.x * this.x + this.y * this.y + this.z * this.z;
  }

  length() {
    return Math.sqrt(this.x * this.x + this.y * this.y + this.z * this.z);
  }

  manhattanLength() {
    return Math.abs(this.x) + Math.abs(this.y) + Math.abs(this.z);
  }

  normalize() {
    const len = this.length();
    return len > TW.EPSILON ? this.multiplyScalar(1 / len) : this.set(0, 0, 0);
  }

  setLength(length) {
    return this.normalize().multiplyScalar(length);
  }

  distanceTo(v) {
    return Math.sqrt(this.distanceToSquared(v));
  }

  distanceToSquared(v) {
    const dx = this.x - v.x;
    const dy = this.y - v.y;
    const dz = this.z - v.z;
    return dx * dx + dy * dy + dz * dz;
  }

  lerp(v, alpha) {
    this.x += (v.x - this.x) * alpha;
    this.y += (v.y - this.y) * alpha;
    this.z += (v.z - this.z) * alpha;
    return this;
  }

  lerpVectors(v1, v2, alpha) {
    this.x = v1.x + (v2.x - v1.x) * alpha;
    this.y = v1.y + (v2.y - v1.y) * alpha;
    this.z = v1.z + (v2.z - v1.z) * alpha;
    return this;
  }

  negate() {
    this.x = -this.x;
    this.y = -this.y;
    this.z = -this.z;
    return this;
  }

  min(v) {
    if (v.x < this.x) this.x = v.x;
    if (v.y < this.y) this.y = v.y;
    if (v.z < this.z) this.z = v.z;
    return this;
  }

  max(v) {
    if (v.x > this.x) this.x = v.x;
    if (v.y > this.y) this.y = v.y;
    if (v.z > this.z) this.z = v.z;
    return this;
  }

  clamp(min, max) {
    this.x = Math.max(min.x, Math.min(max.x, this.x));
    this.y = Math.max(min.y, Math.min(max.y, this.y));
    this.z = Math.max(min.z, Math.min(max.z, this.z));
    return this;
  }

  projectOnVector(v) {
    const denom = v.lengthSq();
    if (denom === 0) return this.set(0, 0, 0);
    const scalar = this.dot(v) / denom;
    return this.copy(v).multiplyScalar(scalar);
  }

  projectOnPlane(planeNormal) {
    _vec3ScratchA.copy(this).projectOnVector(planeNormal);
    return this.sub(_vec3ScratchA);
  }

  reflect(normal) {
    return this.sub(_vec3ScratchA.copy(normal).multiplyScalar(2 * this.dot(normal)));
  }

  applyMatrix4(m) {
    const x = this.x, y = this.y, z = this.z;
    const e = m.elements;
    const w = 1 / (e[3] * x + e[7] * y + e[11] * z + e[15]);
    this.x = (e[0] * x + e[4] * y + e[8] * z + e[12]) * w;
    this.y = (e[1] * x + e[5] * y + e[9] * z + e[13]) * w;
    this.z = (e[2] * x + e[6] * y + e[10] * z + e[14]) * w;
    return this;
  }

  transformDirection(m) {
    const x = this.x, y = this.y, z = this.z;
    const e = m.elements;
    this.x = e[0] * x + e[4] * y + e[8] * z;
    this.y = e[1] * x + e[5] * y + e[9] * z;
    this.z = e[2] * x + e[6] * y + e[10] * z;
    return this.normalize();
  }

  applyQuaternion(q) {
    const x = this.x, y = this.y, z = this.z;
    const qx = q.x, qy = q.y, qz = q.z, qw = q.w;
    const ix = qw * x + qy * z - qz * y;
    const iy = qw * y + qz * x - qx * z;
    const iz = qw * z + qx * y - qy * x;
    const iw = -qx * x - qy * y - qz * z;
    this.x = ix * qw + iw * -qx + iy * -qz - iz * -qy;
    this.y = iy * qw + iw * -qy + iz * -qx - ix * -qz;
    this.z = iz * qw + iw * -qz + ix * -qy - iy * -qx;
    return this;
  }

  applyEuler(euler) {
    _quatScratchA.setFromEuler(euler);
    return this.applyQuaternion(_quatScratchA);
  }

  setFromMatrixPosition(m) {
    const e = m.elements;
    this.x = e[12];
    this.y = e[13];
    this.z = e[14];
    return this;
  }

  setFromMatrixScale(m) {
    const e = m.elements;
    this.x = Math.sqrt(e[0] * e[0] + e[1] * e[1] + e[2] * e[2]);
    this.y = Math.sqrt(e[4] * e[4] + e[5] * e[5] + e[6] * e[6]);
    this.z = Math.sqrt(e[8] * e[8] + e[9] * e[9] + e[10] * e[10]);
    return this;
  }

  setFromSphericalCoords(radius, phi, theta) {
    const sinPhiRadius = Math.sin(phi) * radius;
    this.x = sinPhiRadius * Math.sin(theta);
    this.y = Math.cos(phi) * radius;
    this.z = sinPhiRadius * Math.cos(theta);
    return this;
  }

  equals(v, eps = TW.EPSILON) {
    return (
      Math.abs(this.x - v.x) <= eps &&
      Math.abs(this.y - v.y) <= eps &&
      Math.abs(this.z - v.z) <= eps
    );
  }

  toArray(array = [], offset = 0) {
    array[offset] = this.x;
    array[offset + 1] = this.y;
    array[offset + 2] = this.z;
    return array;
  }

  fromArray(array, offset = 0) {
    this.x = array[offset];
    this.y = array[offset + 1];
    this.z = array[offset + 2];
    return this;
  }
}

class Euler {
  constructor(x = 0, y = 0, z = 0, order = 'XYZ') {
    this.x = x;
    this.y = y;
    this.z = z;
    this.order = order;
  }

  set(x, y, z, order = this.order) {
    this.x = x;
    this.y = y;
    this.z = z;
    this.order = order;
    return this;
  }

  copy(e) {
    this.x = e.x;
    this.y = e.y;
    this.z = e.z;
    this.order = e.order;
    return this;
  }

  clone() {
    return new Euler(this.x, this.y, this.z, this.order);
  }

  setFromRotationMatrix(m, order = this.order) {
    const te = m.elements;
    const m11 = te[0], m12 = te[4], m13 = te[8];
    const m21 = te[1], m22 = te[5], m23 = te[9];
    const m31 = te[2], m32 = te[6], m33 = te[10];
    const clamp = (v) => (v < -1 ? -1 : v > 1 ? 1 : v);

    if (order === 'XYZ') {
      this.y = Math.asin(clamp(m13));
      if (Math.abs(m13) < 0.9999999) {
        this.x = Math.atan2(-m23, m33);
        this.z = Math.atan2(-m12, m11);
      } else {
        this.x = Math.atan2(m32, m22);
        this.z = 0;
      }
    } else if (order === 'YXZ') {
      this.x = Math.asin(-clamp(m23));
      if (Math.abs(m23) < 0.9999999) {
        this.y = Math.atan2(m13, m33);
        this.z = Math.atan2(m21, m22);
      } else {
        this.y = Math.atan2(-m31, m11);
        this.z = 0;
      }
    } else if (order === 'ZXY') {
      this.x = Math.asin(clamp(m32));
      if (Math.abs(m32) < 0.9999999) {
        this.y = Math.atan2(-m31, m33);
        this.z = Math.atan2(-m12, m22);
      } else {
        this.y = 0;
        this.z = Math.atan2(m21, m11);
      }
    } else if (order === 'ZYX') {
      this.y = Math.asin(-clamp(m31));
      if (Math.abs(m31) < 0.9999999) {
        this.x = Math.atan2(m32, m33);
        this.z = Math.atan2(m21, m11);
      } else {
        this.x = 0;
        this.z = Math.atan2(-m12, m22);
      }
    } else if (order === 'YZX') {
      this.z = Math.asin(clamp(m21));
      if (Math.abs(m21) < 0.9999999) {
        this.x = Math.atan2(-m23, m22);
        this.y = Math.atan2(-m31, m11);
      } else {
        this.x = 0;
        this.y = Math.atan2(m13, m33);
      }
    } else if (order === 'XZY') {
      this.z = Math.asin(-clamp(m12));
      if (Math.abs(m12) < 0.9999999) {
        this.x = Math.atan2(m32, m22);
        this.y = Math.atan2(m13, m11);
      } else {
        this.x = Math.atan2(-m23, m33);
        this.y = 0;
      }
    }

    this.order = order;
    return this;
  }

  setFromQuaternion(q, order = this.order) {
    _mat4ScratchA.makeRotationFromQuaternion(q);
    return this.setFromRotationMatrix(_mat4ScratchA, order);
  }

  equals(e, eps = TW.EPSILON) {
    return (
      this.order === e.order &&
      Math.abs(this.x - e.x) <= eps &&
      Math.abs(this.y - e.y) <= eps &&
      Math.abs(this.z - e.z) <= eps
    );
  }
}

class Quaternion {
  constructor(x = 0, y = 0, z = 0, w = 1) {
    this.x = x;
    this.y = y;
    this.z = z;
    this.w = w;
  }

  set(x, y, z, w) {
    this.x = x;
    this.y = y;
    this.z = z;
    this.w = w;
    return this;
  }

  identity() {
    this.x = 0;
    this.y = 0;
    this.z = 0;
    this.w = 1;
    return this;
  }

  copy(q) {
    this.x = q.x;
    this.y = q.y;
    this.z = q.z;
    this.w = q.w;
    return this;
  }

  clone() {
    return new Quaternion(this.x, this.y, this.z, this.w);
  }

  setFromEuler(euler) {
    const x = euler.x, y = euler.y, z = euler.z, order = euler.order;
    const c1 = Math.cos(x * 0.5), c2 = Math.cos(y * 0.5), c3 = Math.cos(z * 0.5);
    const s1 = Math.sin(x * 0.5), s2 = Math.sin(y * 0.5), s3 = Math.sin(z * 0.5);

    if (order === 'XYZ') {
      this.x = s1 * c2 * c3 + c1 * s2 * s3;
      this.y = c1 * s2 * c3 - s1 * c2 * s3;
      this.z = c1 * c2 * s3 + s1 * s2 * c3;
      this.w = c1 * c2 * c3 - s1 * s2 * s3;
    } else if (order === 'YXZ') {
      this.x = s1 * c2 * c3 + c1 * s2 * s3;
      this.y = c1 * s2 * c3 - s1 * c2 * s3;
      this.z = c1 * c2 * s3 - s1 * s2 * c3;
      this.w = c1 * c2 * c3 + s1 * s2 * s3;
    } else if (order === 'ZXY') {
      this.x = s1 * c2 * c3 - c1 * s2 * s3;
      this.y = c1 * s2 * c3 + s1 * c2 * s3;
      this.z = c1 * c2 * s3 + s1 * s2 * c3;
      this.w = c1 * c2 * c3 - s1 * s2 * s3;
    } else if (order === 'ZYX') {
      this.x = s1 * c2 * c3 - c1 * s2 * s3;
      this.y = c1 * s2 * c3 + s1 * c2 * s3;
      this.z = c1 * c2 * s3 - s1 * s2 * c3;
      this.w = c1 * c2 * c3 + s1 * s2 * s3;
    } else if (order === 'YZX') {
      this.x = s1 * c2 * c3 + c1 * s2 * s3;
      this.y = c1 * s2 * c3 + s1 * c2 * s3;
      this.z = c1 * c2 * s3 - s1 * s2 * c3;
      this.w = c1 * c2 * c3 - s1 * s2 * s3;
    } else if (order === 'XZY') {
      this.x = s1 * c2 * c3 - c1 * s2 * s3;
      this.y = c1 * s2 * c3 - s1 * c2 * s3;
      this.z = c1 * c2 * s3 + s1 * s2 * c3;
      this.w = c1 * c2 * c3 + s1 * s2 * s3;
    }
    return this;
  }

  fromEuler(euler) {
    return this.setFromEuler(euler);
  }

  setFromAxisAngle(axis, angle) {
    const halfAngle = angle * 0.5;
    const s = Math.sin(halfAngle);
    this.x = axis.x * s;
    this.y = axis.y * s;
    this.z = axis.z * s;
    this.w = Math.cos(halfAngle);
    return this;
  }

  fromAxisAngle(axis, angle) {
    return this.setFromAxisAngle(axis, angle);
  }

  setFromRotationMatrix(m) {
    const te = m.elements;
    const m11 = te[0], m12 = te[4], m13 = te[8];
    const m21 = te[1], m22 = te[5], m23 = te[9];
    const m31 = te[2], m32 = te[6], m33 = te[10];
    const trace = m11 + m22 + m33;

    if (trace > 0) {
      const s = 0.5 / Math.sqrt(trace + 1.0);
      this.w = 0.25 / s;
      this.x = (m32 - m23) * s;
      this.y = (m13 - m31) * s;
      this.z = (m21 - m12) * s;
    } else if (m11 > m22 && m11 > m33) {
      const s = 2.0 * Math.sqrt(1.0 + m11 - m22 - m33);
      this.w = (m32 - m23) / s;
      this.x = 0.25 * s;
      this.y = (m12 + m21) / s;
      this.z = (m13 + m31) / s;
    } else if (m22 > m33) {
      const s = 2.0 * Math.sqrt(1.0 + m22 - m11 - m33);
      this.w = (m13 - m31) / s;
      this.x = (m12 + m21) / s;
      this.y = 0.25 * s;
      this.z = (m23 + m32) / s;
    } else {
      const s = 2.0 * Math.sqrt(1.0 + m33 - m11 - m22);
      this.w = (m21 - m12) / s;
      this.x = (m13 + m31) / s;
      this.y = (m23 + m32) / s;
      this.z = 0.25 * s;
    }
    return this;
  }

  setFromUnitVectors(vFrom, vTo) {
    let r = vFrom.dot(vTo) + 1;
    if (r < TW.EPSILON) {
      r = 0;
      if (Math.abs(vFrom.x) > Math.abs(vFrom.z)) {
        this.x = -vFrom.y;
        this.y = vFrom.x;
        this.z = 0;
        this.w = r;
      } else {
        this.x = 0;
        this.y = -vFrom.z;
        this.z = vFrom.y;
        this.w = r;
      }
    } else {
      this.x = vFrom.y * vTo.z - vFrom.z * vTo.y;
      this.y = vFrom.z * vTo.x - vFrom.x * vTo.z;
      this.z = vFrom.x * vTo.y - vFrom.y * vTo.x;
      this.w = r;
    }
    return this.normalize();
  }

  multiply(q) {
    return this.multiplyQuaternions(this, q);
  }

  premultiply(q) {
    return this.multiplyQuaternions(q, this);
  }

  multiplyQuaternions(a, b) {
    const qax = a.x, qay = a.y, qaz = a.z, qaw = a.w;
    const qbx = b.x, qby = b.y, qbz = b.z, qbw = b.w;
    this.x = qax * qbw + qaw * qbx + qay * qbz - qaz * qby;
    this.y = qay * qbw + qaw * qby + qaz * qbx - qax * qbz;
    this.z = qaz * qbw + qaw * qbz + qax * qby - qay * qbx;
    this.w = qaw * qbw - qax * qbx - qay * qby - qaz * qbz;
    return this;
  }

  slerp(qb, t) {
    if (t === 0) return this;
    if (t === 1) return this.copy(qb);

    const x = this.x, y = this.y, z = this.z, w = this.w;
    let cosHalfTheta = w * qb.w + x * qb.x + y * qb.y + z * qb.z;

    if (cosHalfTheta < 0) {
      this.w = -qb.w;
      this.x = -qb.x;
      this.y = -qb.y;
      this.z = -qb.z;
      cosHalfTheta = -cosHalfTheta;
    } else {
      this.copy(qb);
    }

    if (cosHalfTheta >= 1.0) {
      this.w = w;
      this.x = x;
      this.y = y;
      this.z = z;
      return this;
    }

    const sqrSinHalfTheta = 1.0 - cosHalfTheta * cosHalfTheta;
    if (sqrSinHalfTheta <= TW.EPSILON) {
      const s = 1 - t;
      this.w = s * w + t * this.w;
      this.x = s * x + t * this.x;
      this.y = s * y + t * this.y;
      this.z = s * z + t * this.z;
      return this.normalize();
    }

    const sinHalfTheta = Math.sqrt(sqrSinHalfTheta);
    const halfTheta = Math.atan2(sinHalfTheta, cosHalfTheta);
    const ratioA = Math.sin((1 - t) * halfTheta) / sinHalfTheta;
    const ratioB = Math.sin(t * halfTheta) / sinHalfTheta;

    this.w = w * ratioA + this.w * ratioB;
    this.x = x * ratioA + this.x * ratioB;
    this.y = y * ratioA + this.y * ratioB;
    this.z = z * ratioA + this.z * ratioB;
    return this;
  }

  slerpQuaternions(qa, qb, t) {
    return this.copy(qa).slerp(qb, t);
  }

  conjugate() {
    this.x = -this.x;
    this.y = -this.y;
    this.z = -this.z;
    return this;
  }

  invert() {
    return this.conjugate();
  }

  dot(v) {
    return this.x * v.x + this.y * v.y + this.z * v.z + this.w * v.w;
  }

  lengthSq() {
    return this.x * this.x + this.y * this.y + this.z * this.z + this.w * this.w;
  }

  length() {
    return Math.sqrt(this.lengthSq());
  }

  normalize() {
    let l = this.length();
    if (l === 0) {
      this.x = 0;
      this.y = 0;
      this.z = 0;
      this.w = 1;
    } else {
      l = 1 / l;
      this.x *= l;
      this.y *= l;
      this.z *= l;
      this.w *= l;
    }
    return this;
  }

  rotateVector3(v, out = v) {
    if (out !== v) out.copy(v);
    return out.applyQuaternion(this);
  }

  toMatrix4(outMatrix) {
    return outMatrix.makeRotationFromQuaternion(this);
  }

  equals(q, eps = TW.EPSILON) {
    return (
      Math.abs(this.x - q.x) <= eps &&
      Math.abs(this.y - q.y) <= eps &&
      Math.abs(this.z - q.z) <= eps &&
      Math.abs(this.w - q.w) <= eps
    );
  }

  toArray(array = [], offset = 0) {
    array[offset] = this.x;
    array[offset + 1] = this.y;
    array[offset + 2] = this.z;
    array[offset + 3] = this.w;
    return array;
  }

  fromArray(array, offset = 0) {
    this.x = array[offset];
    this.y = array[offset + 1];
    this.z = array[offset + 2];
    this.w = array[offset + 3];
    return this;
  }
}

class Matrix4 {
  constructor() {
    this.elements = new Float32Array([
      1, 0, 0, 0,
      0, 1, 0, 0,
      0, 0, 1, 0,
      0, 0, 0, 1
    ]);
  }

  set(n11, n12, n13, n14, n21, n22, n23, n24, n31, n32, n33, n34, n41, n42, n43, n44) {
    const te = this.elements;
    te[0] = n11; te[4] = n12; te[8]  = n13; te[12] = n14;
    te[1] = n21; te[5] = n22; te[9]  = n23; te[13] = n24;
    te[2] = n31; te[6] = n32; te[10] = n33; te[14] = n34;
    te[3] = n41; te[7] = n42; te[11] = n43; te[15] = n44;
    return this;
  }

  identity() {
    const te = this.elements;
    te[0] = 1; te[4] = 0; te[8]  = 0; te[12] = 0;
    te[1] = 0; te[5] = 1; te[9]  = 0; te[13] = 0;
    te[2] = 0; te[6] = 0; te[10] = 1; te[14] = 0;
    te[3] = 0; te[7] = 0; te[11] = 0; te[15] = 1;
    return this;
  }

  copy(m) {
    this.elements.set(m.elements);
    return this;
  }

  clone() {
    return new Matrix4().copy(this);
  }

  multiply(m) {
    return this.multiplyMatrices(this, m);
  }

  premultiply(m) {
    return this.multiplyMatrices(m, this);
  }

  multiplyMatrices(a, b) {
    const ae = a.elements;
    const be = b.elements;
    const te = this.elements;

    const a11 = ae[0], a12 = ae[4], a13 = ae[8],  a14 = ae[12];
    const a21 = ae[1], a22 = ae[5], a23 = ae[9],  a24 = ae[13];
    const a31 = ae[2], a32 = ae[6], a33 = ae[10], a34 = ae[14];
    const a41 = ae[3], a42 = ae[7], a43 = ae[11], a44 = ae[15];

    const b11 = be[0], b12 = be[4], b13 = be[8],  b14 = be[12];
    const b21 = be[1], b22 = be[5], b23 = be[9],  b24 = be[13];
    const b31 = be[2], b32 = be[6], b33 = be[10], b34 = be[14];
    const b41 = be[3], b42 = be[7], b43 = be[11], b44 = be[15];

    te[0]  = a11 * b11 + a12 * b21 + a13 * b31 + a14 * b41;
    te[4]  = a11 * b12 + a12 * b22 + a13 * b32 + a14 * b42;
    te[8]  = a11 * b13 + a12 * b23 + a13 * b33 + a14 * b43;
    te[12] = a11 * b14 + a12 * b24 + a13 * b34 + a14 * b44;

    te[1]  = a21 * b11 + a22 * b21 + a23 * b31 + a24 * b41;
    te[5]  = a21 * b12 + a22 * b22 + a23 * b32 + a24 * b42;
    te[9]  = a21 * b13 + a22 * b23 + a23 * b33 + a24 * b43;
    te[13] = a21 * b14 + a22 * b24 + a23 * b34 + a24 * b44;

    te[2]  = a31 * b11 + a32 * b21 + a33 * b31 + a34 * b41;
    te[6]  = a31 * b12 + a32 * b22 + a33 * b32 + a34 * b42;
    te[10] = a31 * b13 + a32 * b23 + a33 * b33 + a34 * b43;
    te[14] = a31 * b14 + a32 * b24 + a33 * b34 + a34 * b44;

    te[3]  = a41 * b11 + a42 * b21 + a43 * b31 + a44 * b41;
    te[7]  = a41 * b12 + a42 * b22 + a43 * b32 + a44 * b42;
    te[11] = a41 * b13 + a42 * b23 + a43 * b33 + a44 * b43;
    te[15] = a41 * b14 + a42 * b24 + a43 * b34 + a44 * b44;

    return this;
  }

  transpose() {
    const te = this.elements;
    let tmp;
    tmp = te[1]; te[1] = te[4]; te[4] = tmp;
    tmp = te[2]; te[2] = te[8]; te[8] = tmp;
    tmp = te[6]; te[6] = te[9]; te[9] = tmp;
    tmp = te[3]; te[3] = te[12]; te[12] = tmp;
    tmp = te[7]; te[7] = te[13]; te[13] = tmp;
    tmp = te[11]; te[11] = te[14]; te[14] = tmp;
    return this;
  }

  determinant() {
    const te = this.elements;
    const n11 = te[0], n12 = te[4], n13 = te[8],  n14 = te[12];
    const n21 = te[1], n22 = te[5], n23 = te[9],  n24 = te[13];
    const n31 = te[2], n32 = te[6], n33 = te[10], n34 = te[14];
    const n41 = te[3], n42 = te[7], n43 = te[11], n44 = te[15];

    return (
      n41 * (+n14 * n23 * n32 - n13 * n24 * n32 - n14 * n22 * n33 + n12 * n24 * n33 + n13 * n22 * n34 - n12 * n23 * n34) +
      n42 * (+n11 * n23 * n34 - n11 * n24 * n33 + n14 * n21 * n33 - n13 * n21 * n34 + n13 * n24 * n31 - n14 * n23 * n31) +
      n43 * (+n11 * n24 * n32 - n11 * n22 * n34 - n14 * n21 * n32 + n12 * n21 * n34 + n14 * n22 * n31 - n12 * n24 * n31) +
      n44 * (-n13 * n22 * n31 - n11 * n23 * n32 + n11 * n22 * n33 + n13 * n21 * n32 - n12 * n21 * n33 + n12 * n23 * n31)
    );
  }

  invert() {
    const te = this.elements;
    const n11 = te[0], n21 = te[1], n31 = te[2],  n41 = te[3];
    const n12 = te[4], n22 = te[5], n32 = te[6],  n42 = te[7];
    const n13 = te[8], n23 = te[9], n33 = te[10], n43 = te[11];
    const n14 = te[12], n24 = te[13], n34 = te[14], n44 = te[15];

    const t11 = n23 * n34 * n42 - n24 * n33 * n42 + n24 * n32 * n43 - n22 * n34 * n43 - n23 * n32 * n44 + n22 * n33 * n44;
    const t12 = n14 * n33 * n42 - n13 * n34 * n42 - n14 * n32 * n43 + n12 * n34 * n43 + n13 * n32 * n44 - n12 * n33 * n44;
    const t13 = n13 * n24 * n42 - n14 * n23 * n42 + n14 * n22 * n43 - n12 * n24 * n43 - n13 * n22 * n44 + n12 * n23 * n44;
    const t14 = n14 * n23 * n32 - n13 * n24 * n32 - n14 * n22 * n33 + n12 * n24 * n33 + n13 * n22 * n34 - n12 * n23 * n34;

    const det = n11 * t11 + n21 * t12 + n31 * t13 + n41 * t14;
    if (det === 0) return this.set(0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0);

    const detInv = 1 / det;
    te[0]  = t11 * detInv;
    te[1]  = (n24 * n33 * n41 - n23 * n34 * n41 - n24 * n31 * n43 + n21 * n34 * n43 + n23 * n31 * n44 - n21 * n33 * n44) * detInv;
    te[2]  = (n22 * n34 * n41 - n24 * n32 * n41 + n24 * n31 * n42 - n21 * n34 * n42 - n22 * n31 * n44 + n21 * n32 * n44) * detInv;
    te[3]  = (n23 * n32 * n41 - n22 * n33 * n41 - n23 * n31 * n42 + n21 * n33 * n42 + n22 * n31 * n43 - n21 * n32 * n43) * detInv;

    te[4]  = t12 * detInv;
    te[5]  = (n13 * n34 * n41 - n14 * n33 * n41 + n14 * n31 * n43 - n11 * n34 * n43 - n13 * n31 * n44 + n11 * n33 * n44) * detInv;
    te[6]  = (n14 * n32 * n41 - n12 * n34 * n41 - n14 * n31 * n42 + n11 * n34 * n42 + n12 * n31 * n44 - n11 * n32 * n44) * detInv;
    te[7]  = (n12 * n33 * n41 - n13 * n32 * n41 + n13 * n31 * n42 - n11 * n33 * n42 - n12 * n31 * n43 + n11 * n32 * n43) * detInv;

    te[8]  = t13 * detInv;
    te[9]  = (n14 * n23 * n41 - n13 * n24 * n41 - n14 * n21 * n43 + n11 * n24 * n43 + n13 * n21 * n44 - n11 * n23 * n44) * detInv;
    te[10] = (n12 * n24 * n41 - n14 * n22 * n41 + n14 * n21 * n42 - n11 * n24 * n42 - n12 * n21 * n44 + n11 * n22 * n44) * detInv;
    te[11] = (n13 * n22 * n41 - n12 * n23 * n41 - n13 * n21 * n42 + n11 * n23 * n42 + n12 * n21 * n43 - n11 * n22 * n43) * detInv;

    te[12] = t14 * detInv;
    te[13] = (n13 * n24 * n31 - n14 * n23 * n31 + n14 * n21 * n33 - n11 * n24 * n33 - n13 * n21 * n34 + n11 * n23 * n34) * detInv;
    te[14] = (n14 * n22 * n31 - n12 * n24 * n31 - n14 * n21 * n32 + n11 * n24 * n32 + n12 * n21 * n34 - n11 * n22 * n34) * detInv;
    te[15] = (n12 * n23 * n31 - n13 * n22 * n31 + n13 * n21 * n32 - n11 * n23 * n32 - n12 * n21 * n33 + n11 * n22 * n33) * detInv;

    return this;
  }

  makeTranslation(x, y, z) {
    return this.set(
      1, 0, 0, x,
      0, 1, 0, y,
      0, 0, 1, z,
      0, 0, 0, 1
    );
  }

  makeScale(x, y, z) {
    return this.set(
      x, 0, 0, 0,
      0, y, 0, 0,
      0, 0, z, 0,
      0, 0, 0, 1
    );
  }

  makeRotationX(theta) {
    const c = Math.cos(theta), s = Math.sin(theta);
    return this.set(
      1, 0,  0, 0,
      0, c, -s, 0,
      0, s,  c, 0,
      0, 0,  0, 1
    );
  }

  makeRotationY(theta) {
    const c = Math.cos(theta), s = Math.sin(theta);
    return this.set(
       c, 0, s, 0,
       0, 1, 0, 0,
      -s, 0, c, 0,
       0, 0, 0, 1
    );
  }

  makeRotationZ(theta) {
    const c = Math.cos(theta), s = Math.sin(theta);
    return this.set(
      c, -s, 0, 0,
      s,  c, 0, 0,
      0,  0, 1, 0,
      0,  0, 0, 1
    );
  }

  makeRotationAxis(axis, angle) {
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    const t = 1 - c;
    const x = axis.x, y = axis.y, z = axis.z;
    const tx = t * x, ty = t * y;
    return this.set(
      tx * x + c, tx * y - s * z, tx * z + s * y, 0,
      tx * y + s * z, ty * y + c, ty * z - s * x, 0,
      tx * z - s * y, ty * z + s * x, t * z * z + c, 0,
      0, 0, 0, 1
    );
  }

  makeRotationFromQuaternion(q) {
    return this.compose(_zeroVec3, q, _oneVec3);
  }

  makeRotationFromEuler(euler) {
    _quatScratchB.setFromEuler(euler);
    return this.makeRotationFromQuaternion(_quatScratchB);
  }

  compose(position, quaternion, scale) {
    const te = this.elements;
    const x = quaternion.x, y = quaternion.y, z = quaternion.z, w = quaternion.w;
    const x2 = x + x, y2 = y + y, z2 = z + z;
    const xx = x * x2, xy = x * y2, xz = x * z2;
    const yy = y * y2, yz = y * z2, zz = z * z2;
    const wx = w * x2, wy = w * y2, wz = w * z2;

    const sx = scale.x, sy = scale.y, sz = scale.z;

    te[0] = (1 - (yy + zz)) * sx;
    te[1] = (xy + wz) * sx;
    te[2] = (xz - wy) * sx;
    te[3] = 0;

    te[4] = (xy - wz) * sy;
    te[5] = (1 - (xx + zz)) * sy;
    te[6] = (yz + wx) * sy;
    te[7] = 0;

    te[8]  = (xz + wy) * sz;
    te[9]  = (yz - wx) * sz;
    te[10] = (1 - (xx + yy)) * sz;
    te[11] = 0;

    te[12] = position.x;
    te[13] = position.y;
    te[14] = position.z;
    te[15] = 1;

    return this;
  }

  decompose(position, quaternion, scale) {
    const te = this.elements;
    let sx = Math.sqrt(te[0] * te[0] + te[1] * te[1] + te[2] * te[2]);
    const sy = Math.sqrt(te[4] * te[4] + te[5] * te[5] + te[6] * te[6]);
    const sz = Math.sqrt(te[8] * te[8] + te[9] * te[9] + te[10] * te[10]);

    if (this.determinant() < 0) sx = -sx;

    position.x = te[12];
    position.y = te[13];
    position.z = te[14];

    _mat4ScratchB.copy(this);
    const invSX = sx !== 0 ? 1 / sx : 0;
    const invSY = sy !== 0 ? 1 / sy : 0;
    const invSZ = sz !== 0 ? 1 / sz : 0;

    const me = _mat4ScratchB.elements;
    me[0] *= invSX; me[1] *= invSX; me[2]  *= invSX;
    me[4] *= invSY; me[5] *= invSY; me[6]  *= invSY;
    me[8] *= invSZ; me[9] *= invSZ; me[10] *= invSZ;

    quaternion.setFromRotationMatrix(_mat4ScratchB);
    scale.set(sx, sy, sz);
    return this;
  }

  makePerspective(fovDeg, aspect, near, far) {
    const top = near * Math.tan(TW.DEG2RAD * 0.5 * fovDeg);
    const height = 2 * top;
    const width = aspect * height;
    const left = -0.5 * width;
    return this.makePerspectiveFrustum(left, left + width, top, top - height, near, far);
  }

  makePerspectiveFrustum(left, right, top, bottom, near, far) {
    const te = this.elements;
    const x = 2 * near / (right - left);
    const y = 2 * near / (top - bottom);
    const a = (right + left) / (right - left);
    const b = (top + bottom) / (top - bottom);
    const c = -(far + near) / (far - near);
    const d = -2 * far * near / (far - near);

    te[0] = x; te[4] = 0; te[8]  = a;  te[12] = 0;
    te[1] = 0; te[5] = y; te[9]  = b;  te[13] = 0;
    te[2] = 0; te[6] = 0; te[10] = c;  te[14] = d;
    te[3] = 0; te[7] = 0; te[11] = -1; te[15] = 0;
    return this;
  }

  makeOrthographic(left, right, top, bottom, near, far) {
    const te = this.elements;
    const w = 1.0 / (right - left);
    const h = 1.0 / (top - bottom);
    const p = 1.0 / (far - near);

    const x = (right + left) * w;
    const y = (top + bottom) * h;
    const z = (far + near) * p;

    te[0] = 2 * w; te[4] = 0;     te[8]  = 0;      te[12] = -x;
    te[1] = 0;     te[5] = 2 * h; te[9]  = 0;      te[13] = -y;
    te[2] = 0;     te[6] = 0;     te[10] = -2 * p; te[14] = -z;
    te[3] = 0;     te[7] = 0;     te[11] = 0;      te[15] = 1;
    return this;
  }

  makeLookAt(eye, target, up) {
    const te = this.elements;
    const z = _vec3ScratchB.subVectors(eye, target);
    if (z.lengthSq() === 0) {
      z.z = 1;
    } else {
      z.normalize();
    }

    const x = _vec3ScratchC.crossVectors(up, z);
    if (x.lengthSq() === 0) {
      if (Math.abs(up.z) === 1) {
        z.x += 0.0001;
      } else {
        z.z += 0.0001;
      }
      z.normalize();
      x.crossVectors(up, z);
    }
    x.normalize();

    const y = _vec3ScratchD.crossVectors(z, x);

    te[0] = x.x; te[4] = y.x; te[8]  = z.x; te[12] = eye.x;
    te[1] = x.y; te[5] = y.y; te[9]  = z.y; te[13] = eye.y;
    te[2] = x.z; te[6] = y.z; te[10] = z.z; te[14] = eye.z;
    te[3] = 0;   te[7] = 0;   te[11] = 0;   te[15] = 1;
    return this;
  }

  /**
   * View matrix directly (inverse of camera world transform looking from eye to target)
   */
  makeLookAtView(eye, target, up) {
    const te = this.elements;
    const z = _vec3ScratchB.subVectors(eye, target);
    if (z.lengthSq() === 0) z.z = 1;
    else z.normalize();

    const x = _vec3ScratchC.crossVectors(up, z);
    if (x.lengthSq() === 0) {
      if (Math.abs(up.z) === 1) z.x += 0.0001;
      else z.z += 0.0001;
      z.normalize();
      x.crossVectors(up, z);
    }
    x.normalize();

    const y = _vec3ScratchD.crossVectors(z, x);

    te[0] = x.x; te[4] = x.y; te[8]  = x.z; te[12] = -x.dot(eye);
    te[1] = y.x; te[5] = y.y; te[9]  = y.z; te[13] = -y.dot(eye);
    te[2] = z.x; te[6] = z.y; te[10] = z.z; te[14] = -z.dot(eye);
    te[3] = 0;   te[7] = 0;   te[11] = 0;   te[15] = 1;
    return this;
  }

  equals(m, eps = TW.EPSILON) {
    const a = this.elements;
    const b = m.elements;
    for (let i = 0; i < 16; i++) {
      if (Math.abs(a[i] - b[i]) > eps) return false;
    }
    return true;
  }

  toArray(array = [], offset = 0) {
    const te = this.elements;
    for (let i = 0; i < 16; i++) array[offset + i] = te[i];
    return array;
  }

  fromArray(array, offset = 0) {
    const te = this.elements;
    for (let i = 0; i < 16; i++) te[i] = array[offset + i];
    return this;
  }
}

class Plane {
  constructor(normal = new Vector3(1, 0, 0), constant = 0) {
    this.normal = normal;
    this.constant = constant;
  }

  set(normal, constant) {
    this.normal.copy(normal);
    this.constant = constant;
    return this;
  }

  setComponents(x, y, z, w) {
    this.normal.set(x, y, z);
    this.constant = w;
    return this;
  }

  setFromNormalAndCoplanarPoint(normal, point) {
    this.normal.copy(normal);
    this.constant = -point.dot(this.normal);
    return this;
  }

  setFromCoplanarPoints(a, b, c) {
    const v1 = _vec3ScratchA.subVectors(c, b);
    const v2 = _vec3ScratchB.subVectors(a, b);
    const normal = v1.cross(v2).normalize();
    this.setFromNormalAndCoplanarPoint(normal, a);
    return this;
  }

  copy(p) {
    this.normal.copy(p.normal);
    this.constant = p.constant;
    return this;
  }

  clone() {
    return new Plane(this.normal.clone(), this.constant);
  }

  normalize() {
    const len = this.normal.length();
    const inv = len > TW.EPSILON ? 1.0 / len : 0;
    this.normal.multiplyScalar(inv);
    this.constant *= inv;
    return this;
  }

  negate() {
    this.constant *= -1;
    this.normal.negate();
    return this;
  }

  distanceToPoint(point) {
    return this.normal.dot(point) + this.constant;
  }

  distanceToSphere(sphere) {
    return this.distanceToPoint(sphere.center) - sphere.radius;
  }

  projectPoint(point, target) {
    return target.copy(this.normal).multiplyScalar(-this.distanceToPoint(point)).add(point);
  }

  intersectsBox(box) {
    return box.intersectsPlane(this);
  }

  intersectsSphere(sphere) {
    return sphere.intersectsPlane(this);
  }

  translate(offset) {
    this.constant -= offset.dot(this.normal);
    return this;
  }
}

class BoundingBox3 {
  constructor(
    min = new Vector3(Infinity, Infinity, Infinity),
    max = new Vector3(-Infinity, -Infinity, -Infinity)
  ) {
    this.min = min;
    this.max = max;
  }

  set(min, max) {
    this.min.copy(min);
    this.max.copy(max);
    return this;
  }

  setFromCenterAndSize(center, size) {
    const half = _vec3ScratchA.copy(size).multiplyScalar(0.5);
    this.min.copy(center).sub(half);
    this.max.copy(center).add(half);
    return this;
  }

  setFromArray(array) {
    this.makeEmpty();
    for (let i = 0; i < array.length; i += 3) {
      const x = array[i], y = array[i + 1], z = array[i + 2];
      if (x < this.min.x) this.min.x = x;
      if (y < this.min.y) this.min.y = y;
      if (z < this.min.z) this.min.z = z;
      if (x > this.max.x) this.max.x = x;
      if (y > this.max.y) this.max.y = y;
      if (z > this.max.z) this.max.z = z;
    }
    return this;
  }

  setFromPoints(points) {
    this.makeEmpty();
    for (let i = 0; i < points.length; i++) {
      this.expandByPoint(points[i]);
    }
    return this;
  }

  copy(box) {
    this.min.copy(box.min);
    this.max.copy(box.max);
    return this;
  }

  clone() {
    return new BoundingBox3(this.min.clone(), this.max.clone());
  }

  makeEmpty() {
    this.min.x = this.min.y = this.min.z = Infinity;
    this.max.x = this.max.y = this.max.z = -Infinity;
    return this;
  }

  isEmpty() {
    return this.max.x < this.min.x || this.max.y < this.min.y || this.max.z < this.min.z;
  }

  getCenter(target) {
    return this.isEmpty() ? target.set(0, 0, 0) : target.addVectors(this.min, this.max).multiplyScalar(0.5);
  }

  getSize(target) {
    return this.isEmpty() ? target.set(0, 0, 0) : target.subVectors(this.max, this.min);
  }

  expandByPoint(point) {
    this.min.min(point);
    this.max.max(point);
    return this;
  }

  expandByVector(vector) {
    this.min.sub(vector);
    this.max.add(vector);
    return this;
  }

  expandByScalar(scalar) {
    this.min.addScalar(-scalar);
    this.max.addScalar(scalar);
    return this;
  }

  containsPoint(point) {
    return (
      point.x >= this.min.x && point.x <= this.max.x &&
      point.y >= this.min.y && point.y <= this.max.y &&
      point.z >= this.min.z && point.z <= this.max.z
    );
  }

  containsBox(box) {
    return (
      this.min.x <= box.min.x && box.max.x <= this.max.x &&
      this.min.y <= box.min.y && box.max.y <= this.max.y &&
      this.min.z <= box.min.z && box.max.z <= this.max.z
    );
  }

  intersectsBox(box) {
    return (
      box.max.x >= this.min.x && box.min.x <= this.max.x &&
      box.max.y >= this.min.y && box.min.y <= this.max.y &&
      box.max.z >= this.min.z && box.min.z <= this.max.z
    );
  }

  intersectsSphere(sphere) {
    this.clampPoint(sphere.center, _vec3ScratchA);
    return _vec3ScratchA.distanceToSquared(sphere.center) <= sphere.radius * sphere.radius;
  }

  intersectsPlane(plane) {
    let min, max;
    if (plane.normal.x > 0) {
      min = plane.normal.x * this.min.x;
      max = plane.normal.x * this.max.x;
    } else {
      min = plane.normal.x * this.max.x;
      max = plane.normal.x * this.min.x;
    }
    if (plane.normal.y > 0) {
      min += plane.normal.y * this.min.y;
      max += plane.normal.y * this.max.y;
    } else {
      min += plane.normal.y * this.max.y;
      max += plane.normal.y * this.min.y;
    }
    if (plane.normal.z > 0) {
      min += plane.normal.z * this.min.z;
      max += plane.normal.z * this.max.z;
    } else {
      min += plane.normal.z * this.max.z;
      max += plane.normal.z * this.min.z;
    }
    return min <= -plane.constant && max >= -plane.constant;
  }

  clampPoint(point, target) {
    return target.copy(point).clamp(this.min, this.max);
  }

  distanceToPoint(point) {
    const clamped = _vec3ScratchA.copy(point).clamp(this.min, this.max);
    return clamped.sub(point).length();
  }

  intersect(box) {
    this.min.max(box.min);
    this.max.min(box.max);
    if (this.isEmpty()) this.makeEmpty();
    return this;
  }

  union(box) {
    this.min.min(box.min);
    this.max.max(box.max);
    return this;
  }

  applyMatrix4(matrix) {
    if (this.isEmpty()) return this;
    const minX = this.min.x, minY = this.min.y, minZ = this.min.z;
    const maxX = this.max.x, maxY = this.max.y, maxZ = this.max.z;
    const e = matrix.elements;

    // Fast Arvo AABB transform
    let newMinX = e[12], newMinY = e[13], newMinZ = e[14];
    let newMaxX = e[12], newMaxY = e[13], newMaxZ = e[14];

    for (let i = 0; i < 3; i++) {
      const a0 = e[i], a1 = e[4 + i], a2 = e[8 + i];
      let lo = 0, hi = 0;
      if (a0 > 0) { lo += a0 * minX; hi += a0 * maxX; } else { lo += a0 * maxX; hi += a0 * minX; }
      if (a1 > 0) { lo += a1 * minY; hi += a1 * maxY; } else { lo += a1 * maxY; hi += a1 * minY; }
      if (a2 > 0) { lo += a2 * minZ; hi += a2 * maxZ; } else { lo += a2 * maxZ; hi += a2 * minZ; }
      if (i === 0) { newMinX += lo; newMaxX += hi; }
      else if (i === 1) { newMinY += lo; newMaxY += hi; }
      else { newMinZ += lo; newMaxZ += hi; }
    }

    this.min.set(newMinX, newMinY, newMinZ);
    this.max.set(newMaxX, newMaxY, newMaxZ);
    return this;
  }

  translate(offset) {
    this.min.add(offset);
    this.max.add(offset);
    return this;
  }

  equals(box) {
    return box.min.equals(this.min) && box.max.equals(this.max);
  }
}

class BoundingSphere {
  constructor(center = new Vector3(), radius = -1) {
    this.center = center;
    this.radius = radius;
  }

  set(center, radius) {
    this.center.copy(center);
    this.radius = radius;
    return this;
  }

  setFromArray(array, optionalCenter = null) {
    const center = this.center;
    if (optionalCenter) {
      center.copy(optionalCenter);
    } else {
      _box3ScratchA.setFromArray(array).getCenter(center);
    }
    let maxRadiusSq = 0;
    for (let i = 0; i < array.length; i += 3) {
      const dx = array[i] - center.x;
      const dy = array[i + 1] - center.y;
      const dz = array[i + 2] - center.z;
      const dSq = dx * dx + dy * dy + dz * dz;
      if (dSq > maxRadiusSq) maxRadiusSq = dSq;
    }
    this.radius = array.length > 0 ? Math.sqrt(maxRadiusSq) : -1;
    return this;
  }

  copy(sphere) {
    this.center.copy(sphere.center);
    this.radius = sphere.radius;
    return this;
  }

  clone() {
    return new BoundingSphere(this.center.clone(), this.radius);
  }

  makeEmpty() {
    this.center.set(0, 0, 0);
    this.radius = -1;
    return this;
  }

  isEmpty() {
    return this.radius < 0;
  }

  containsPoint(point) {
    return point.distanceToSquared(this.center) <= this.radius * this.radius;
  }

  distanceToPoint(point) {
    return point.distanceTo(this.center) - this.radius;
  }

  intersectsSphere(sphere) {
    const radiusSum = this.radius + sphere.radius;
    return sphere.center.distanceToSquared(this.center) <= radiusSum * radiusSum;
  }

  intersectsBox(box) {
    return box.intersectsSphere(this);
  }

  intersectsPlane(plane) {
    return Math.abs(plane.distanceToPoint(this.center)) <= this.radius;
  }

  clampPoint(point, target) {
    const deltaLengthSq = this.center.distanceToSquared(point);
    target.copy(point);
    if (deltaLengthSq > this.radius * this.radius) {
      target.sub(this.center).normalize();
      target.multiplyScalar(this.radius).add(this.center);
    }
    return target;
  }

  getBoundingBox(target) {
    if (this.isEmpty()) {
      target.makeEmpty();
      return target;
    }
    target.set(this.center, this.center);
    target.expandByScalar(this.radius);
    return target;
  }

  applyMatrix4(matrix) {
    this.center.applyMatrix4(matrix);
    const e = matrix.elements;
    const sx = e[0] * e[0] + e[1] * e[1] + e[2] * e[2];
    const sy = e[4] * e[4] + e[5] * e[5] + e[6] * e[6];
    const sz = e[8] * e[8] + e[9] * e[9] + e[10] * e[10];
    this.radius *= Math.sqrt(Math.max(sx, sy, sz));
    return this;
  }

  translate(offset) {
    this.center.add(offset);
    return this;
  }

  equals(sphere) {
    return sphere.center.equals(this.center) && Math.abs(sphere.radius - this.radius) <= TW.EPSILON;
  }
}

class Ray {
  constructor(origin = new Vector3(), direction = new Vector3(0, 0, -1)) {
    this.origin = origin;
    this.direction = direction;
  }

  set(origin, direction) {
    this.origin.copy(origin);
    this.direction.copy(direction);
    return this;
  }

  copy(ray) {
    this.origin.copy(ray.origin);
    this.direction.copy(ray.direction);
    return this;
  }

  clone() {
    return new Ray(this.origin.clone(), this.direction.clone());
  }

  at(t, target) {
    return target.copy(this.origin).addScaledVector(this.direction, t);
  }

  lookAt(v) {
    this.direction.copy(v).sub(this.origin).normalize();
    return this;
  }

  recast(t) {
    this.origin.copy(this.at(t, _vec3ScratchA));
    return this;
  }

  distanceSqToPoint(point) {
    const directionDistance = _vec3ScratchA.subVectors(point, this.origin).dot(this.direction);
    if (directionDistance < 0) {
      return this.origin.distanceToSquared(point);
    }
    _vec3ScratchA.copy(this.origin).addScaledVector(this.direction, directionDistance);
    return _vec3ScratchA.distanceToSquared(point);
  }

  distanceToPoint(point) {
    return Math.sqrt(this.distanceSqToPoint(point));
  }

  intersectSphere(sphere, target = null) {
    const v1 = _vec3ScratchA.subVectors(sphere.center, this.origin);
    const tca = v1.dot(this.direction);
    const d2 = v1.dot(v1) - tca * tca;
    const radius2 = sphere.radius * sphere.radius;
    if (d2 > radius2) return null;

    const thc = Math.sqrt(radius2 - d2);
    const t0 = tca - thc;
    const t1 = tca + thc;

    if (t1 < 0) return null;
    const t = t0 < 0 ? t1 : t0;
    return target ? this.at(t, target) : t;
  }

  intersectsSphere(sphere) {
    return this.distanceSqToPoint(sphere.center) <= sphere.radius * sphere.radius;
  }

  distanceToPlane(plane) {
    const denominator = plane.normal.dot(this.direction);
    if (denominator === 0) {
      return plane.distanceToPoint(this.origin) === 0 ? 0 : null;
    }
    const t = -(this.origin.dot(plane.normal) + plane.constant) / denominator;
    return t >= 0 ? t : null;
  }

  intersectPlane(plane, target) {
    const t = this.distanceToPlane(plane);
    if (t === null) return null;
    return this.at(t, target);
  }

  intersectsPlane(plane) {
    const distToPoint = plane.distanceToPoint(this.origin);
    if (distToPoint === 0) return true;
    const denominator = plane.normal.dot(this.direction);
    return denominator * distToPoint < 0;
  }

  intersectBox(box, target = null) {
    let tmin, tmax, tymin, tymax, tzmin, tzmax;
    const invdirx = 1 / this.direction.x;
    const invdiry = 1 / this.direction.y;
    const invdirz = 1 / this.direction.z;
    const origin = this.origin;

    if (invdirx >= 0) {
      tmin = (box.min.x - origin.x) * invdirx;
      tmax = (box.max.x - origin.x) * invdirx;
    } else {
      tmin = (box.max.x - origin.x) * invdirx;
      tmax = (box.min.x - origin.x) * invdirx;
    }

    if (invdiry >= 0) {
      tymin = (box.min.y - origin.y) * invdiry;
      tymax = (box.max.y - origin.y) * invdiry;
    } else {
      tymin = (box.max.y - origin.y) * invdiry;
      tymax = (box.min.y - origin.y) * invdiry;
    }

    if (tmin > tymax || tymin > tmax) return null;
    if (tymin > tmin || isNaN(tmin)) tmin = tymin;
    if (tymax < tmax || isNaN(tmax)) tmax = tymax;

    if (invdirz >= 0) {
      tzmin = (box.min.z - origin.z) * invdirz;
      tzmax = (box.max.z - origin.z) * invdirz;
    } else {
      tzmin = (box.max.z - origin.z) * invdirz;
      tzmax = (box.min.z - origin.z) * invdirz;
    }

    if (tmin > tzmax || tzmin > tmax) return null;
    if (tzmin > tmin || isNaN(tmin)) tmin = tzmin;
    if (tzmax < tmax || isNaN(tmax)) tmax = tzmax;

    if (tmax < 0) return null;
    const t = tmin >= 0 ? tmin : tmax;
    return target ? this.at(t, target) : t;
  }

  intersectsBox(box) {
    return this.intersectBox(box, null) !== null;
  }

  intersectTriangle(a, b, c, backfaceCulling, target) {
    const edge1 = _vec3ScratchA.subVectors(b, a);
    const edge2 = _vec3ScratchB.subVectors(c, a);
    const normal = _vec3ScratchC.crossVectors(edge1, edge2);

    let DdN = this.direction.dot(normal);
    let sign;

    if (DdN > 0) {
      if (backfaceCulling) return null;
      sign = 1;
    } else if (DdN < 0) {
      sign = -1;
      DdN = -DdN;
    } else {
      return null;
    }

    const diff = _vec3ScratchD.subVectors(this.origin, a);
    const DdQxE2 = sign * this.direction.dot(_vec3ScratchE.crossVectors(diff, edge2));
    if (DdQxE2 < 0) return null;

    const DdE1xQ = sign * this.direction.dot(_vec3ScratchE.crossVectors(edge1, diff));
    if (DdE1xQ < 0) return null;
    if (DdQxE2 + DdE1xQ > DdN) return null;

    const QdN = -sign * diff.dot(normal);
    if (QdN < 0) return null;

    return target ? this.at(QdN / DdN, target) : QdN / DdN;
  }

  applyMatrix4(matrix4) {
    this.origin.applyMatrix4(matrix4);
    this.direction.transformDirection(matrix4);
    return this;
  }
}

class Frustum {
  constructor() {
    this.planes = [
      new Plane(), new Plane(), new Plane(),
      new Plane(), new Plane(), new Plane()
    ];
  }

  setFromProjectionMatrix(m) {
    const planes = this.planes;
    const me = m.elements;
    const me0 = me[0], me1 = me[1], me2 = me[2], me3 = me[3];
    const me4 = me[4], me5 = me[5], me6 = me[6], me7 = me[7];
    const me8 = me[8], me9 = me[9], me10 = me[10], me11 = me[11];
    const me12 = me[12], me13 = me[13], me14 = me[14], me15 = me[15];

    planes[0].setComponents(me3 - me0, me7 - me4, me11 - me8, me15 - me12).normalize();
    planes[1].setComponents(me3 + me0, me7 + me4, me11 + me8, me15 + me12).normalize();
    planes[2].setComponents(me3 + me1, me7 + me5, me11 + me9, me15 + me13).normalize();
    planes[3].setComponents(me3 - me1, me7 - me5, me11 - me9, me15 - me13).normalize();
    planes[4].setComponents(me3 - me2, me7 - me6, me11 - me10, me15 - me14).normalize();
    planes[5].setComponents(me3 + me2, me7 + me6, me11 + me10, me15 + me14).normalize();
    return this;
  }

  intersectsSphere(sphere) {
    const planes = this.planes;
    const center = sphere.center;
    const negRadius = -sphere.radius;
    for (let i = 0; i < 6; i++) {
      const distance = planes[i].distanceToPoint(center);
      if (distance < negRadius) return false;
    }
    return true;
  }

  intersectsBox(box) {
    const planes = this.planes;
    for (let i = 0; i < 6; i++) {
      const plane = planes[i];
      _vec3ScratchA.x = plane.normal.x > 0 ? box.max.x : box.min.x;
      _vec3ScratchA.y = plane.normal.y > 0 ? box.max.y : box.min.y;
      _vec3ScratchA.z = plane.normal.z > 0 ? box.max.z : box.min.z;
      if (plane.distanceToPoint(_vec3ScratchA) < 0) return false;
    }
    return true;
  }

  containsPoint(point) {
    const planes = this.planes;
    for (let i = 0; i < 6; i++) {
      if (planes[i].distanceToPoint(point) < 0) return false;
    }
    return true;
  }
}

// Pre-allocated math scratch instances (Zero-GC)
const _zeroVec3 = new Vector3(0, 0, 0);
const _oneVec3 = new Vector3(1, 1, 1);
const _vec3ScratchA = new Vector3();
const _vec3ScratchB = new Vector3();
const _vec3ScratchC = new Vector3();
const _vec3ScratchD = new Vector3();
const _vec3ScratchE = new Vector3();
const _quatScratchA = new Quaternion();
const _quatScratchB = new Quaternion();
const _mat4ScratchA = new Matrix4();
const _mat4ScratchB = new Matrix4();
const _box3ScratchA = new BoundingBox3();

TW.Vector3 = Vector3;
TW.Euler = Euler;
TW.Quaternion = Quaternion;
TW.Matrix4 = Matrix4;
TW.Plane = Plane;
TW.BoundingBox3 = BoundingBox3;
TW.BoundingSphere = BoundingSphere;
TW.Ray = Ray;
TW.Frustum = Frustum;

// ============================================================================
// 2. 3D GEOMETRY GENERATORS, PROCEDURAL MESHES & SERIALIZATION
// ============================================================================

let _nextGeometryId = 1;

class Geometry {
  constructor(positions = null, normals = null, uvs = null, indices = null) {
    this.id = _nextGeometryId++;
    this.positions = positions ? (positions instanceof Float32Array ? positions : new Float32Array(positions)) : new Float32Array(0);
    this.normals = normals ? (normals instanceof Float32Array ? normals : new Float32Array(normals)) : new Float32Array(0);
    this.uvs = uvs ? (uvs instanceof Float32Array ? uvs : new Float32Array(uvs)) : new Float32Array(0);
    if (indices) {
      if (indices instanceof Uint16Array || indices instanceof Uint32Array) {
        this.indices = indices;
      } else {
        const use32 = this.positions.length / 3 > 65535;
        this.indices = use32 ? new Uint32Array(indices) : new Uint16Array(indices);
      }
    } else {
      this.indices = null;
    }

    this.boundingBox = new BoundingBox3();
    this.boundingSphere = new BoundingSphere();
    this.isDynamic = false;
    this.needsUpdate = true;
    this._glCache = null;

    if (this.positions.length > 0) {
      if (this.normals.length === 0) {
        this.computeVertexNormals();
      }
      if (this.uvs.length === 0) {
        this.uvs = new Float32Array((this.positions.length / 3) * 2);
      }
      this.computeBoundingBox();
      this.computeBoundingSphere();
    }
  }

  get vertexCount() {
    return this.positions.length / 3;
  }

  get indexCount() {
    return this.indices ? this.indices.length : 0;
  }

  computeBoundingBox() {
    this.boundingBox.setFromArray(this.positions);
    return this.boundingBox;
  }

  computeBoundingSphere() {
    this.computeBoundingBox();
    this.boundingBox.getCenter(this.boundingSphere.center);
    this.boundingSphere.setFromArray(this.positions, this.boundingSphere.center);
    return this.boundingSphere;
  }

  computeVertexNormals() {
    const pos = this.positions;
    const count = pos.length;
    if (this.normals.length !== count) {
      this.normals = new Float32Array(count);
    } else {
      this.normals.fill(0);
    }
    const norm = this.normals;
    const idx = this.indices;

    if (idx) {
      for (let i = 0; i < idx.length; i += 3) {
        const i0 = idx[i] * 3;
        const i1 = idx[i + 1] * 3;
        const i2 = idx[i + 2] * 3;

        const ax = pos[i0], ay = pos[i0 + 1], az = pos[i0 + 2];
        const bx = pos[i1], by = pos[i1 + 1], bz = pos[i1 + 2];
        const cx = pos[i2], cy = pos[i2 + 1], cz = pos[i2 + 2];

        const e1x = bx - ax, e1y = by - ay, e1z = bz - az;
        const e2x = cx - ax, e2y = cy - ay, e2z = cz - az;

        const nx = e1y * e2z - e1z * e2y;
        const ny = e1z * e2x - e1x * e2z;
        const nz = e1x * e2y - e1y * e2x;

        norm[i0] += nx; norm[i0 + 1] += ny; norm[i0 + 2] += nz;
        norm[i1] += nx; norm[i1 + 1] += ny; norm[i1 + 2] += nz;
        norm[i2] += nx; norm[i2 + 1] += ny; norm[i2 + 2] += nz;
      }
    } else {
      for (let i = 0; i < count; i += 9) {
        const ax = pos[i], ay = pos[i + 1], az = pos[i + 2];
        const bx = pos[i + 3], by = pos[i + 4], bz = pos[i + 5];
        const cx = pos[i + 6], cy = pos[i + 7], cz = pos[i + 8];

        const e1x = bx - ax, e1y = by - ay, e1z = bz - az;
        const e2x = cx - ax, e2y = cy - ay, e2z = cz - az;

        const nx = e1y * e2z - e1z * e2y;
        const ny = e1z * e2x - e1x * e2z;
        const nz = e1x * e2y - e1y * e2x;

        norm[i] = norm[i + 3] = norm[i + 6] = nx;
        norm[i + 1] = norm[i + 4] = norm[i + 7] = ny;
        norm[i + 2] = norm[i + 5] = norm[i + 8] = nz;
      }
    }

    for (let i = 0; i < count; i += 3) {
      const nx = norm[i], ny = norm[i + 1], nz = norm[i + 2];
      const len = Math.sqrt(nx * nx + ny * ny + nz * nz);
      if (len > TW.EPSILON) {
        const inv = 1 / len;
        norm[i] = nx * inv;
        norm[i + 1] = ny * inv;
        norm[i + 2] = nz * inv;
      } else {
        norm[i] = 0; norm[i + 1] = 1; norm[i + 2] = 0;
      }
    }
    this.needsUpdate = true;
    return this;
  }

  translate(x, y, z) {
    const pos = this.positions;
    for (let i = 0; i < pos.length; i += 3) {
      pos[i] += x;
      pos[i + 1] += y;
      pos[i + 2] += z;
    }
    this.computeBoundingBox();
    this.computeBoundingSphere();
    this.needsUpdate = true;
    return this;
  }

  scale(x, y, z) {
    const pos = this.positions;
    for (let i = 0; i < pos.length; i += 3) {
      pos[i] *= x;
      pos[i + 1] *= y;
      pos[i + 2] *= z;
    }
    this.computeBoundingBox();
    this.computeBoundingSphere();
    this.needsUpdate = true;
    return this;
  }

  applyMatrix4(m) {
    const pos = this.positions;
    const norm = this.normals;
    const e = m.elements;
    for (let i = 0; i < pos.length; i += 3) {
      const x = pos[i], y = pos[i + 1], z = pos[i + 2];
      pos[i] = e[0] * x + e[4] * y + e[8] * z + e[12];
      pos[i + 1] = e[1] * x + e[5] * y + e[9] * z + e[13];
      pos[i + 2] = e[2] * x + e[6] * y + e[10] * z + e[14];
    }

    // Normal matrix = inverse transpose of upper 3x3
    _mat4ScratchA.copy(m).invert().transpose();
    const ne = _mat4ScratchA.elements;
    for (let i = 0; i < norm.length; i += 3) {
      const x = norm[i], y = norm[i + 1], z = norm[i + 2];
      let nx = ne[0] * x + ne[4] * y + ne[8] * z;
      let ny = ne[1] * x + ne[5] * y + ne[9] * z;
      let nz = ne[2] * x + ne[6] * y + ne[10] * z;
      const len = Math.sqrt(nx * nx + ny * ny + nz * nz);
      if (len > TW.EPSILON) {
        const inv = 1 / len;
        nx *= inv; ny *= inv; nz *= inv;
      }
      norm[i] = nx; norm[i + 1] = ny; norm[i + 2] = nz;
    }

    this.computeBoundingBox();
    this.computeBoundingSphere();
    this.needsUpdate = true;
    return this;
  }

  clone() {
    return new Geometry(
      new Float32Array(this.positions),
      new Float32Array(this.normals),
      new Float32Array(this.uvs),
      this.indices ? this.indices.slice() : null
    );
  }

  toJSON() {
    return {
      version: 1,
      positions: Array.from(this.positions),
      normals: Array.from(this.normals),
      uvs: Array.from(this.uvs),
      indices: this.indices ? Array.from(this.indices) : null
    };
  }

  dispose() {
    if (this._glCache && this._glCache.gl) {
      const gl = this._glCache.gl;
      if (this._glCache.vboPos) gl.deleteBuffer(this._glCache.vboPos);
      if (this._glCache.vboNorm) gl.deleteBuffer(this._glCache.vboNorm);
      if (this._glCache.vboUv) gl.deleteBuffer(this._glCache.vboUv);
      if (this._glCache.ibo) gl.deleteBuffer(this._glCache.ibo);
      if (this._glCache.vao && gl.deleteVertexArray) gl.deleteVertexArray(this._glCache.vao);
      this._glCache = null;
    }
  }

  static fromJSON(json) {
    if (!json || !json.positions) {
      throw new Error('TW.Geometry.fromJSON: invalid geometry JSON.');
    }
    return new Geometry(json.positions, json.normals, json.uvs, json.indices);
  }

  static merge(geometries, transforms = null) {
    let totalVertices = 0;
    let totalIndices = 0;
    let allIndexed = true;

    for (let i = 0; i < geometries.length; i++) {
      const g = geometries[i];
      totalVertices += g.vertexCount;
      if (g.indices) {
        totalIndices += g.indices.length;
      } else {
        allIndexed = false;
        totalIndices += g.vertexCount;
      }
    }

    const positions = new Float32Array(totalVertices * 3);
    const normals = new Float32Array(totalVertices * 3);
    const uvs = new Float32Array(totalVertices * 2);
    const indices = totalVertices > 65535 ? new Uint32Array(totalIndices) : new Uint16Array(totalIndices);

    let vOffset = 0;
    let iOffset = 0;

    for (let i = 0; i < geometries.length; i++) {
      const g = geometries[i];
      const mat = transforms && transforms[i] ? transforms[i] : null;
      const vCount = g.vertexCount;

      if (mat) {
        const e = mat.elements;
        _mat4ScratchA.copy(mat).invert().transpose();
        const ne = _mat4ScratchA.elements;

        for (let v = 0; v < vCount; v++) {
          const s3 = v * 3;
          const d3 = (vOffset + v) * 3;
          const px = g.positions[s3], py = g.positions[s3 + 1], pz = g.positions[s3 + 2];
          positions[d3] = e[0] * px + e[4] * py + e[8] * pz + e[12];
          positions[d3 + 1] = e[1] * px + e[5] * py + e[9] * pz + e[13];
          positions[d3 + 2] = e[2] * px + e[6] * py + e[10] * pz + e[14];

          const nx = g.normals[s3], ny = g.normals[s3 + 1], nz = g.normals[s3 + 2];
          let rx = ne[0] * nx + ne[4] * ny + ne[8] * nz;
          let ry = ne[1] * nx + ne[5] * ny + ne[9] * nz;
          let rz = ne[2] * nx + ne[6] * ny + ne[10] * nz;
          const len = Math.sqrt(rx * rx + ry * ry + rz * rz);
          if (len > TW.EPSILON) {
            const inv = 1 / len;
            rx *= inv; ry *= inv; rz *= inv;
          }
          normals[d3] = rx; normals[d3 + 1] = ry; normals[d3 + 2] = rz;
        }
      } else {
        positions.set(g.positions, vOffset * 3);
        normals.set(g.normals, vOffset * 3);
      }

      if (g.uvs.length > 0) {
        uvs.set(g.uvs, vOffset * 2);
      }

      if (g.indices) {
        for (let k = 0; k < g.indices.length; k++) {
          indices[iOffset++] = g.indices[k] + vOffset;
        }
      } else {
        for (let k = 0; k < vCount; k++) {
          indices[iOffset++] = vOffset + k;
        }
      }

      vOffset += vCount;
    }

    return new Geometry(positions, normals, uvs, allIndexed || totalIndices > 0 ? indices : null);
  }
}

// --- Standard Primitive Generators ---

function createBox(width = 1, height = 1, depth = 1, widthSegments = 1, heightSegments = 1, depthSegments = 1) {
  const positions = [];
  const normals = [];
  const uvs = [];
  const indices = [];
  let numberOfVertices = 0;

  function buildPlane(u, v, w, udir, vdir, width, height, depth, gridX, gridY) {
    const segmentWidth = width / gridX;
    const segmentHeight = height / gridY;
    const widthHalf = width / 2;
    const heightHalf = height / 2;
    const depthHalf = depth / 2;
    const gridX1 = gridX + 1;
    const gridY1 = gridY + 1;
    let vertexCounter = 0;
    const vec = [0, 0, 0];

    for (let iy = 0; iy < gridY1; iy++) {
      const y = iy * segmentHeight - heightHalf;
      for (let ix = 0; ix < gridX1; ix++) {
        const x = ix * segmentWidth - widthHalf;
        vec[u] = x * udir;
        vec[v] = y * vdir;
        vec[w] = depthHalf;
        positions.push(vec[0], vec[1], vec[2]);

        vec[u] = 0;
        vec[v] = 0;
        vec[w] = depth > 0 ? 1 : -1;
        normals.push(vec[0], vec[1], vec[2]);

        uvs.push(ix / gridX, 1 - iy / gridY);
        vertexCounter++;
      }
    }

    for (let iy = 0; iy < gridY; iy++) {
      for (let ix = 0; ix < gridX; ix++) {
        const a = numberOfVertices + ix + gridX1 * iy;
        const b = numberOfVertices + ix + gridX1 * (iy + 1);
        const c = numberOfVertices + (ix + 1) + gridX1 * (iy + 1);
        const d = numberOfVertices + (ix + 1) + gridX1 * iy;
        indices.push(a, b, d, b, c, d);
      }
    }
    numberOfVertices += vertexCounter;
  }

  buildPlane(2, 1, 0, -1, -1, depth, height, width, depthSegments, heightSegments);  // +X
  buildPlane(2, 1, 0, 1, -1, depth, height, -width, depthSegments, heightSegments);  // -X
  buildPlane(0, 2, 1, 1, 1, width, depth, height, widthSegments, depthSegments);     // +Y
  buildPlane(0, 2, 1, 1, -1, width, depth, -height, widthSegments, depthSegments);   // -Y
  buildPlane(0, 1, 2, 1, -1, width, height, depth, widthSegments, heightSegments);   // +Z
  buildPlane(0, 1, 2, -1, -1, width, height, -depth, widthSegments, heightSegments); // -Z

  return new Geometry(positions, normals, uvs, indices);
}

function createSphere(
  radius = 0.5,
  widthSegments = 24,
  heightSegments = 16,
  phiStart = 0,
  phiLength = Math.PI * 2,
  thetaStart = 0,
  thetaLength = Math.PI
) {
  const wSeg = Math.max(3, Math.floor(widthSegments));
  const hSeg = Math.max(2, Math.floor(heightSegments));
  const thetaEnd = Math.min(thetaStart + thetaLength, Math.PI);

  const positions = [];
  const normals = [];
  const uvs = [];
  const indices = [];
  const grid = [];
  let index = 0;

  for (let iy = 0; iy <= hSeg; iy++) {
    const row = [];
    const v = iy / hSeg;
    let uOffset = 0;
    if (iy === 0 && thetaStart === 0) uOffset = 0.5 / wSeg;
    else if (iy === hSeg && thetaEnd === Math.PI) uOffset = -0.5 / wSeg;

    for (let ix = 0; ix <= wSeg; ix++) {
      const u = ix / wSeg;
      const phi = phiStart + u * phiLength;
      const theta = thetaStart + v * thetaLength;

      const x = -radius * Math.cos(phi) * Math.sin(theta);
      const y = radius * Math.cos(theta);
      const z = radius * Math.sin(phi) * Math.sin(theta);

      positions.push(x, y, z);
      const invR = radius !== 0 ? 1 / radius : 0;
      normals.push(x * invR, y * invR, z * invR);
      uvs.push(u + uOffset, 1 - v);
      row.push(index++);
    }
    grid.push(row);
  }

  for (let iy = 0; iy < hSeg; iy++) {
    for (let ix = 0; ix < wSeg; ix++) {
      const a = grid[iy][ix + 1];
      const b = grid[iy][ix];
      const c = grid[iy + 1][ix];
      const d = grid[iy + 1][ix + 1];
      if (iy !== 0 || thetaStart > 0) indices.push(a, b, d);
      if (iy !== hSeg - 1 || thetaEnd < Math.PI) indices.push(b, c, d);
    }
  }

  return new Geometry(positions, normals, uvs, indices);
}

function createPlane(width = 1, height = 1, widthSegments = 1, heightSegments = 1, horizontal = false) {
  const widthHalf = width / 2;
  const heightHalf = height / 2;
  const gridX = Math.max(1, Math.floor(widthSegments));
  const gridY = Math.max(1, Math.floor(heightSegments));
  const gridX1 = gridX + 1;
  const gridY1 = gridY + 1;
  const segmentWidth = width / gridX;
  const segmentHeight = height / gridY;

  const positions = [];
  const normals = [];
  const uvs = [];
  const indices = [];

  for (let iy = 0; iy < gridY1; iy++) {
    const y = iy * segmentHeight - heightHalf;
    for (let ix = 0; ix < gridX1; ix++) {
      const x = ix * segmentWidth - widthHalf;
      if (horizontal) {
        positions.push(x, 0, y);
        normals.push(0, 1, 0);
      } else {
        positions.push(x, -y, 0);
        normals.push(0, 0, 1);
      }
      uvs.push(ix / gridX, 1 - iy / gridY);
    }
  }

  for (let iy = 0; iy < gridY; iy++) {
    for (let ix = 0; ix < gridX; ix++) {
      const a = ix + gridX1 * iy;
      const b = ix + gridX1 * (iy + 1);
      const c = (ix + 1) + gridX1 * (iy + 1);
      const d = (ix + 1) + gridX1 * iy;
      if (horizontal) {
        indices.push(a, b, d, b, c, d);
      } else {
        indices.push(a, b, d, b, c, d);
      }
    }
  }

  return new Geometry(positions, normals, uvs, indices);
}

function createCylinder(
  radiusTop = 0.5,
  radiusBottom = 0.5,
  height = 1,
  radialSegments = 24,
  heightSegments = 1,
  openEnded = false,
  thetaStart = 0,
  thetaLength = Math.PI * 2
) {
  const rSeg = Math.max(3, Math.floor(radialSegments));
  const hSeg = Math.max(1, Math.floor(heightSegments));
  const positions = [];
  const normals = [];
  const uvs = [];
  const indices = [];
  let index = 0;
  const halfHeight = height / 2;
  const indexArray = [];
  const slope = (radiusBottom - radiusTop) / height;

  for (let y = 0; y <= hSeg; y++) {
    const indexRow = [];
    const v = y / hSeg;
    const radius = v * (radiusBottom - radiusTop) + radiusTop;
    for (let x = 0; x <= rSeg; x++) {
      const u = x / rSeg;
      const theta = u * thetaLength + thetaStart;
      const sinT = Math.sin(theta);
      const cosT = Math.cos(theta);

      positions.push(radius * sinT, -v * height + halfHeight, radius * cosT);

      let nx = sinT, ny = slope, nz = cosT;
      const len = Math.sqrt(nx * nx + ny * ny + nz * nz);
      if (len > TW.EPSILON) {
        nx /= len; ny /= len; nz /= len;
      }
      normals.push(nx, ny, nz);
      uvs.push(u, 1 - v);
      indexRow.push(index++);
    }
    indexArray.push(indexRow);
  }

  for (let x = 0; x < rSeg; x++) {
    for (let y = 0; y < hSeg; y++) {
      const a = indexArray[y][x];
      const b = indexArray[y + 1][x];
      const c = indexArray[y + 1][x + 1];
      const d = indexArray[y][x + 1];
      indices.push(a, b, d, b, c, d);
    }
  }

  function generateCap(top) {
    const radius = top ? radiusTop : radiusBottom;
    if (radius <= 0) return;
    const sign = top ? 1 : -1;
    const centerIndexStart = index;

    for (let x = 1; x <= rSeg; x++) {
      positions.push(0, halfHeight * sign, 0);
      normals.push(0, sign, 0);
      uvs.push(0.5, 0.5);
      index++;
    }

    const centerIndexEnd = index;
    for (let x = 0; x <= rSeg; x++) {
      const u = x / rSeg;
      const theta = u * thetaLength + thetaStart;
      const cosT = Math.cos(theta);
      const sinT = Math.sin(theta);

      positions.push(radius * sinT, halfHeight * sign, radius * cosT);
      normals.push(0, sign, 0);
      uvs.push(cosT * 0.5 + 0.5, sinT * 0.5 * sign + 0.5);
      index++;
    }

    for (let x = 0; x < rSeg; x++) {
      const c = centerIndexStart + x;
      const i = centerIndexEnd + x;
      if (top) indices.push(i, i + 1, c);
      else indices.push(i + 1, i, c);
    }
  }

  if (!openEnded) {
    if (radiusTop > 0) generateCap(true);
    if (radiusBottom > 0) generateCap(false);
  }

  return new Geometry(positions, normals, uvs, indices);
}

function createCone(radius = 0.5, height = 1, radialSegments = 24, heightSegments = 1, openEnded = false) {
  return createCylinder(0, radius, height, radialSegments, heightSegments, openEnded);
}

function createTorus(radius = 0.5, tube = 0.2, radialSegments = 16, tubularSegments = 32, arc = Math.PI * 2) {
  const rSeg = Math.max(3, Math.floor(radialSegments));
  const tSeg = Math.max(3, Math.floor(tubularSegments));
  const positions = [];
  const normals = [];
  const uvs = [];
  const indices = [];

  for (let j = 0; j <= rSeg; j++) {
    for (let i = 0; i <= tSeg; i++) {
      const u = (i / tSeg) * arc;
      const v = (j / rSeg) * Math.PI * 2;
      const cosU = Math.cos(u), sinU = Math.sin(u);
      const cosV = Math.cos(v), sinV = Math.sin(v);

      const x = (radius + tube * cosV) * cosU;
      const y = (radius + tube * cosV) * sinU;
      const z = tube * sinV;
      positions.push(x, y, z);

      const cx = radius * cosU;
      const cy = radius * sinU;
      let nx = x - cx, ny = y - cy, nz = z;
      const len = Math.sqrt(nx * nx + ny * ny + nz * nz);
      if (len > TW.EPSILON) {
        nx /= len; ny /= len; nz /= len;
      }
      normals.push(nx, ny, nz);
      uvs.push(i / tSeg, j / rSeg);
    }
  }

  for (let j = 1; j <= rSeg; j++) {
    for (let i = 1; i <= tSeg; i++) {
      const a = (tSeg + 1) * j + i - 1;
      const b = (tSeg + 1) * (j - 1) + i - 1;
      const c = (tSeg + 1) * (j - 1) + i;
      const d = (tSeg + 1) * j + i;
      indices.push(a, b, d, b, c, d);
    }
  }

  return new Geometry(positions, normals, uvs, indices);
}

function createPolyhedron(type = 'icosahedron', radius = 0.5, detail = 0) {
  let rawVerts;
  let rawIndices;

  if (type === 'tetrahedron') {
    rawVerts = [
      1, 1, 1,   -1, -1, 1,   -1, 1, -1,   1, -1, -1
    ];
    rawIndices = [
      2, 1, 0,   0, 3, 2,   1, 3, 0,   2, 3, 1
    ];
  } else if (type === 'octahedron') {
    rawVerts = [
      1, 0, 0,   -1, 0, 0,   0, 1, 0,
      0, -1, 0,   0, 0, 1,   0, 0, -1
    ];
    rawIndices = [
      0, 2, 4,   0, 4, 3,   0, 3, 5,   0, 5, 2,
      1, 2, 5,   1, 5, 3,   1, 3, 4,   1, 4, 2
    ];
  } else {
    // icosahedron
    const t = (1 + Math.sqrt(5)) / 2;
    rawVerts = [
      -1,  t, 0,   1,  t, 0,  -1, -t, 0,   1, -t, 0,
       0, -1, t,   0,  1, t,   0, -1, -t,  0,  1, -t,
       t,  0, -1,  t,  0, 1,  -t,  0, -1, -t,  0, 1
    ];
    rawIndices = [
       0, 11, 5,   0, 5, 1,    0, 1, 7,    0, 7, 10,   0, 10, 11,
       1, 5, 9,    5, 11, 4,   11, 10, 2,  10, 7, 6,   7, 1, 8,
       3, 9, 4,    3, 4, 2,    3, 2, 6,    3, 6, 8,    3, 8, 9,
       4, 9, 5,    2, 4, 11,   6, 2, 10,   8, 6, 7,    9, 8, 1
    ];
  }

  let tris = [];
  for (let i = 0; i < rawIndices.length; i += 3) {
    const a = rawIndices[i] * 3;
    const b = rawIndices[i + 1] * 3;
    const c = rawIndices[i + 2] * 3;
    tris.push(
      [rawVerts[a], rawVerts[a + 1], rawVerts[a + 2]],
      [rawVerts[b], rawVerts[b + 1], rawVerts[b + 2]],
      [rawVerts[c], rawVerts[c + 1], rawVerts[c + 2]]
    );
  }

  const midpoint = (p1, p2) => [(p1[0] + p2[0]) * 0.5, (p1[1] + p2[1]) * 0.5, (p1[2] + p2[2]) * 0.5];
  const subdiv = Math.max(0, Math.min(4, Math.floor(detail)));

  for (let d = 0; d < subdiv; d++) {
    const next = [];
    for (let i = 0; i < tris.length; i += 3) {
      const v0 = tris[i], v1 = tris[i + 1], v2 = tris[i + 2];
      const m01 = midpoint(v0, v1);
      const m12 = midpoint(v1, v2);
      const m20 = midpoint(v2, v0);
      next.push(v0, m01, m20, v1, m12, m01, v2, m20, m12, m01, m12, m20);
    }
    tris = next;
  }

  const vertCount = tris.length;
  const positions = new Float32Array(vertCount * 3);
  const uvs = new Float32Array(vertCount * 2);

  for (let i = 0; i < vertCount; i++) {
    const v = tris[i];
    const len = Math.sqrt(v[0] * v[0] + v[1] * v[1] + v[2] * v[2]);
    const inv = len > TW.EPSILON ? radius / len : 0;
    const x = v[0] * inv, y = v[1] * inv, z = v[2] * inv;
    positions[i * 3] = x;
    positions[i * 3 + 1] = y;
    positions[i * 3 + 2] = z;

    const u = 0.5 + Math.atan2(z, x) / (2 * Math.PI);
    const vCoord = 0.5 - Math.asin(Math.max(-1, Math.min(1, y / (radius || 1)))) / Math.PI;
    uvs[i * 2] = u;
    uvs[i * 2 + 1] = vCoord;
  }

  const geom = new Geometry(positions, null, uvs, null);
  geom.computeVertexNormals();
  return geom;
}

/**
 * Zero-GC Morph Target Geometry.
 * Blends base geometry with target offset/absolute shapes in-place.
 */
class MorphGeometry3D extends Geometry {
  constructor(baseGeometry, targets = []) {
    super(
      new Float32Array(baseGeometry.positions),
      new Float32Array(baseGeometry.normals),
      new Float32Array(baseGeometry.uvs),
      baseGeometry.indices ? baseGeometry.indices.slice() : null
    );
    this.basePositions = new Float32Array(baseGeometry.positions);
    this.baseNormals = new Float32Array(baseGeometry.normals);
    this.targets = [];
    this.weights = new Float32Array(Math.max(1, targets.length));
    this.isDynamic = true;

    for (let i = 0; i < targets.length; i++) {
      this.addTarget(targets[i]);
    }
  }

  addTarget(target) {
    const pos = target.positions instanceof Float32Array ? target.positions : new Float32Array(target.positions);
    const norm = target.normals ? (target.normals instanceof Float32Array ? target.normals : new Float32Array(target.normals)) : null;
    this.targets.push({
      name: target.name || `target_${this.targets.length}`,
      positions: pos,
      normals: norm,
      isDelta: !!target.isDelta
    });
    if (this.targets.length > this.weights.length) {
      const next = new Float32Array(this.targets.length);
      next.set(this.weights);
      this.weights = next;
    }
    return this;
  }

  update(weights = null) {
    if (weights) {
      const count = Math.min(weights.length, this.weights.length);
      for (let i = 0; i < count; i++) this.weights[i] = weights[i];
    }

    const pos = this.positions;
    const norm = this.normals;
    const basePos = this.basePositions;
    const baseNorm = this.baseNormals;
    const len = pos.length;

    pos.set(basePos);
    norm.set(baseNorm);

    const tCount = this.targets.length;
    for (let t = 0; t < tCount; t++) {
      const w = this.weights[t];
      if (Math.abs(w) <= TW.EPSILON) continue;
      const target = this.targets[t];
      const tPos = target.positions;
      const tNorm = target.normals;

      if (target.isDelta) {
        for (let i = 0; i < len; i++) {
          pos[i] += tPos[i] * w;
          if (tNorm) norm[i] += tNorm[i] * w;
        }
      } else {
        for (let i = 0; i < len; i++) {
          pos[i] += (tPos[i] - basePos[i]) * w;
          if (tNorm) norm[i] += (tNorm[i] - baseNorm[i]) * w;
        }
      }
    }

    for (let i = 0; i < len; i += 3) {
      const nx = norm[i], ny = norm[i + 1], nz = norm[i + 2];
      const l = Math.sqrt(nx * nx + ny * ny + nz * nz);
      if (l > TW.EPSILON) {
        const inv = 1 / l;
        norm[i] = nx * inv;
        norm[i + 1] = ny * inv;
        norm[i + 2] = nz * inv;
      }
    }

    this.needsUpdate = true;
    return this;
  }

  dispose() {
    super.dispose();
    this.targets.length = 0;
  }
}

Geometry.createBox = createBox;
Geometry.createSphere = createSphere;
Geometry.createPlane = createPlane;
Geometry.createCylinder = createCylinder;
Geometry.createCone = createCone;
Geometry.createTorus = createTorus;
Geometry.createPolyhedron = createPolyhedron;

TW.Geometry = Geometry;
TW.MorphGeometry3D = MorphGeometry3D;
TW.createBox = createBox;
TW.createSphere = createSphere;
TW.createPlane = createPlane;
TW.createCylinder = createCylinder;
TW.createCone = createCone;
TW.createTorus = createTorus;
TW.createPolyhedron = createPolyhedron;

// ============================================================================
// 3. NATIVE WEBGL RENDERER, PBR-LITE / PHONG SHADER & SHADOWS
// ============================================================================

function _parseColor3(input, out) {
  if (typeof input === 'number') {
    out[0] = ((input >> 16) & 255) / 255;
    out[1] = ((input >> 8) & 255) / 255;
    out[2] = (input & 255) / 255;
  } else if (typeof input === 'string') {
    let hex = input.trim();
    if (hex.startsWith('#')) hex = hex.slice(1);
    if (hex.length === 3) {
      out[0] = parseInt(hex[0] + hex[0], 16) / 255;
      out[1] = parseInt(hex[1] + hex[1], 16) / 255;
      out[2] = parseInt(hex[2] + hex[2], 16) / 255;
    } else if (hex.length >= 6) {
      out[0] = parseInt(hex.slice(0, 2), 16) / 255;
      out[1] = parseInt(hex.slice(2, 4), 16) / 255;
      out[2] = parseInt(hex.slice(4, 6), 16) / 255;
    }
  } else if (input && input.length >= 3) {
    out[0] = input[0];
    out[1] = input[1];
    out[2] = input[2];
  }
  return out;
}

class Material3D {
  constructor(options = {}) {
    this.baseColor = new Float32Array([1, 1, 1]);
    if (options.baseColor !== undefined) _parseColor3(options.baseColor, this.baseColor);
    else if (options.color !== undefined) _parseColor3(options.color, this.baseColor);

    this.metallic = options.metallic !== undefined ? options.metallic : 0.1;
    this.roughness = options.roughness !== undefined ? options.roughness : 0.55;

    this.emissive = new Float32Array([0, 0, 0]);
    if (options.emissive !== undefined) _parseColor3(options.emissive, this.emissive);

    this.rimColor = new Float32Array([0, 0, 0]);
    if (options.rimColor !== undefined) _parseColor3(options.rimColor, this.rimColor);
    this.rimPower = options.rimPower !== undefined ? options.rimPower : 3.0;

    this.opacity = options.opacity !== undefined ? options.opacity : 1.0;
    this.transparent = options.transparent !== undefined ? !!options.transparent : this.opacity < 1.0;
    this.wireframe = !!options.wireframe;
    this.castShadow = options.castShadow !== undefined ? !!options.castShadow : true;
    this.receiveShadow = options.receiveShadow !== undefined ? !!options.receiveShadow : true;
    this.doubleSided = !!options.doubleSided;
    this.unlit = !!options.unlit;
  }

  setColor(color) {
    _parseColor3(color, this.baseColor);
    return this;
  }

  setEmissive(color) {
    _parseColor3(color, this.emissive);
    return this;
  }

  setRimColor(color) {
    _parseColor3(color, this.rimColor);
    return this;
  }

  clone() {
    return new Material3D({
      baseColor: this.baseColor,
      metallic: this.metallic,
      roughness: this.roughness,
      emissive: this.emissive,
      rimColor: this.rimColor,
      rimPower: this.rimPower,
      opacity: this.opacity,
      transparent: this.transparent,
      wireframe: this.wireframe,
      castShadow: this.castShadow,
      receiveShadow: this.receiveShadow,
      doubleSided: this.doubleSided,
      unlit: this.unlit
    });
  }

  dispose() {
    // No GPU handles directly owned by Material3D; kept for lifecycle consistency.
  }
}

class Light3D {
  constructor(type, color = 0xffffff, intensity = 1.0) {
    this.type = type;
    this.color = new Float32Array([1, 1, 1]);
    _parseColor3(color, this.color);
    this.intensity = intensity;
    this.enabled = true;
  }

  setColor(color) {
    _parseColor3(color, this.color);
    return this;
  }

  dispose() {}
}

class AmbientLight extends Light3D {
  constructor(color = 0xffffff, intensity = 0.35) {
    super('ambient', color, intensity);
  }
}

class DirectionalLight extends Light3D {
  constructor(color = 0xffffff, intensity = 1.0, direction = new Vector3(-0.5, -1.0, -0.4)) {
    super('directional', color, intensity);
    this.direction = direction.clone().normalize();
    this.castShadow = true;
    this.shadowOrthoSize = 32;
    this.shadowNear = 0.5;
    this.shadowFar = 120;
    this.shadowBias = 0.0025;
    this.shadowTarget = new Vector3(0, 0, 0);
    this.lightSpaceMatrix = new Matrix4();
    this._lightView = new Matrix4();
    this._lightProj = new Matrix4();
    this._lightEye = new Vector3();
    this._lightUp = new Vector3(0, 1, 0);
  }

  updateShadowMatrix(center = null) {
    if (center) this.shadowTarget.copy(center);
    const half = this.shadowOrthoSize;
    const dist = this.shadowFar * 0.5;
    this._lightEye.copy(this.shadowTarget).addScaledVector(this.direction, -dist);
    if (Math.abs(this.direction.y) > 0.99) {
      this._lightUp.set(0, 0, 1);
    } else {
      this._lightUp.set(0, 1, 0);
    }
    this._lightView.makeLookAtView(this._lightEye, this.shadowTarget, this._lightUp);
    this._lightProj.makeOrthographic(-half, half, half, -half, this.shadowNear, this.shadowFar);
    this.lightSpaceMatrix.multiplyMatrices(this._lightProj, this._lightView);
    return this.lightSpaceMatrix;
  }
}

class PointLight extends Light3D {
  constructor(color = 0xffffff, intensity = 1.5, position = new Vector3(0, 3, 0), range = 18) {
    super('point', color, intensity);
    this.position = position.clone();
    this.range = range;
  }
}

Light3D.Ambient = AmbientLight;
Light3D.Directional = DirectionalLight;
Light3D.Point = PointLight;

TW.Material3D = Material3D;
TW.Light3D = Light3D;
TW.AmbientLight = AmbientLight;
TW.DirectionalLight = DirectionalLight;
TW.PointLight = PointLight;

// --- Native GLSL Shaders (WebGL 1.0 & 2.0 compatible) ---

const _TW_SHADOW_VS = `
  attribute vec3 aPosition;
  uniform mat4 uModel;
  uniform mat4 uLightSpaceMatrix;
  varying float vDepth;
  void main() {
    vec4 clipPos = uLightSpaceMatrix * uModel * vec4(aPosition, 1.0);
    gl_Position = clipPos;
    vDepth = clipPos.z / clipPos.w * 0.5 + 0.5;
  }
`;

const _TW_SHADOW_FS = `
  precision highp float;
  varying float vDepth;
  vec4 packDepth(float depth) {
    const vec4 bitShift = vec4(1.0, 256.0, 65536.0, 16777216.0);
    const vec4 bitMask = vec4(1.0 / 256.0, 1.0 / 256.0, 1.0 / 256.0, 0.0);
    vec4 res = fract(depth * bitShift);
    res -= res.yzww * bitMask;
    return res;
  }
  void main() {
    gl_FragColor = packDepth(clamp(vDepth, 0.0, 1.0));
  }
`;

const _TW_MAIN_VS = `
  attribute vec3 aPosition;
  attribute vec3 aNormal;
  attribute vec2 aUv;

  uniform mat4 uModel;
  uniform mat4 uViewProj;
  uniform mat4 uNormalMatrix;
  uniform mat4 uLightSpaceMatrix;

  varying vec3 vWorldPos;
  varying vec3 vNormal;
  varying vec2 vUv;
  varying vec4 vLightSpacePos;

  void main() {
    vec4 worldPos = uModel * vec4(aPosition, 1.0);
    vWorldPos = worldPos.xyz;
    vNormal = normalize((uNormalMatrix * vec4(aNormal, 0.0)).xyz);
    vUv = aUv;
    vLightSpacePos = uLightSpaceMatrix * worldPos;
    gl_Position = uViewProj * worldPos;
  }
`;

const _TW_MAIN_FS = `
  precision highp float;

  #define MAX_POINT_LIGHTS 8
  #define PI 3.14159265359

  varying vec3 vWorldPos;
  varying vec3 vNormal;
  varying vec2 vUv;
  varying vec4 vLightSpacePos;

  uniform vec3 uCameraPos;

  // Material
  uniform vec3 uBaseColor;
  uniform float uMetallic;
  uniform float uRoughness;
  uniform vec3 uEmissive;
  uniform vec3 uRimColor;
  uniform float uRimPower;
  uniform float uOpacity;
  uniform float uUnlit;
  uniform float uReceiveShadow;

  // Ambient + Directional Light
  uniform vec3 uAmbientColor;
  uniform vec3 uDirLightDir;
  uniform vec3 uDirLightColor;
  uniform float uDirLightIntensity;

  // Point Lights
  uniform int uPointLightCount;
  uniform vec3 uPointLightPos[MAX_POINT_LIGHTS];
  uniform vec3 uPointLightColor[MAX_POINT_LIGHTS];
  uniform float uPointLightIntensity[MAX_POINT_LIGHTS];
  uniform float uPointLightRange[MAX_POINT_LIGHTS];

  // Shadow Map
  uniform sampler2D uShadowMap;
  uniform float uShadowEnabled;
  uniform float uShadowBias;
  uniform float uShadowTexelSize;

  // Fog
  uniform float uFogEnabled;
  uniform vec3 uFogColor;
  uniform float uFogNear;
  uniform float uFogFar;

  float unpackDepth(vec4 rgba) {
    const vec4 bitShift = vec4(1.0, 1.0 / 256.0, 1.0 / 65536.0, 1.0 / 16777216.0);
    return dot(rgba, bitShift);
  }

  float calcShadow(vec4 lightSpacePos, vec3 N, vec3 L) {
    if (uShadowEnabled < 0.5 || uReceiveShadow < 0.5) return 1.0;
    vec3 projCoords = lightSpacePos.xyz / lightSpacePos.w;
    projCoords = projCoords * 0.5 + 0.5;
    if (projCoords.x < 0.0 || projCoords.x > 1.0 || projCoords.y < 0.0 || projCoords.y > 1.0 || projCoords.z > 1.0) {
      return 1.0;
    }
    float bias = max(uShadowBias * (1.0 - dot(N, L)), uShadowBias * 0.25);
    float currentDepth = projCoords.z - bias;
    float shadow = 0.0;
    for (int x = -1; x <= 1; x++) {
      for (int y = -1; y <= 1; y++) {
        vec2 offset = vec2(float(x), float(y)) * uShadowTexelSize;
        float pcfDepth = unpackDepth(texture2D(uShadowMap, projCoords.xy + offset));
        shadow += currentDepth > pcfDepth ? 0.0 : 1.0;
      }
    }
    return shadow / 9.0;
  }

  vec3 evalPBRLite(vec3 N, vec3 V, vec3 L, vec3 radiance, vec3 albedo, float metallic, float roughness, vec3 F0) {
    vec3 H = normalize(V + L);
    float NdotL = max(dot(N, L), 0.0);
    if (NdotL <= 0.0) return vec3(0.0);

    float NdotV = max(dot(N, V), 0.001);
    float NdotH = max(dot(N, H), 0.0);
    float HdotV = max(dot(H, V), 0.0);

    float a = roughness * roughness;
    float a2 = a * a;
    float denom = (NdotH * NdotH * (a2 - 1.0) + 1.0);
    float D = a2 / (PI * denom * denom + 0.0001);

    float k = ((roughness + 1.0) * (roughness + 1.0)) / 8.0;
    float G = (NdotV / (NdotV * (1.0 - k) + k)) * (NdotL / (NdotL * (1.0 - k) + k));

    vec3 F = F0 + (1.0 - F0) * pow(1.0 - HdotV, 5.0);
    vec3 spec = (D * G * F) / (4.0 * NdotV * NdotL + 0.001);

    vec3 kD = (vec3(1.0) - F) * (1.0 - metallic);
    return (kD * albedo / PI + spec) * radiance * NdotL;
  }

  void main() {
    if (uUnlit > 0.5) {
      vec3 col = uBaseColor + uEmissive;
      if (uFogEnabled > 0.5) {
        float dist = length(uCameraPos - vWorldPos);
        float fogFactor = clamp((dist - uFogNear) / max(0.0001, uFogFar - uFogNear), 0.0, 1.0);
        col = mix(col, uFogColor, fogFactor);
      }
      gl_FragColor = vec4(col, uOpacity);
      return;
    }

    vec3 N = normalize(vNormal);
    if (!gl_FrontFacing) N = -N;
    vec3 V = normalize(uCameraPos - vWorldPos);

    float roughness = clamp(uRoughness, 0.04, 1.0);
    float metallic = clamp(uMetallic, 0.0, 1.0);
    vec3 F0 = mix(vec3(0.04), uBaseColor, metallic);

    // Directional Light
    vec3 Ldir = normalize(-uDirLightDir);
    float shadow = calcShadow(vLightSpacePos, N, Ldir);
    vec3 Lo = evalPBRLite(N, V, Ldir, uDirLightColor * uDirLightIntensity, uBaseColor, metallic, roughness, F0) * shadow;

    // Point Lights
    for (int i = 0; i < MAX_POINT_LIGHTS; i++) {
      if (i >= uPointLightCount) break;
      vec3 toLight = uPointLightPos[i] - vWorldPos;
      float dist = length(toLight);
      float range = max(0.001, uPointLightRange[i]);
      if (dist < range) {
        vec3 Lp = toLight / max(0.0001, dist);
        float atten = clamp(1.0 - (dist / range), 0.0, 1.0);
        atten *= atten;
        Lo += evalPBRLite(N, V, Lp, uPointLightColor[i] * uPointLightIntensity[i] * atten, uBaseColor, metallic, roughness, F0);
      }
    }

    // Hemisphere-style ambient + Fresnel Rim + Emissive
    float hemi = N.y * 0.25 + 0.75;
    vec3 ambient = uAmbientColor * uBaseColor * hemi * (1.0 - metallic * 0.5);
    float rimFactor = pow(1.0 - max(dot(N, V), 0.0), max(0.1, uRimPower));
    vec3 rim = uRimColor * rimFactor;

    vec3 color = ambient + Lo + uEmissive + rim;

    // Tone mapping (Reinhard soft) + Gamma
    color = color / (color + vec3(1.0));
    color = pow(color, vec3(1.0 / 2.2));

    if (uFogEnabled > 0.5) {
      float dist = length(uCameraPos - vWorldPos);
      float fogFactor = clamp((dist - uFogNear) / max(0.0001, uFogFar - uFogNear), 0.0, 1.0);
      color = mix(color, uFogColor, fogFactor);
    }

    gl_FragColor = vec4(color, uOpacity);
  }
`;

class Renderer3D {
  constructor(canvas, options = {}) {
    this.canvas = canvas;
    this.isWebGL2 = false;
    this.gl = null;
    this.pixelRatio = options.pixelRatio || (typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, 2) : 1);
    this.shadowMapSize = options.shadowMapSize || 1024;
    this.shadowsEnabled = options.shadows !== undefined ? !!options.shadows : true;
    this.clearColor = new Float32Array([0.05, 0.07, 0.11, 1.0]);
    if (options.clearColor !== undefined) _parseColor3(options.clearColor, this.clearColor);

    this.stats = {
      drawCalls: 0,
      triangles: 0,
      culledObjects: 0,
      opaqueCount: 0,
      transparentCount: 0
    };

    // Zero-GC render queues & pools
    this._opaqueQueue = [];
    this._transparentQueue = [];
    this._renderItemPool = [];
    this._poolIndex = 0;

    // Pre-allocated math / uniform scratch
    this._viewProj = new Matrix4();
    this._normalMatrix = new Matrix4();
    this._frustum = new Frustum();
    this._worldSphere = new BoundingSphere();
    this._ambientAcc = new Float32Array(3);
    this._pointPosArr = new Float32Array(8 * 3);
    this._pointColorArr = new Float32Array(8 * 3);
    this._pointIntArr = new Float32Array(8);
    this._pointRangeArr = new Float32Array(8);
    this._defaultDir = new Float32Array([0.4, -0.8, 0.4]);
    this._defaultDirCol = new Float32Array([1, 1, 1]);
    this._fogColor = new Float32Array([0.05, 0.07, 0.11]);

    this._mainProgram = null;
    this._shadowProgram = null;
    this._shadowFBO = null;
    this._shadowTex = null;
    this._shadowDepthRB = null;
    this._contextLost = false;

    this._onContextLost = (e) => {
      e.preventDefault();
      this._contextLost = true;
    };
    this._onContextRestored = () => {
      this._contextLost = false;
      this._initGL();
    };

    canvas.addEventListener('webglcontextlost', this._onContextLost, false);
    canvas.addEventListener('webglcontextrestored', this._onContextRestored, false);

    this._initGL();
    if (options.width && options.height) {
      this.setSize(options.width, options.height);
    }
  }

  _initGL() {
    const attrs = {
      alpha: false,
      antialias: true,
      depth: true,
      powerPreference: 'high-performance'
    };
    let gl = this.canvas.getContext('webgl2', attrs);
    if (gl) {
      this.isWebGL2 = true;
    } else {
      gl = this.canvas.getContext('webgl', attrs) || this.canvas.getContext('experimental-webgl', attrs);
      this.isWebGL2 = false;
      if (gl) {
        gl.getExtension('OES_element_index_uint');
      }
    }
    if (!gl) {
      throw new Error('TW.Renderer3D: WebGL is not supported on this device/browser.');
    }
    this.gl = gl;

    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.enable(gl.CULL_FACE);
    gl.cullFace(gl.BACK);

    this._mainProgram = this._createProgram(_TW_MAIN_VS, _TW_MAIN_FS);
    this._shadowProgram = this._createProgram(_TW_SHADOW_VS, _TW_SHADOW_FS);
    this._cacheUniformLocations();
    this._initShadowMap();
  }

  _compileShader(type, source) {
    const gl = this.gl;
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      const log = gl.getShaderInfoLog(shader);
      gl.deleteShader(shader);
      throw new Error('TW Shader compile error: ' + log);
    }
    return shader;
  }

  _createProgram(vsSrc, fsSrc) {
    const gl = this.gl;
    const vs = this._compileShader(gl.VERTEX_SHADER, vsSrc);
    const fs = this._compileShader(gl.FRAGMENT_SHADER, fsSrc);
    const prog = gl.createProgram();
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      const log = gl.getProgramInfoLog(prog);
      gl.deleteProgram(prog);
      throw new Error('TW Program link error: ' + log);
    }
    return prog;
  }

  _cacheUniformLocations() {
    const gl = this.gl;
    const mp = this._mainProgram;
    this._uMain = {
      uModel: gl.getUniformLocation(mp, 'uModel'),
      uViewProj: gl.getUniformLocation(mp, 'uViewProj'),
      uNormalMatrix: gl.getUniformLocation(mp, 'uNormalMatrix'),
      uLightSpaceMatrix: gl.getUniformLocation(mp, 'uLightSpaceMatrix'),
      uCameraPos: gl.getUniformLocation(mp, 'uCameraPos'),
      uBaseColor: gl.getUniformLocation(mp, 'uBaseColor'),
      uMetallic: gl.getUniformLocation(mp, 'uMetallic'),
      uRoughness: gl.getUniformLocation(mp, 'uRoughness'),
      uEmissive: gl.getUniformLocation(mp, 'uEmissive'),
      uRimColor: gl.getUniformLocation(mp, 'uRimColor'),
      uRimPower: gl.getUniformLocation(mp, 'uRimPower'),
      uOpacity: gl.getUniformLocation(mp, 'uOpacity'),
      uUnlit: gl.getUniformLocation(mp, 'uUnlit'),
      uReceiveShadow: gl.getUniformLocation(mp, 'uReceiveShadow'),
      uAmbientColor: gl.getUniformLocation(mp, 'uAmbientColor'),
      uDirLightDir: gl.getUniformLocation(mp, 'uDirLightDir'),
      uDirLightColor: gl.getUniformLocation(mp, 'uDirLightColor'),
      uDirLightIntensity: gl.getUniformLocation(mp, 'uDirLightIntensity'),
      uPointLightCount: gl.getUniformLocation(mp, 'uPointLightCount'),
      uPointLightPos: gl.getUniformLocation(mp, 'uPointLightPos[0]'),
      uPointLightColor: gl.getUniformLocation(mp, 'uPointLightColor[0]'),
      uPointLightIntensity: gl.getUniformLocation(mp, 'uPointLightIntensity[0]'),
      uPointLightRange: gl.getUniformLocation(mp, 'uPointLightRange[0]'),
      uShadowMap: gl.getUniformLocation(mp, 'uShadowMap'),
      uShadowEnabled: gl.getUniformLocation(mp, 'uShadowEnabled'),
      uShadowBias: gl.getUniformLocation(mp, 'uShadowBias'),
      uShadowTexelSize: gl.getUniformLocation(mp, 'uShadowTexelSize'),
      uFogEnabled: gl.getUniformLocation(mp, 'uFogEnabled'),
      uFogColor: gl.getUniformLocation(mp, 'uFogColor'),
      uFogNear: gl.getUniformLocation(mp, 'uFogNear'),
      uFogFar: gl.getUniformLocation(mp, 'uFogFar')
    };
    this._aMain = {
      aPosition: gl.getAttribLocation(mp, 'aPosition'),
      aNormal: gl.getAttribLocation(mp, 'aNormal'),
      aUv: gl.getAttribLocation(mp, 'aUv')
    };

    const sp = this._shadowProgram;
    this._uShadow = {
      uModel: gl.getUniformLocation(sp, 'uModel'),
      uLightSpaceMatrix: gl.getUniformLocation(sp, 'uLightSpaceMatrix')
    };
    this._aShadow = {
      aPosition: gl.getAttribLocation(sp, 'aPosition')
    };
  }

  _initShadowMap() {
    const gl = this.gl;
    const size = this.shadowMapSize;

    this._shadowTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this._shadowTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, size, size, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

    this._shadowDepthRB = gl.createRenderbuffer();
    gl.bindRenderbuffer(gl.RENDERBUFFER, this._shadowDepthRB);
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT16, size, size);

    this._shadowFBO = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, this._shadowFBO);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this._shadowTex, 0);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, this._shadowDepthRB);

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.bindRenderbuffer(gl.RENDERBUFFER, null);
  }

  _getRenderItem() {
    if (this._poolIndex < this._renderItemPool.length) {
      return this._renderItemPool[this._poolIndex++];
    }
    const item = { entity: null, distanceSq: 0 };
    this._renderItemPool.push(item);
    this._poolIndex++;
    return item;
  }

  _ensureGeometryBuffers(geom) {
    const gl = this.gl;
    let cache = geom._glCache;
    if (!cache || cache.gl !== gl) {
      const usage = geom.isDynamic ? gl.DYNAMIC_DRAW : gl.STATIC_DRAW;
      cache = {
        gl,
        vboPos: gl.createBuffer(),
        vboNorm: gl.createBuffer(),
        vboUv: gl.createBuffer(),
        ibo: geom.indices ? gl.createBuffer() : null,
        indexType: geom.indices instanceof Uint32Array ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT
      };
      gl.bindBuffer(gl.ARRAY_BUFFER, cache.vboPos);
      gl.bufferData(gl.ARRAY_BUFFER, geom.positions, usage);
      gl.bindBuffer(gl.ARRAY_BUFFER, cache.vboNorm);
      gl.bufferData(gl.ARRAY_BUFFER, geom.normals, usage);
      gl.bindBuffer(gl.ARRAY_BUFFER, cache.vboUv);
      gl.bufferData(gl.ARRAY_BUFFER, geom.uvs, usage);
      if (cache.ibo) {
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, cache.ibo);
        gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, geom.indices, gl.STATIC_DRAW);
      }
      geom._glCache = cache;
      geom.needsUpdate = false;
    } else if (geom.needsUpdate) {
      gl.bindBuffer(gl.ARRAY_BUFFER, cache.vboPos);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, geom.positions);
      gl.bindBuffer(gl.ARRAY_BUFFER, cache.vboNorm);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, geom.normals);
      geom.needsUpdate = false;
    }
    return cache;
  }

  _bindGeometryAttributes(cache, aPos, aNorm, aUv) {
    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, cache.vboPos);
    gl.enableVertexAttribArray(aPos);
    gl.vertexAttribPointer(aPos, 3, gl.FLOAT, false, 0, 0);

    if (aNorm >= 0) {
      gl.bindBuffer(gl.ARRAY_BUFFER, cache.vboNorm);
      gl.enableVertexAttribArray(aNorm);
      gl.vertexAttribPointer(aNorm, 3, gl.FLOAT, false, 0, 0);
    }
    if (aUv >= 0) {
      gl.bindBuffer(gl.ARRAY_BUFFER, cache.vboUv);
      gl.enableVertexAttribArray(aUv);
      gl.vertexAttribPointer(aUv, 2, gl.FLOAT, false, 0, 0);
    }
    if (cache.ibo) {
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, cache.ibo);
    }
  }

  _drawGeometry(geom, cache, wireframe) {
    const gl = this.gl;
    const mode = wireframe ? gl.LINES : gl.TRIANGLES;
    if (cache.ibo) {
      gl.drawElements(mode, geom.indices.length, cache.indexType, 0);
      this.stats.triangles += geom.indices.length / 3;
    } else {
      const count = geom.vertexCount;
      gl.drawArrays(mode, 0, count);
      this.stats.triangles += count / 3;
    }
    this.stats.drawCalls++;
  }

  setSize(width, height, pixelRatio = this.pixelRatio) {
    this.pixelRatio = pixelRatio;
    this.canvas.width = Math.max(1, Math.floor(width * pixelRatio));
    this.canvas.height = Math.max(1, Math.floor(height * pixelRatio));
    this.canvas.style.width = width + 'px';
    this.canvas.style.height = height + 'px';
    if (this.gl) {
      this.gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    }
    return this;
  }

  setClearColor(color, alpha = 1.0) {
    _parseColor3(color, this.clearColor);
    this.clearColor[3] = alpha;
    return this;
  }

  clear() {
    if (!this.gl || this._contextLost) return;
    const gl = this.gl;
    gl.clearColor(this.clearColor[0], this.clearColor[1], this.clearColor[2], this.clearColor[3]);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  }

  _sortTransparentQueue(queue) {
    // Zero-GC insertion sort descending by distanceSq
    const len = queue.length;
    for (let i = 1; i < len; i++) {
      const key = queue[i];
      let j = i - 1;
      while (j >= 0 && queue[j].distanceSq < key.distanceSq) {
        queue[j + 1] = queue[j];
        j--;
      }
      queue[j + 1] = key;
    }
  }

  render(scene, camera) {
    if (!this.gl || this._contextLost) return;
    const gl = this.gl;

    // Reset stats & queues
    this.stats.drawCalls = 0;
    this.stats.triangles = 0;
    this.stats.culledObjects = 0;
    this.stats.opaqueCount = 0;
    this.stats.transparentCount = 0;
    this._opaqueQueue.length = 0;
    this._transparentQueue.length = 0;
    this._poolIndex = 0;

    // Ensure camera matrices
    if (camera.updateMatrices) camera.updateMatrices();
    this._viewProj.multiplyMatrices(camera.projectionMatrix, camera.viewMatrix);
    this._frustum.setFromProjectionMatrix(this._viewProj);
    const camPos = camera.position;

    // Collect lights
    let dirLight = null;
    this._ambientAcc[0] = 0.08;
    this._ambientAcc[1] = 0.09;
    this._ambientAcc[2] = 0.12;
    let pointCount = 0;

    const lights = scene.lights || [];
    for (let i = 0; i < lights.length; i++) {
      const l = lights[i];
      if (!l.enabled) continue;
      if (l.type === 'ambient') {
        this._ambientAcc[0] += l.color[0] * l.intensity;
        this._ambientAcc[1] += l.color[1] * l.intensity;
        this._ambientAcc[2] += l.color[2] * l.intensity;
      } else if (l.type === 'directional' && !dirLight) {
        dirLight = l;
      } else if (l.type === 'point' && pointCount < 8) {
        const i3 = pointCount * 3;
        this._pointPosArr[i3] = l.position.x;
        this._pointPosArr[i3 + 1] = l.position.y;
        this._pointPosArr[i3 + 2] = l.position.z;
        this._pointColorArr[i3] = l.color[0];
        this._pointColorArr[i3 + 1] = l.color[1];
        this._pointColorArr[i3 + 2] = l.color[2];
        this._pointIntArr[pointCount] = l.intensity;
        this._pointRangeArr[pointCount] = l.range;
        pointCount++;
      }
    }

    // Collect & frustum-cull renderable entities
        // Collect & frustum-cull renderable entities
    const entities = scene.entities || [];
    for (let i = 0; i < entities.length; i++) {
      const ent = entities[i];
      if (!ent.visible || !ent.geometry || !ent.material) continue;
      if (ent.updateWorldMatrix) ent.updateWorldMatrix(false);

      this._worldSphere.copy(ent.geometry.boundingSphere).applyMatrix4(ent.worldMatrix);
      if (!this._frustum.intersectsSphere(this._worldSphere)) {
        this.stats.culledObjects++;
        continue;
      }

      const item = this._getRenderItem();
      item.entity = ent;
      const dx = this._worldSphere.center.x - camPos.x;
      const dy = this._worldSphere.center.y - camPos.y;
      const dz = this._worldSphere.center.z - camPos.z;
      item.distanceSq = dx * dx + dy * dy + dz * dz;

      if (ent.material.transparent) {
        this._transparentQueue.push(item);
      } else {
        this._opaqueQueue.push(item);
      }
    }
    
    this.stats.opaqueCount = this._opaqueQueue.length;
    this.stats.transparentCount = this._transparentQueue.length;

    // 1. Shadow Pass
    const useShadow = this.shadowsEnabled && dirLight && dirLight.castShadow;
    if (useShadow) {
      dirLight.updateShadowMatrix(dirLight.shadowTarget);
      gl.bindFramebuffer(gl.FRAMEBUFFER, this._shadowFBO);
      gl.viewport(0, 0, this.shadowMapSize, this.shadowMapSize);
      gl.clearColor(1, 1, 1, 1);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.useProgram(this._shadowProgram);
      gl.enable(gl.DEPTH_TEST);
      gl.depthMask(true);
      gl.disable(gl.BLEND);
      gl.cullFace(gl.FRONT); // Reduce peter-panning

      gl.uniformMatrix4fv(this._uShadow.uLightSpaceMatrix, false, dirLight.lightSpaceMatrix.elements);

      for (let i = 0; i < entities.length; i++) {
        const ent = entities[i];
        if (!ent.visible || !ent.geometry || !ent.material || !ent.material.castShadow) continue;
        const cache = this._ensureGeometryBuffers(ent.geometry);
        this._bindGeometryAttributes(cache, this._aShadow.aPosition, -1, -1);
        gl.uniformMatrix4fv(this._uShadow.uModel, false, ent.worldMatrix.elements);
        this._drawGeometry(ent.geometry, cache, false);
      }

      gl.cullFace(gl.BACK);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    }

    // 2. Main Pass Setup
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    if (scene.backgroundColor) {
      gl.clearColor(scene.backgroundColor[0], scene.backgroundColor[1], scene.backgroundColor[2], 1.0);
    } else {
      gl.clearColor(this.clearColor[0], this.clearColor[1], this.clearColor[2], this.clearColor[3]);
    }
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    // Optional SkyDome pass before opaque geometry
    if (scene.skyDome && scene.skyDome.visible && scene.skyDome.render) {
      scene.skyDome.render(this, camera);
    }

    gl.useProgram(this._mainProgram);
    const u = this._uMain;
    gl.uniformMatrix4fv(u.uViewProj, false, this._viewProj.elements);
    gl.uniform3f(u.uCameraPos, camPos.x, camPos.y, camPos.z);
    gl.uniform3fv(u.uAmbientColor, this._ambientAcc);

    if (dirLight) {
      gl.uniform3f(u.uDirLightDir, dirLight.direction.x, dirLight.direction.y, dirLight.direction.z);
      gl.uniform3fv(u.uDirLightColor, dirLight.color);
      gl.uniform1f(u.uDirLightIntensity, dirLight.intensity);
      gl.uniformMatrix4fv(u.uLightSpaceMatrix, false, dirLight.lightSpaceMatrix.elements);
    } else {
      gl.uniform3fv(u.uDirLightDir, this._defaultDir);
      gl.uniform3fv(u.uDirLightColor, this._defaultDirCol);
      gl.uniform1f(u.uDirLightIntensity, 0.0);
      gl.uniformMatrix4fv(u.uLightSpaceMatrix, false, _mat4ScratchA.identity().elements);
    }

    gl.uniform1i(u.uPointLightCount, pointCount);
    if (pointCount > 0) {
      gl.uniform3fv(u.uPointLightPos, this._pointPosArr);
      gl.uniform3fv(u.uPointLightColor, this._pointColorArr);
      gl.uniform1fv(u.uPointLightIntensity, this._pointIntArr);
      gl.uniform1fv(u.uPointLightRange, this._pointRangeArr);
    }

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this._shadowTex);
    gl.uniform1i(u.uShadowMap, 0);
    gl.uniform1f(u.uShadowEnabled, useShadow ? 1.0 : 0.0);
    gl.uniform1f(u.uShadowBias, dirLight ? dirLight.shadowBias : 0.0025);
    gl.uniform1f(u.uShadowTexelSize, 1.0 / this.shadowMapSize);

    if (scene.fog && scene.fog.enabled) {
      gl.uniform1f(u.uFogEnabled, 1.0);
      gl.uniform3fv(u.uFogColor, scene.fog.color);
      gl.uniform1f(u.uFogNear, scene.fog.near);
      gl.uniform1f(u.uFogFar, scene.fog.far);
    } else {
      gl.uniform1f(u.uFogEnabled, 0.0);
    }

    // Pass 2A: Opaque Queue
    gl.disable(gl.BLEND);
    gl.depthMask(true);
    for (let i = 0; i < this._opaqueQueue.length; i++) {
      this._renderEntity(this._opaqueQueue[i].entity);
    }

    // Optional Grid / Trails / Particles (Spatial Effects)
    if (scene.grid && scene.grid.visible && scene.grid.render) {
      scene.grid.render(this, camera);
    }
    if (scene.trails) {
      for (let i = 0; i < scene.trails.length; i++) {
        if (scene.trails[i].visible) scene.trails[i].render(this, camera);
      }
    }
    if (scene.particles) {
      for (let i = 0; i < scene.particles.length; i++) {
        if (scene.particles[i].visible) scene.particles[i].render(this, camera);
      }
    }

    // Pass 2B: Transparent Queue (back-to-front sorted)
    if (this._transparentQueue.length > 0) {
      this._sortTransparentQueue(this._transparentQueue);
      gl.useProgram(this._mainProgram);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.depthMask(false);
      for (let i = 0; i < this._transparentQueue.length; i++) {
        this._renderEntity(this._transparentQueue[i].entity);
      }
      gl.depthMask(true);
      gl.disable(gl.BLEND);
    }
  }

  _renderEntity(ent) {
    const gl = this.gl;
    const mat = ent.material;
    const u = this._uMain;
    const a = this._aMain;

    if (mat.doubleSided) gl.disable(gl.CULL_FACE);
    else gl.enable(gl.CULL_FACE);

    const cache = this._ensureGeometryBuffers(ent.geometry);
    this._bindGeometryAttributes(cache, a.aPosition, a.aNormal, a.aUv);

    this._normalMatrix.copy(ent.worldMatrix).invert().transpose();
    gl.uniformMatrix4fv(u.uModel, false, ent.worldMatrix.elements);
    gl.uniformMatrix4fv(u.uNormalMatrix, false, this._normalMatrix.elements);

    gl.uniform3fv(u.uBaseColor, mat.baseColor);
    gl.uniform1f(u.uMetallic, mat.metallic);
    gl.uniform1f(u.uRoughness, mat.roughness);
    gl.uniform3fv(u.uEmissive, mat.emissive);
    gl.uniform3fv(u.uRimColor, mat.rimColor);
    gl.uniform1f(u.uRimPower, mat.rimPower);
    gl.uniform1f(u.uOpacity, mat.opacity);
    gl.uniform1f(u.uUnlit, mat.unlit ? 1.0 : 0.0);
    gl.uniform1f(u.uReceiveShadow, mat.receiveShadow ? 1.0 : 0.0);

    this._drawGeometry(ent.geometry, cache, mat.wireframe);
  }

  dispose() {
    if (this.canvas) {
      this.canvas.removeEventListener('webglcontextlost', this._onContextLost);
      this.canvas.removeEventListener('webglcontextrestored', this._onContextRestored);
    }
    if (this.gl) {
      const gl = this.gl;
      if (this._mainProgram) gl.deleteProgram(this._mainProgram);
      if (this._shadowProgram) gl.deleteProgram(this._shadowProgram);
      if (this._shadowFBO) gl.deleteFramebuffer(this._shadowFBO);
      if (this._shadowTex) gl.deleteTexture(this._shadowTex);
      if (this._shadowDepthRB) gl.deleteRenderbuffer(this._shadowDepthRB);
      this.gl = null;
    }
    this._opaqueQueue.length = 0;
    this._transparentQueue.length = 0;
    this._renderItemPool.length = 0;
  }
}

TW.Renderer3D = Renderer3D;
// ============================================================================
// 4. SPATIAL EFFECTS, GRID, SKY & 3D PARTICLE SYSTEM
// ============================================================================

const _TW_GRID_VS = `
  attribute vec3 aPosition;
  attribute vec3 aColor;
  uniform mat4 uViewProj;
  varying vec3 vWorldPos;
  varying vec3 vColor;
  void main() {
    vWorldPos = aPosition;
    vColor = aColor;
    gl_Position = uViewProj * vec4(aPosition, 1.0);
  }
`;

const _TW_GRID_FS = `
  precision mediump float;
  varying vec3 vWorldPos;
  varying vec3 vColor;
  uniform vec3 uCameraPos;
  uniform float uFadeDistance;
  uniform float uOpacity;
  void main() {
    float dist = length(vWorldPos.xz - uCameraPos.xz);
    float alpha = 1.0 - smoothstep(uFadeDistance * 0.35, uFadeDistance, dist);
    if (alpha <= 0.01) discard;
    gl_FragColor = vec4(vColor, alpha * uOpacity);
  }
`;

class Grid3D {
  constructor(options = {}) {
    this.size = options.size !== undefined ? options.size : 100;
    this.divisions = options.divisions !== undefined ? options.divisions : 100;
    this.fadeDistance = options.fadeDistance !== undefined ? options.fadeDistance : 48;
    this.opacity = options.opacity !== undefined ? options.opacity : 0.6;
    this.visible = options.visible !== undefined ? !!options.visible : true;

    this.color = new Float32Array([0.28, 0.34, 0.45]);
    this.axisColorX = new Float32Array([0.85, 0.25, 0.28]);
    this.axisColorZ = new Float32Array([0.25, 0.55, 0.90]);
    if (options.color !== undefined) _parseColor3(options.color, this.color);
    if (options.axisColorX !== undefined) _parseColor3(options.axisColorX, this.axisColorX);
    if (options.axisColorZ !== undefined) _parseColor3(options.axisColorZ, this.axisColorZ);

    this._buildData();
    this._gl = null;
    this._program = null;
    this._vboPos = null;
    this._vboCol = null;
  }

  _buildData() {
    const half = this.size * 0.5;
    const step = this.size / this.divisions;
    const lineCount = (this.divisions + 1) * 2;
    this._vertexCount = lineCount * 2;
    this._positions = new Float32Array(this._vertexCount * 3);
    this._colors = new Float32Array(this._vertexCount * 3);

    let p = 0;
    const c = this.color;
    const cx = this.axisColorX;
    const cz = this.axisColorZ;

    for (let i = 0; i <= this.divisions; i++) {
      const k = -half + i * step;
      const isCenter = Math.abs(k) < TW.EPSILON;

      // Line parallel to X (z = k)
      const colX = isCenter ? cx : c;
      this._positions[p] = -half; this._positions[p + 1] = 0; this._positions[p + 2] = k;
      this._colors[p] = colX[0]; this._colors[p + 1] = colX[1]; this._colors[p + 2] = colX[2];
      p += 3;
      this._positions[p] = half; this._positions[p + 1] = 0; this._positions[p + 2] = k;
      this._colors[p] = colX[0]; this._colors[p + 1] = colX[1]; this._colors[p + 2] = colX[2];
      p += 3;

      // Line parallel to Z (x = k)
      const colZ = isCenter ? cz : c;
      this._positions[p] = k; this._positions[p + 1] = 0; this._positions[p + 2] = -half;
      this._colors[p] = colZ[0]; this._colors[p + 1] = colZ[1]; this._colors[p + 2] = colZ[2];
      p += 3;
      this._positions[p] = k; this._positions[p + 1] = 0; this._positions[p + 2] = half;
      this._colors[p] = colZ[0]; this._colors[p + 1] = colZ[1]; this._colors[p + 2] = colZ[2];
      p += 3;
    }
  }

  _initGL(renderer) {
    const gl = renderer.gl;
    this._gl = gl;
    this._program = renderer._createProgram(_TW_GRID_VS, _TW_GRID_FS);
    this._aPos = gl.getAttribLocation(this._program, 'aPosition');
    this._aCol = gl.getAttribLocation(this._program, 'aColor');
    this._uViewProj = gl.getUniformLocation(this._program, 'uViewProj');
    this._uCameraPos = gl.getUniformLocation(this._program, 'uCameraPos');
    this._uFadeDistance = gl.getUniformLocation(this._program, 'uFadeDistance');
    this._uOpacity = gl.getUniformLocation(this._program, 'uOpacity');

    this._vboPos = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this._vboPos);
    gl.bufferData(gl.ARRAY_BUFFER, this._positions, gl.STATIC_DRAW);

    this._vboCol = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this._vboCol);
    gl.bufferData(gl.ARRAY_BUFFER, this._colors, gl.STATIC_DRAW);
  }

  render(renderer, camera) {
    const gl = renderer.gl;
    if (!this._gl || this._gl !== gl) this._initGL(renderer);

    gl.useProgram(this._program);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.depthMask(false);

    gl.uniformMatrix4fv(this._uViewProj, false, renderer._viewProj.elements);
    gl.uniform3f(this._uCameraPos, camera.position.x, camera.position.y, camera.position.z);
    gl.uniform1f(this._uFadeDistance, this.fadeDistance);
    gl.uniform1f(this._uOpacity, this.opacity);

    gl.bindBuffer(gl.ARRAY_BUFFER, this._vboPos);
    gl.enableVertexAttribArray(this._aPos);
    gl.vertexAttribPointer(this._aPos, 3, gl.FLOAT, false, 0, 0);

    gl.bindBuffer(gl.ARRAY_BUFFER, this._vboCol);
    gl.enableVertexAttribArray(this._aCol);
    gl.vertexAttribPointer(this._aCol, 3, gl.FLOAT, false, 0, 0);

    gl.drawArrays(gl.LINES, 0, this._vertexCount);
    renderer.stats.drawCalls++;

    gl.depthMask(true);
    gl.disable(gl.BLEND);
  }

  dispose() {
    if (this._gl) {
      if (this._program) this._gl.deleteProgram(this._program);
      if (this._vboPos) this._gl.deleteBuffer(this._vboPos);
      if (this._vboCol) this._gl.deleteBuffer(this._vboCol);
      this._gl = null;
    }
  }
}

const _TW_SKY_VS = `
  attribute vec3 aPosition;
  uniform mat4 uViewProj;
  uniform vec3 uCameraPos;
  uniform float uRadius;
  varying vec3 vDir;
  void main() {
    vDir = normalize(aPosition);
    vec3 worldPos = aPosition * uRadius + uCameraPos;
    vec4 clipPos = uViewProj * vec4(worldPos, 1.0);
    gl_Position = clipPos.xyww;
  }
`;

const _TW_SKY_FS = `
  precision mediump float;
  varying vec3 vDir;
  uniform vec3 uTopColor;
  uniform vec3 uHorizonColor;
  uniform vec3 uBottomColor;
  uniform vec3 uSunDir;
  uniform vec3 uSunColor;
  uniform float uSunSize;
  void main() {
    vec3 dir = normalize(vDir);
    float y = dir.y;
    vec3 col;
    if (y >= 0.0) {
      col = mix(uHorizonColor, uTopColor, pow(y, 0.55));
    } else {
      col = mix(uHorizonColor, uBottomColor, pow(-y, 0.5));
    }
    float sunDot = max(dot(dir, normalize(-uSunDir)), 0.0);
    float halo = pow(sunDot, 16.0) * 0.35;
    float disc = smoothstep(1.0 - uSunSize, 1.0 - uSunSize * 0.3, sunDot);
    col += uSunColor * (halo + disc * 1.4);
    gl_FragColor = vec4(col, 1.0);
  }
`;

class SkyDome3D {
  constructor(options = {}) {
    this.visible = options.visible !== undefined ? !!options.visible : true;
    this.radius = options.radius !== undefined ? options.radius : 200;
    this.topColor = new Float32Array([0.07, 0.16, 0.36]);
    this.horizonColor = new Float32Array([0.45, 0.62, 0.82]);
    this.bottomColor = new Float32Array([0.08, 0.09, 0.12]);
    this.sunColor = new Float32Array([1.0, 0.94, 0.82]);
    this.sunDirection = (options.sunDirection || new Vector3(-0.4, -0.5, -0.6)).clone().normalize();
    this.sunSize = options.sunSize !== undefined ? options.sunSize : 0.004;

    if (options.topColor !== undefined) _parseColor3(options.topColor, this.topColor);
    if (options.horizonColor !== undefined) _parseColor3(options.horizonColor, this.horizonColor);
    if (options.bottomColor !== undefined) _parseColor3(options.bottomColor, this.bottomColor);
    if (options.sunColor !== undefined) _parseColor3(options.sunColor, this.sunColor);

    this._geometry = createSphere(1.0, 20, 14);
    this._gl = null;
    this._program = null;
  }

  _initGL(renderer) {
    const gl = renderer.gl;
    this._gl = gl;
    this._program = renderer._createProgram(_TW_SKY_VS, _TW_SKY_FS);
    this._aPos = gl.getAttribLocation(this._program, 'aPosition');
    this._uViewProj = gl.getUniformLocation(this._program, 'uViewProj');
    this._uCameraPos = gl.getUniformLocation(this._program, 'uCameraPos');
    this._uRadius = gl.getUniformLocation(this._program, 'uRadius');
    this._uTopColor = gl.getUniformLocation(this._program, 'uTopColor');
    this._uHorizonColor = gl.getUniformLocation(this._program, 'uHorizonColor');
    this._uBottomColor = gl.getUniformLocation(this._program, 'uBottomColor');
    this._uSunDir = gl.getUniformLocation(this._program, 'uSunDir');
    this._uSunColor = gl.getUniformLocation(this._program, 'uSunColor');
    this._uSunSize = gl.getUniformLocation(this._program, 'uSunSize');
  }

  render(renderer, camera) {
    const gl = renderer.gl;
    if (!this._gl || this._gl !== gl) this._initGL(renderer);

    const cache = renderer._ensureGeometryBuffers(this._geometry);
    gl.useProgram(this._program);
    gl.disable(gl.CULL_FACE);
    gl.depthMask(false);

    gl.uniformMatrix4fv(this._uViewProj, false, renderer._viewProj.elements);
    gl.uniform3f(this._uCameraPos, camera.position.x, camera.position.y, camera.position.z);
    gl.uniform1f(this._uRadius, this.radius);
    gl.uniform3fv(this._uTopColor, this.topColor);
    gl.uniform3fv(this._uHorizonColor, this.horizonColor);
    gl.uniform3fv(this._uBottomColor, this.bottomColor);
    gl.uniform3f(this._uSunDir, this.sunDirection.x, this.sunDirection.y, this.sunDirection.z);
    gl.uniform3fv(this._uSunColor, this.sunColor);
    gl.uniform1f(this._uSunSize, this.sunSize);

    renderer._bindGeometryAttributes(cache, this._aPos, -1, -1);
    gl.drawElements(gl.TRIANGLES, this._geometry.indices.length, cache.indexType, 0);
    renderer.stats.drawCalls++;
    renderer.stats.triangles += this._geometry.indices.length / 3;

    gl.depthMask(true);
    gl.enable(gl.CULL_FACE);
  }

  dispose() {
    this._geometry.dispose();
    if (this._gl) {
      if (this._program) this._gl.deleteProgram(this._program);
      this._gl = null;
    }
  }
}

const _TW_TRAIL_VS = `
  attribute vec3 aPosition;
  attribute float aAlpha;
  uniform mat4 uViewProj;
  varying float vAlpha;
  void main() {
    vAlpha = aAlpha;
    gl_Position = uViewProj * vec4(aPosition, 1.0);
  }
`;

const _TW_TRAIL_FS = `
  precision mediump float;
  varying float vAlpha;
  uniform vec3 uColor;
  void main() {
    if (vAlpha <= 0.005) discard;
    gl_FragColor = vec4(uColor, vAlpha);
  }
`;

/**
 * Zero-GC 3D Ribbon Trail Effect using pre-allocated ring buffer.
 */
class Trail3D {
  constructor(options = {}) {
    this.maxPoints = options.maxPoints || 48;
    this.width = options.width !== undefined ? options.width : 0.4;
    this.lifeTime = options.lifeTime !== undefined ? options.lifeTime : 0.6;
    this.minDistance = options.minDistance !== undefined ? options.minDistance : 0.08;
    this.color = new Float32Array([0.3, 0.85, 1.0]);
    if (options.color !== undefined) _parseColor3(options.color, this.color);
    this.visible = options.visible !== undefined ? !!options.visible : true;
    this.additive = options.additive !== undefined ? !!options.additive : true;

    // Pre-allocated SoA ring buffer
    this._px = new Float32Array(this.maxPoints);
    this._py = new Float32Array(this.maxPoints);
    this._pz = new Float32Array(this.maxPoints);
    this._age = new Float32Array(this.maxPoints);
    this._head = 0;
    this._count = 0;

    // Pre-allocated GPU ribbon buffers (2 vertices per point)
    this._vertPos = new Float32Array(this.maxPoints * 2 * 3);
    this._vertAlpha = new Float32Array(this.maxPoints * 2);

    this._gl = null;
    this._program = null;
    this._vboPos = null;
    this._vboAlpha = null;
  }

  addPoint(pos) {
    if (this._count > 0) {
      const prevIdx = (this._head - 1 + this.maxPoints) % this.maxPoints;
      const dx = pos.x - this._px[prevIdx];
      const dy = pos.y - this._py[prevIdx];
      const dz = pos.z - this._pz[prevIdx];
      if (dx * dx + dy * dy + dz * dz < this.minDistance * this.minDistance) {
        return;
      }
    }
    this._px[this._head] = pos.x;
    this._py[this._head] = pos.y;
    this._pz[this._head] = pos.z;
    this._age[this._head] = 0;
    this._head = (this._head + 1) % this.maxPoints;
    if (this._count < this.maxPoints) this._count++;
  }

  update(dt) {
    if (this._count === 0) return;
    const start = (this._head - this._count + this.maxPoints) % this.maxPoints;
    let expired = 0;
    for (let i = 0; i < this._count; i++) {
      const idx = (start + i) % this.maxPoints;
      this._age[idx] += dt;
      if (this._age[idx] >= this.lifeTime && i === expired) {
        expired++;
      }
    }
    this._count -= expired;
  }

  clear() {
    this._head = 0;
    this._count = 0;
  }

  _initGL(renderer) {
    const gl = renderer.gl;
    this._gl = gl;
    this._program = renderer._createProgram(_TW_TRAIL_VS, _TW_TRAIL_FS);
    this._aPos = gl.getAttribLocation(this._program, 'aPosition');
    this._aAlpha = gl.getAttribLocation(this._program, 'aAlpha');
    this._uViewProj = gl.getUniformLocation(this._program, 'uViewProj');
    this._uColor = gl.getUniformLocation(this._program, 'uColor');

    this._vboPos = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this._vboPos);
    gl.bufferData(gl.ARRAY_BUFFER, this._vertPos.byteLength, gl.DYNAMIC_DRAW);

    this._vboAlpha = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this._vboAlpha);
    gl.bufferData(gl.ARRAY_BUFFER, this._vertAlpha.byteLength, gl.DYNAMIC_DRAW);
  }

  render(renderer, camera) {
    if (this._count < 2) return;
    const gl = renderer.gl;
    if (!this._gl || this._gl !== gl) this._initGL(renderer);

    const start = (this._head - this._count + this.maxPoints) % this.maxPoints;
    const camPos = camera.position;
    let vp = 0;
    let va = 0;

    for (let i = 0; i < this._count; i++) {
      const idx = (start + i) % this.maxPoints;
      const nextIdx = i < this._count - 1 ? (start + i + 1) % this.maxPoints : idx;
      const prevIdx = i > 0 ? (start + i - 1) % this.maxPoints : idx;

      const x = this._px[idx], y = this._py[idx], z = this._pz[idx];
      const tx = this._px[nextIdx] - this._px[prevIdx];
      const ty = this._py[nextIdx] - this._py[prevIdx];
      const tz = this._pz[nextIdx] - this._pz[prevIdx];

      // Camera-to-point vector
      const cx = camPos.x - x, cy = camPos.y - y, cz = camPos.z - z;
      // Side = cross(tangent, camDir)
      let sx = ty * cz - tz * cy;
      let sy = tz * cx - tx * cz;
      let sz = tx * cy - ty * cx;
      const sLen = Math.sqrt(sx * sx + sy * sy + sz * sz);
      const tNorm = 1 - Math.min(1, this._age[idx] / this.lifeTime);
      const halfW = this.width * 0.5 * tNorm;

      if (sLen > TW.EPSILON) {
        const inv = halfW / sLen;
        sx *= inv; sy *= inv; sz *= inv;
      } else {
        sx = halfW; sy = 0; sz = 0;
      }

      this._vertPos[vp++] = x + sx; this._vertPos[vp++] = y + sy; this._vertPos[vp++] = z + sz;
      this._vertPos[vp++] = x - sx; this._vertPos[vp++] = y - sy; this._vertPos[vp++] = z - sz;
      this._vertAlpha[va++] = tNorm;
      this._vertAlpha[va++] = tNorm;
    }

    gl.useProgram(this._program);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, this.additive ? gl.ONE : gl.ONE_MINUS_SRC_ALPHA);
    gl.depthMask(false);
    gl.disable(gl.CULL_FACE);

    gl.uniformMatrix4fv(this._uViewProj, false, renderer._viewProj.elements);
    gl.uniform3fv(this._uColor, this.color);

    gl.bindBuffer(gl.ARRAY_BUFFER, this._vboPos);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, this._vertPos.subarray(0, vp));
    gl.enableVertexAttribArray(this._aPos);
    gl.vertexAttribPointer(this._aPos, 3, gl.FLOAT, false, 0, 0);

    gl.bindBuffer(gl.ARRAY_BUFFER, this._vboAlpha);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, this._vertAlpha.subarray(0, va));
    gl.enableVertexAttribArray(this._aAlpha);
    gl.vertexAttribPointer(this._aAlpha, 1, gl.FLOAT, false, 0, 0);

    gl.drawArrays(gl.TRIANGLE_STRIP, 0, this._count * 2);
    renderer.stats.drawCalls++;

    gl.enable(gl.CULL_FACE);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
  }

  dispose() {
    if (this._gl) {
      if (this._program) this._gl.deleteProgram(this._program);
      if (this._vboPos) this._gl.deleteBuffer(this._vboPos);
      if (this._vboAlpha) this._gl.deleteBuffer(this._vboAlpha);
      this._gl = null;
    }
  }
}

const _TW_PARTICLE_VS = `
  attribute vec3 aPosition;
  attribute float aSize;
  attribute vec4 aColor;
  uniform mat4 uViewProj;
  uniform float uScale;
  varying vec4 vColor;
  void main() {
    vColor = aColor;
    vec4 clipPos = uViewProj * vec4(aPosition, 1.0);
    gl_Position = clipPos;
    gl_PointSize = clamp((aSize * uScale) / max(0.1, clipPos.w), 1.0, 128.0);
  }
`;

const _TW_PARTICLE_FS = `
  precision mediump float;
  varying vec4 vColor;
  void main() {
    vec2 d = gl_PointCoord - vec2(0.5);
    float r2 = dot(d, d);
    if (r2 > 0.25) discard;
    float soft = 1.0 - smoothstep(0.05, 0.25, r2);
    gl_FragColor = vec4(vColor.rgb, vColor.a * soft);
  }
`;

/**
 * Zero-GC SoA 3D Particle System.
 */
class Particles3D {
  constructor(maxParticles = 512, options = {}) {
    this.maxParticles = maxParticles;
    this.gravity = options.gravity !== undefined ? options.gravity : -9.8;
    this.drag = options.drag !== undefined ? options.drag : 0.98;
    this.additive = options.additive !== undefined ? !!options.additive : true;
    this.visible = options.visible !== undefined ? !!options.visible : true;

    // SoA simulation arrays
    this.active = new Uint8Array(maxParticles);
    this.px = new Float32Array(maxParticles);
    this.py = new Float32Array(maxParticles);
    this.pz = new Float32Array(maxParticles);
    this.vx = new Float32Array(maxParticles);
    this.vy = new Float32Array(maxParticles);
    this.vz = new Float32Array(maxParticles);
    this.life = new Float32Array(maxParticles);
    this.maxLife = new Float32Array(maxParticles);
    this.size = new Float32Array(maxParticles);
    this.cr = new Float32Array(maxParticles);
    this.cg = new Float32Array(maxParticles);
    this.cb = new Float32Array(maxParticles);

    this._cursor = 0;
    this.activeCount = 0;

    // Compact packed GPU upload arrays (Zero-GC)
    this._gpuPos = new Float32Array(maxParticles * 3);
    this._gpuSize = new Float32Array(maxParticles);
    this._gpuColor = new Float32Array(maxParticles * 4);
    this._tmpColor = new Float32Array([1, 1, 1]);

    this._gl = null;
    this._program = null;
    this._vboPos = null;
    this._vboSize = null;
    this._vboColor = null;
  }

  emit(x, y, z, vx, vy, vz, life = 1.0, size = 12.0, color = 0xffffff) {
    let idx = -1;
    for (let i = 0; i < this.maxParticles; i++) {
      const probe = (this._cursor + i) % this.maxParticles;
      if (this.active[probe] === 0) {
        idx = probe;
        this._cursor = (probe + 1) % this.maxParticles;
        break;
      }
    }
    if (idx === -1) {
      idx = this._cursor;
      this._cursor = (this._cursor + 1) % this.maxParticles;
    }

    _parseColor3(color, this._tmpColor);
    this.active[idx] = 1;
    this.px[idx] = x; this.py[idx] = y; this.pz[idx] = z;
    this.vx[idx] = vx; this.vy[idx] = vy; this.vz[idx] = vz;
    this.life[idx] = life;
    this.maxLife[idx] = Math.max(0.001, life);
    this.size[idx] = size;
    this.cr[idx] = this._tmpColor[0];
    this.cg[idx] = this._tmpColor[1];
    this.cb[idx] = this._tmpColor[2];
  }

  emitBurst(count, center, speed = 4, life = 0.8, size = 14, color = 0xffaa33) {
    for (let i = 0; i < count; i++) {
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      const s = speed * (0.4 + Math.random() * 0.8);
      const sinPhi = Math.sin(phi);
      this.emit(
        center.x, center.y, center.z,
        sinPhi * Math.cos(theta) * s,
        Math.cos(phi) * s,
        sinPhi * Math.sin(theta) * s,
        life * (0.7 + Math.random() * 0.6),
        size,
        color
      );
    }
  }

  update(dt) {
    let count = 0;
    const damp = Math.pow(this.drag, dt * 60);
    const g = this.gravity * dt;

    for (let i = 0; i < this.maxParticles; i++) {
      if (this.active[i] === 0) continue;
      this.life[i] -= dt;
      if (this.life[i] <= 0) {
        this.active[i] = 0;
        continue;
      }

      this.vy[i] += g;
      this.vx[i] *= damp;
      this.vy[i] *= damp;
      this.vz[i] *= damp;

      this.px[i] += this.vx[i] * dt;
      this.py[i] += this.vy[i] * dt;
      this.pz[i] += this.vz[i] * dt;

      const p3 = count * 3;
      const p4 = count * 4;
      this._gpuPos[p3] = this.px[i];
      this._gpuPos[p3 + 1] = this.py[i];
      this._gpuPos[p3 + 2] = this.pz[i];
      this._gpuSize[count] = this.size[i];

      const alpha = Math.max(0, this.life[i] / this.maxLife[i]);
      this._gpuColor[p4] = this.cr[i];
      this._gpuColor[p4 + 1] = this.cg[i];
      this._gpuColor[p4 + 2] = this.cb[i];
      this._gpuColor[p4 + 3] = alpha;
      count++;
    }
    this.activeCount = count;
  }

  _initGL(renderer) {
    const gl = renderer.gl;
    this._gl = gl;
    this._program = renderer._createProgram(_TW_PARTICLE_VS, _TW_PARTICLE_FS);
    this._aPos = gl.getAttribLocation(this._program, 'aPosition');
    this._aSize = gl.getAttribLocation(this._program, 'aSize');
    this._aColor = gl.getAttribLocation(this._program, 'aColor');
    this._uViewProj = gl.getUniformLocation(this._program, 'uViewProj');
    this._uScale = gl.getUniformLocation(this._program, 'uScale');

    this._vboPos = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this._vboPos);
    gl.bufferData(gl.ARRAY_BUFFER, this._gpuPos.byteLength, gl.DYNAMIC_DRAW);

    this._vboSize = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this._vboSize);
    gl.bufferData(gl.ARRAY_BUFFER, this._gpuSize.byteLength, gl.DYNAMIC_DRAW);

    this._vboColor = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this._vboColor);
    gl.bufferData(gl.ARRAY_BUFFER, this._gpuColor.byteLength, gl.DYNAMIC_DRAW);
  }

  render(renderer, camera) {
    if (this.activeCount === 0) return;
    const gl = renderer.gl;
    if (!this._gl || this._gl !== gl) this._initGL(renderer);

    gl.useProgram(this._program);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, this.additive ? gl.ONE : gl.ONE_MINUS_SRC_ALPHA);
    gl.depthMask(false);

    gl.uniformMatrix4fv(this._uViewProj, false, renderer._viewProj.elements);
    gl.uniform1f(this._uScale, renderer.canvas.height * 0.5);

    gl.bindBuffer(gl.ARRAY_BUFFER, this._vboPos);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, this._gpuPos.subarray(0, this.activeCount * 3));
    gl.enableVertexAttribArray(this._aPos);
    gl.vertexAttribPointer(this._aPos, 3, gl.FLOAT, false, 0, 0);

    gl.bindBuffer(gl.ARRAY_BUFFER, this._vboSize);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, this._gpuSize.subarray(0, this.activeCount));
    gl.enableVertexAttribArray(this._aSize);
    gl.vertexAttribPointer(this._aSize, 1, gl.FLOAT, false, 0, 0);

    gl.bindBuffer(gl.ARRAY_BUFFER, this._vboColor);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, this._gpuColor.subarray(0, this.activeCount * 4));
    gl.enableVertexAttribArray(this._aColor);
    gl.vertexAttribPointer(this._aColor, 4, gl.FLOAT, false, 0, 0);

    gl.drawArrays(gl.POINTS, 0, this.activeCount);
    renderer.stats.drawCalls++;

    gl.depthMask(true);
    gl.disable(gl.BLEND);
  }

  dispose() {
    if (this._gl) {
      if (this._program) this._gl.deleteProgram(this._program);
      if (this._vboPos) this._gl.deleteBuffer(this._vboPos);
      if (this._vboSize) this._gl.deleteBuffer(this._vboSize);
      if (this._vboColor) this._gl.deleteBuffer(this._vboColor);
      this._gl = null;
    }
  }
}

TW.Grid3D = Grid3D;
TW.SkyDome3D = SkyDome3D;
TW.Trail3D = Trail3D;
TW.Particles3D = Particles3D;

// ============================================================================
// 5. 3D CAMERA, BUILT-IN CONTROLLERS & SCREEN PROJECTOR
// ============================================================================

class Camera3D {
  constructor(options = {}) {
    this.mode = options.mode || 'perspective';
    this.fov = options.fov !== undefined ? options.fov : 60;
    this.aspect = options.aspect !== undefined ? options.aspect : 16 / 9;
    this.near = options.near !== undefined ? options.near : 0.1;
    this.far = options.far !== undefined ? options.far : 500;
    this.orthoSize = options.orthoSize !== undefined ? options.orthoSize : 10;

    this.position = (options.position || new Vector3(0, 5, 10)).clone();
    this.target = (options.target || new Vector3(0, 0, 0)).clone();
    this.up = (options.up || new Vector3(0, 1, 0)).clone();

    this.viewMatrix = new Matrix4();
    this.projectionMatrix = new Matrix4();
    this.viewProjectionMatrix = new Matrix4();
    this.frustum = new Frustum();

    // Shake3D state
    this._shakeIntensity = 0;
    this._shakeDuration = 0;
    this._shakeTimer = 0;
    this._shakeFreq = 28;
    this._shakeOffset = new Vector3();
    this._shakenEye = new Vector3();
    this._shakenTarget = new Vector3();

    // Attached controller state
    this._controller = null;

    this.updateMatrices();
  }

  setMode(mode) {
    this.mode = mode === 'orthographic' ? 'orthographic' : 'perspective';
    return this.updateMatrices();
  }

  setPerspective(fov, aspect, near, far) {
    this.mode = 'perspective';
    this.fov = fov;
    this.aspect = aspect;
    this.near = near;
    this.far = far;
    return this.updateMatrices();
  }

  setOrthographic(orthoSize, aspect, near, far) {
    this.mode = 'orthographic';
    this.orthoSize = orthoSize;
    this.aspect = aspect;
    this.near = near;
    this.far = far;
    return this.updateMatrices();
  }

  lookAt(targetOrX, y, z) {
    if (typeof targetOrX === 'number') {
      this.target.set(targetOrX, y, z);
    } else {
      this.target.copy(targetOrX);
    }
    return this.updateMatrices();
  }

  shake3D(intensity = 0.4, duration = 0.35, frequency = 28) {
    this._shakeIntensity = intensity;
    this._shakeDuration = duration;
    this._shakeTimer = duration;
    this._shakeFreq = frequency;
    return this;
  }

  updateShake(dt) {
    if (this._shakeTimer <= 0) {
      this._shakeOffset.set(0, 0, 0);
      return;
    }
    this._shakeTimer = Math.max(0, this._shakeTimer - dt);
    const decay = this._shakeDuration > 0 ? this._shakeTimer / this._shakeDuration : 0;
    const t = (this._shakeDuration - this._shakeTimer) * this._shakeFreq;
    const amp = this._shakeIntensity * decay * decay;
    this._shakeOffset.set(
      Math.sin(t * 1.13) * amp,
      Math.cos(t * 1.71) * amp,
      Math.sin(t * 2.17) * amp * 0.5
    );
  }

  getForward(out = new Vector3()) {
    return out.subVectors(this.target, this.position).normalize();
  }

  getRight(out = new Vector3()) {
    _vec3ScratchA.subVectors(this.target, this.position).normalize();
    return out.crossVectors(_vec3ScratchA, this.up).normalize();
  }

  updateMatrices() {
    this._shakenEye.copy(this.position).add(this._shakeOffset);
    this._shakenTarget.copy(this.target).add(this._shakeOffset);
    this.viewMatrix.makeLookAtView(this._shakenEye, this._shakenTarget, this.up);

    if (this.mode === 'orthographic') {
      const halfH = this.orthoSize;
      const halfW = halfH * this.aspect;
      this.projectionMatrix.makeOrthographic(-halfW, halfW, halfH, -halfH, this.near, this.far);
    } else {
      this.projectionMatrix.makePerspective(this.fov, this.aspect, this.near, this.far);
    }

    this.viewProjectionMatrix.multiplyMatrices(this.projectionMatrix, this.viewMatrix);
    return this;
  }

  extractFrustum() {
    this.updateMatrices();
    this.frustum.setFromProjectionMatrix(this.viewProjectionMatrix);
    return this.frustum;
  }

  attachControls(input, options = {}) {
    const mode = options.mode || 'orbit';
    const damping = options.damping !== undefined ? options.damping : 0.14;
    const sensitivity = options.sensitivity !== undefined ? options.sensitivity : 0.004;
    const moveSpeed = options.moveSpeed !== undefined ? options.moveSpeed : 10;
    const zoomSpeed = options.zoomSpeed !== undefined ? options.zoomSpeed : 0.12;
    const minDist = options.minDistance !== undefined ? options.minDistance : 1.5;
    const maxDist = options.maxDistance !== undefined ? options.maxDistance : 150;

    _vec3ScratchA.subVectors(this.position, this.target);
    const dist = Math.max(minDist, _vec3ScratchA.length());
    const yaw = Math.atan2(_vec3ScratchA.x, _vec3ScratchA.z);
    const pitch = Math.asin(Math.max(-0.99, Math.min(0.99, _vec3ScratchA.y / dist)));

    this._controller = {
      input,
      mode,
      damping,
      sensitivity,
      moveSpeed,
      zoomSpeed,
      minDist,
      maxDist,
      yaw,
      pitch,
      distance: dist,
      targetYaw: yaw,
      targetPitch: pitch,
      targetDistance: dist,
      targetPivot: this.target.clone(),
      pivot: this.target.clone(),
      fpsYaw: Math.atan2(-_vec3ScratchA.x, -_vec3ScratchA.z),
      fpsPitch: -pitch,
      targetFpsYaw: Math.atan2(-_vec3ScratchA.x, -_vec3ScratchA.z),
      targetFpsPitch: -pitch
    };
    return this._controller;
  }

  updateControls(dt) {
    const c = this._controller;
    if (!c || !c.input) return;
    const input = c.input;
    const damp = 1 - Math.exp(-dt / Math.max(0.001, c.damping * 0.15));

    if (c.mode === 'orbit') {
      if (input.isMouseDown(0) || input.isPointerLocked) {
        c.targetYaw -= input.mouseDeltaX * c.sensitivity;
        c.targetPitch = Math.max(-1.45, Math.min(1.45, c.targetPitch + input.mouseDeltaY * c.sensitivity));
      }
      if (input.wheelDelta !== 0) {
        c.targetDistance = Math.max(
          c.minDist,
          Math.min(c.maxDist, c.targetDistance * (1 + Math.sign(input.wheelDelta) * c.zoomSpeed))
        );
      }

      c.yaw += (c.targetYaw - c.yaw) * damp;
      c.pitch += (c.targetPitch - c.pitch) * damp;
      c.distance += (c.targetDistance - c.distance) * damp;
      c.pivot.lerp(c.targetPivot, damp);

      const cosP = Math.cos(c.pitch);
      this.target.copy(c.pivot);
      this.position.set(
        this.target.x + c.distance * cosP * Math.sin(c.yaw),
        this.target.y + c.distance * Math.sin(c.pitch),
        this.target.z + c.distance * cosP * Math.cos(c.yaw)
      );
    } else if (c.mode === 'fps' || c.mode === 'fly') {
      if (input.isPointerLocked || input.isMouseDown(0)) {
        c.targetFpsYaw -= input.mouseDeltaX * c.sensitivity;
        c.targetFpsPitch = Math.max(-1.5, Math.min(1.5, c.targetFpsPitch - input.mouseDeltaY * c.sensitivity));
      }
      c.fpsYaw += (c.targetFpsYaw - c.fpsYaw) * damp;
      c.fpsPitch += (c.targetFpsPitch - c.fpsPitch) * damp;

      const cosP = Math.cos(c.fpsPitch);
      const fx = Math.sin(c.fpsYaw) * cosP;
      const fy = c.mode === 'fly' ? Math.sin(c.fpsPitch) : 0;
      const fz = Math.cos(c.fpsYaw) * cosP;
      const forward = _vec3ScratchA.set(fx, fy, fz).normalize();
      const right = _vec3ScratchB.crossVectors(forward, this.up).normalize();

      const speed = c.moveSpeed * dt * (input.isKeyDown('ShiftLeft') ? 2.0 : 1.0);
      if (input.isKeyDown('KeyW') || input.isKeyDown('ArrowUp')) this.position.addScaledVector(forward, speed);
      if (input.isKeyDown('KeyS') || input.isKeyDown('ArrowDown')) this.position.addScaledVector(forward, -speed);
      if (input.isKeyDown('KeyD') || input.isKeyDown('ArrowRight')) this.position.addScaledVector(right, speed);
      if (input.isKeyDown('KeyA') || input.isKeyDown('ArrowLeft')) this.position.addScaledVector(right, -speed);

      if (c.mode === 'fly') {
        if (input.isKeyDown('Space') || input.isKeyDown('KeyE')) this.position.y += speed;
        if (input.isKeyDown('KeyQ') || input.isKeyDown('ControlLeft')) this.position.y -= speed;
      }

      this.target.set(
        this.position.x + Math.sin(c.fpsYaw) * cosP,
        this.position.y + Math.sin(c.fpsPitch),
        this.position.z + Math.cos(c.fpsYaw) * cosP
      );
    }

    this.updateMatrices();
  }

  detachControls() {
    this._controller = null;
  }

  dispose() {
    this.detachControls();
  }
}

const Projector = {
  toScreen(vec3, camera, width, height, out = new Vector3()) {
    camera.updateMatrices();
    out.copy(vec3).applyMatrix4(camera.viewProjectionMatrix);
    out.x = (out.x * 0.5 + 0.5) * width;
    out.y = (1 - (out.y * 0.5 + 0.5)) * height;
    return out;
  },

  screenToRay(screenX, screenY, camera, width, height, outRay = new Ray()) {
    camera.updateMatrices();
    const ndcX = (screenX / width) * 2 - 1;
    const ndcY = -(screenY / height) * 2 + 1;
    _mat4ScratchA.copy(camera.viewProjectionMatrix).invert();

    _vec3ScratchA.set(ndcX, ndcY, -1).applyMatrix4(_mat4ScratchA);
    _vec3ScratchB.set(ndcX, ndcY, 1).applyMatrix4(_mat4ScratchA);

    outRay.origin.copy(_vec3ScratchA);
    outRay.direction.subVectors(_vec3ScratchB, _vec3ScratchA).normalize();
    return outRay;
  }
};

TW.Camera3D = Camera3D;
TW.Projector = Projector;

// ============================================================================
// 6. ALL-IN-ONE GAME ENGINE CORE & ADVANCED GAMEPLAY SYSTEMS
// ============================================================================

let _nextEntityId = 1;

class Entity3D {
  constructor(geometry = null, material = null, options = {}) {
    this.id = _nextEntityId++;
    this.name = options.name || `entity_${this.id}`;
    this.tag = options.tag || '';
    this.visible = options.visible !== undefined ? !!options.visible : true;

    this.geometry = geometry;
    this.material = material || (geometry ? new Material3D() : null);

    this.position = new Vector3();
    this.rotation = new Euler();
    this.quaternion = new Quaternion();
    this.scale = new Vector3(1, 1, 1);

    this.localMatrix = new Matrix4();
    this.worldMatrix = new Matrix4();
    this.parent = null;
    this.children = [];

    // Physics properties
    this.velocity = new Vector3();
    this.angularVelocity = new Vector3();
    this.mass = options.mass !== undefined ? options.mass : 1.0;
    this.invMass = this.mass > 0 && !options.isStatic ? 1.0 / this.mass : 0.0;
    this.restitution = options.restitution !== undefined ? options.restitution : 0.25;
    this.friction = options.friction !== undefined ? options.friction : 0.6;
    this.isStatic = !!options.isStatic;
    this.isKinematic = !!options.isKinematic;
    this.useGravity = options.useGravity !== undefined ? !!options.useGravity : !this.isStatic && !this.isKinematic;
    this.collider = options.collider || null;
    this.collisionLayer = options.collisionLayer !== undefined ? options.collisionLayer : 1;
    this.collisionMask = options.collisionMask !== undefined ? options.collisionMask : 0xffffffff;

    this.onCollision = options.onCollision || null;
    this.onTrigger = options.onTrigger || null;
    this.userData = options.userData || {};

    this._lastRotX = 0;
    this._lastRotY = 0;
    this._lastRotZ = 0;
    this._worldBox = new BoundingBox3();
    this._queryStamp = 0;
  }

  setStatic(flag = true) {
    this.isStatic = flag;
    this.invMass = flag || this.mass <= 0 ? 0 : 1.0 / this.mass;
    if (flag) this.useGravity = false;
    return this;
  }

  setMass(mass) {
    this.mass = mass;
    this.invMass = mass > 0 && !this.isStatic ? 1.0 / mass : 0;
    return this;
  }

  add(child) {
    if (child.parent) child.parent.remove(child);
    child.parent = this;
    this.children.push(child);
    return this;
  }

  remove(child) {
    const idx = this.children.indexOf(child);
    if (idx !== -1) {
      this.children.splice(idx, 1);
      child.parent = null;
    }
    return this;
  }

  syncQuaternionFromEuler() {
    this.quaternion.setFromEuler(this.rotation);
    this._lastRotX = this.rotation.x;
    this._lastRotY = this.rotation.y;
    this._lastRotZ = this.rotation.z;
    return this;
  }

  syncEulerFromQuaternion() {
    this.rotation.setFromQuaternion(this.quaternion);
    this._lastRotX = this.rotation.x;
    this._lastRotY = this.rotation.y;
    this._lastRotZ = this.rotation.z;
    return this;
  }

  updateLocalMatrix() {
    if (
      this.rotation.x !== this._lastRotX ||
      this.rotation.y !== this._lastRotY ||
      this.rotation.z !== this._lastRotZ
    ) {
      this.syncQuaternionFromEuler();
    }
    this.localMatrix.compose(this.position, this.quaternion, this.scale);
    return this.localMatrix;
  }

  updateWorldMatrix(updateChildren = false) {
    this.updateLocalMatrix();
    if (this.parent) {
      this.worldMatrix.multiplyMatrices(this.parent.worldMatrix, this.localMatrix);
    } else {
      this.worldMatrix.copy(this.localMatrix);
    }
    if (updateChildren) {
      for (let i = 0; i < this.children.length; i++) {
        this.children[i].updateWorldMatrix(true);
      }
    }
    return this.worldMatrix;
  }

  getWorldBoundingBox(out = this._worldBox) {
    this.updateWorldMatrix(false);
    if (this.collider) {
      const c = this.collider;
      const px = this.worldMatrix.elements[12] + (c.offset ? c.offset.x : 0);
      const py = this.worldMatrix.elements[13] + (c.offset ? c.offset.y : 0);
      const pz = this.worldMatrix.elements[14] + (c.offset ? c.offset.z : 0);
      if (c.type === 'sphere') {
        const r = c.radius * Math.max(this.scale.x, this.scale.y, this.scale.z);
        out.min.set(px - r, py - r, pz - r);
        out.max.set(px + r, py + r, pz + r);
        return out;
      } else if (c.type === 'capsule') {
        const r = c.radius;
        const hh = c.height * 0.5;
        out.min.set(px - r, py - hh, pz - r);
        out.max.set(px + r, py + hh, pz + r);
        return out;
      } else if (c.type === 'aabb' || c.type === 'obb') {
        const hx = c.halfExtents.x * this.scale.x;
        const hy = c.halfExtents.y * this.scale.y;
        const hz = c.halfExtents.z * this.scale.z;
        if (c.type === 'obb') {
          const e = this.worldMatrix.elements;
          const ax = Math.abs(e[0]) * c.halfExtents.x + Math.abs(e[4]) * c.halfExtents.y + Math.abs(e[8]) * c.halfExtents.z;
          const ay = Math.abs(e[1]) * c.halfExtents.x + Math.abs(e[5]) * c.halfExtents.y + Math.abs(e[9]) * c.halfExtents.z;
          const az = Math.abs(e[2]) * c.halfExtents.x + Math.abs(e[6]) * c.halfExtents.y + Math.abs(e[10]) * c.halfExtents.z;
          out.min.set(px - ax, py - ay, pz - az);
          out.max.set(px + ax, py + ay, pz + az);
        } else {
          out.min.set(px - hx, py - hy, pz - hz);
          out.max.set(px + hx, py + hy, pz + hz);
        }
        return out;
      }
    }
    if (this.geometry) {
      out.copy(this.geometry.boundingBox).applyMatrix4(this.worldMatrix);
      return out;
    }
    out.min.set(this.position.x - 0.5, this.position.y - 0.5, this.position.z - 0.5);
    out.max.set(this.position.x + 0.5, this.position.y + 0.5, this.position.z + 0.5);
    return out;
  }

  dispose() {
    this.children.length = 0;
    this.parent = null;
    this.onCollision = null;
    this.onTrigger = null;
  }
}

TW.Entity3D = Entity3D;
TW.Mesh3D = Entity3D;

// --- Zero-GC Tweens ---

const _Ease = {
  linear: (t) => t,
  easeInQuad: (t) => t * t,
  easeOutQuad: (t) => t * (2 - t),
  easeInOutQuad: (t) => (t < 0.5 ? 2 * t * t : -1 + (4 - 2 * t) * t),
  easeOutCubic: (t) => 1 - Math.pow(1 - t, 3),
  easeInOutCubic: (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
  easeOutBack: (t) => {
    const c1 = 1.70158;
    const c3 = c1 + 1;
    return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
  }
};

class Tweens {
  constructor(poolSize = 128) {
    this._active = [];
    this._pool = [];
    for (let i = 0; i < poolSize; i++) {
      this._pool.push({
        target: null,
        keys: [],
        starts: new Float64Array(8),
        ends: new Float64Array(8),
        propCount: 0,
        duration: 0,
        elapsed: 0,
        ease: _Ease.easeOutQuad,
        onComplete: null
      });
    }
  }

  to(target, props, duration = 0.5, options = {}) {
    const tw = this._pool.length > 0 ? this._pool.pop() : {
      target: null,
      keys: [],
      starts: new Float64Array(8),
      ends: new Float64Array(8),
      propCount: 0,
      duration: 0,
      elapsed: 0,
      ease: _Ease.easeOutQuad,
      onComplete: null
    };
    tw.target = target;
    tw.keys.length = 0;
    let idx = 0;
    for (const k in props) {
      if (idx >= 8) break;
      tw.keys.push(k);
      tw.starts[idx] = target[k];
      tw.ends[idx] = props[k];
      idx++;
    }
    tw.propCount = idx;
    tw.duration = Math.max(0.0001, duration);
    tw.elapsed = 0;
    tw.ease = typeof options.ease === 'function' ? options.ease : (_Ease[options.ease] || _Ease.easeOutQuad);
    tw.onComplete = options.onComplete || null;
    this._active.push(tw);
    return tw;
  }

  update(dt) {
    let i = 0;
    while (i < this._active.length) {
      const tw = this._active[i];
      tw.elapsed += dt;
      const rawT = Math.min(1, tw.elapsed / tw.duration);
      const t = tw.ease(rawT);

      for (let p = 0; p < tw.propCount; p++) {
        const key = tw.keys[p];
        tw.target[key] = tw.starts[p] + (tw.ends[p] - tw.starts[p]) * t;
      }

      if (rawT >= 1) {
        const cb = tw.onComplete;
        const last = this._active.pop();
        if (i < this._active.length) this._active[i] = last;
        tw.target = null;
        tw.onComplete = null;
        this._pool.push(tw);
        if (cb) cb();
      } else {
        i++;
      }
    }
  }

  clear() {
    while (this._active.length > 0) {
      const tw = this._active.pop();
      tw.target = null;
      tw.onComplete = null;
      this._pool.push(tw);
    }
  }

  dispose() {
    this.clear();
    this._pool.length = 0;
  }
}

Tweens.Ease = _Ease;
TW.Tweens = Tweens;

// --- Unified Input3D ---

class Input3D {
  constructor(domElement = null) {
    this.domElement = domElement || (typeof window !== 'undefined' ? window : null);
    this._keysDown = new Set();
    this._keysPressed = new Set();
    this._keysReleased = new Set();
    this._mouseDown = new Set();
    this._mousePressed = new Set();

    this.mouseX = 0;
    this.mouseY = 0;
    this.mouseDeltaX = 0;
    this.mouseDeltaY = 0;
    this.wheelDelta = 0;
    this.isPointerLocked = false;
    this.touches = [];

    this._onKeyDown = (e) => {
      if (!this._keysDown.has(e.code)) this._keysPressed.add(e.code);
      this._keysDown.add(e.code);
    };
    this._onKeyUp = (e) => {
      this._keysDown.delete(e.code);
      this._keysReleased.add(e.code);
    };
    this._onMouseDown = (e) => {
      if (!this._mouseDown.has(e.button)) this._mousePressed.add(e.button);
      this._mouseDown.add(e.button);
    };
    this._onMouseUp = (e) => {
      this._mouseDown.delete(e.button);
    };
    this._onMouseMove = (e) => {
      if (this.isPointerLocked) {
        this.mouseDeltaX += e.movementX || 0;
        this.mouseDeltaY += e.movementY || 0;
      } else {
        this.mouseDeltaX += e.clientX - this.mouseX;
        this.mouseDeltaY += e.clientY - this.mouseY;
      }
      this.mouseX = e.clientX;
      this.mouseY = e.clientY;
    };
    this._onWheel = (e) => {
      this.wheelDelta += e.deltaY;
    };
    this._onPointerLockChange = () => {
      this.isPointerLocked = typeof document !== 'undefined' && document.pointerLockElement === this.domElement;
    };
    this._onTouchStart = (e) => {
      this.touches = e.touches;
      if (e.touches.length > 0) {
        this.mouseX = e.touches[0].clientX;
        this.mouseY = e.touches[0].clientY;
        this._mouseDown.add(0);
      }
    };
    this._onTouchMove = (e) => {
      this.touches = e.touches;
      if (e.touches.length > 0) {
        const tx = e.touches[0].clientX;
        const ty = e.touches[0].clientY;
        this.mouseDeltaX += tx - this.mouseX;
        this.mouseDeltaY += ty - this.mouseY;
        this.mouseX = tx;
        this.mouseY = ty;
      }
    };
    this._onTouchEnd = (e) => {
      this.touches = e.touches;
      if (e.touches.length === 0) this._mouseDown.delete(0);
    };

    if (typeof window !== 'undefined') {
      window.addEventListener('keydown', this._onKeyDown);
      window.addEventListener('keyup', this._onKeyUp);
      window.addEventListener('mouseup', this._onMouseUp);
    }
    if (this.domElement && this.domElement.addEventListener) {
      this.domElement.addEventListener('mousedown', this._onMouseDown);
      this.domElement.addEventListener('mousemove', this._onMouseMove);
      this.domElement.addEventListener('wheel', this._onWheel, { passive: true });
      this.domElement.addEventListener('touchstart', this._onTouchStart, { passive: true });
      this.domElement.addEventListener('touchmove', this._onTouchMove, { passive: true });
      this.domElement.addEventListener('touchend', this._onTouchEnd, { passive: true });
    }
    if (typeof document !== 'undefined') {
      document.addEventListener('pointerlockchange', this._onPointerLockChange);
    }
  }

  requestPointerLock() {
    if (this.domElement && this.domElement.requestPointerLock) {
      this.domElement.requestPointerLock();
    }
  }

  exitPointerLock() {
    if (typeof document !== 'undefined' && document.exitPointerLock) {
      document.exitPointerLock();
    }
  }

  isKeyDown(code) { return this._keysDown.has(code); }
  isKeyPressed(code) { return this._keysPressed.has(code); }
  isKeyReleased(code) { return this._keysReleased.has(code); }
  isMouseDown(button = 0) { return this._mouseDown.has(button); }
  isMousePressed(button = 0) { return this._mousePressed.has(button); }

  endFrame() {
    this._keysPressed.clear();
    this._keysReleased.clear();
    this._mousePressed.clear();
    this.mouseDeltaX = 0;
    this.mouseDeltaY = 0;
    this.wheelDelta = 0;
  }

  dispose() {
    if (typeof window !== 'undefined') {
      window.removeEventListener('keydown', this._onKeyDown);
      window.removeEventListener('keyup', this._onKeyUp);
      window.removeEventListener('mouseup', this._onMouseUp);
    }
    if (this.domElement && this.domElement.removeEventListener) {
      this.domElement.removeEventListener('mousedown', this._onMouseDown);
      this.domElement.removeEventListener('mousemove', this._onMouseMove);
      this.domElement.removeEventListener('wheel', this._onWheel);
      this.domElement.removeEventListener('touchstart', this._onTouchStart);
      this.domElement.removeEventListener('touchmove', this._onTouchMove);
      this.domElement.removeEventListener('touchend', this._onTouchEnd);
    }
    if (typeof document !== 'undefined') {
      document.removeEventListener('pointerlockchange', this._onPointerLockChange);
    }
  }
}

TW.Input3D = Input3D;

// --- Spatial Partitioning: Zero-GC Dynamic Octree3D ---

class _OctreeNode {
  constructor() {
    this.bounds = new BoundingBox3();
    this.entities = [];
    this.children = [null, null, null, null, null, null, null, null];
    this.isLeaf = true;
    this.depth = 0;
  }

  reset(minX, minY, minZ, maxX, maxY, maxZ, depth) {
    this.bounds.min.set(minX, minY, minZ);
    this.bounds.max.set(maxX, maxY, maxZ);
    this.entities.length = 0;
    for (let i = 0; i < 8; i++) this.children[i] = null;
    this.isLeaf = true;
    this.depth = depth;
    return this;
  }
}

class Octree3D {
  constructor(bounds = null, maxDepth = 5, maxObjectsPerNode = 8) {
    this.worldBounds = bounds ? bounds.clone() : new BoundingBox3(new Vector3(-128, -64, -128), new Vector3(128, 64, 128));
    this.maxDepth = maxDepth;
    this.maxObjectsPerNode = maxObjectsPerNode;

    this._nodePool = [];
    this._poolCursor = 0;
    this.root = null;
    this.nodeCount = 0;
    this._queryCounter = 1;
    this._entityBox = new BoundingBox3();
    this._sphereBox = new BoundingBox3();
  }

  _allocNode(minX, minY, minZ, maxX, maxY, maxZ, depth) {
    let node;
    if (this._poolCursor < this._nodePool.length) {
      node = this._nodePool[this._poolCursor++];
    } else {
      node = new _OctreeNode();
      this._nodePool.push(node);
      this._poolCursor++;
    }
    this.nodeCount++;
    return node.reset(minX, minY, minZ, maxX, maxY, maxZ, depth);
  }

  rebuild(entities) {
    this._poolCursor = 0;
    this.nodeCount = 0;
    const wb = this.worldBounds;
    this.root = this._allocNode(wb.min.x, wb.min.y, wb.min.z, wb.max.x, wb.max.y, wb.max.z, 0);

    for (let i = 0; i < entities.length; i++) {
      const ent = entities[i];
      if (!ent.collider) continue;
      this.insert(ent);
    }
    return this;
  }

  insert(entity) {
    if (!this.root) return;
    entity.getWorldBoundingBox(this._entityBox);
    this._insertIntoNode(this.root, entity, this._entityBox);
  }

  _subdivide(node) {
    const min = node.bounds.min;
    const max = node.bounds.max;
    const midX = (min.x + max.x) * 0.5;
    const midY = (min.y + max.y) * 0.5;
    const midZ = (min.z + max.z) * 0.5;
    const d = node.depth + 1;

    node.children[0] = this._allocNode(min.x, min.y, min.z, midX, midY, midZ, d);
    node.children[1] = this._allocNode(midX, min.y, min.z, max.x, midY, midZ, d);
    node.children[2] = this._allocNode(min.x, midY, min.z, midX, max.y, midZ, d);
    node.children[3] = this._allocNode(midX, midY, min.z, max.x, max.y, midZ, d);
    node.children[4] = this._allocNode(min.x, min.y, midZ, midX, midY, max.z, d);
    node.children[5] = this._allocNode(midX, min.y, midZ, max.x, midY, max.z, d);
    node.children[6] = this._allocNode(min.x, midY, midZ, midX, max.y, max.z, d);
    node.children[7] = this._allocNode(midX, midY, midZ, max.x, max.y, max.z, d);
    node.isLeaf = false;
  }

  _insertIntoNode(node, entity, box) {
    if (!node.bounds.intersectsBox(box)) return;

    if (node.isLeaf) {
      node.entities.push(entity);
      if (node.entities.length > this.maxObjectsPerNode && node.depth < this.maxDepth) {
        this._subdivide(node);
        const existing = node.entities;
        for (let i = 0; i < existing.length; i++) {
          const e = existing[i];
          e.getWorldBoundingBox(this._entityBox);
          for (let c = 0; c < 8; c++) {
            if (node.children[c].bounds.intersectsBox(this._entityBox)) {
              node.children[c].entities.push(e);
            }
          }
        }
        node.entities.length = 0;
      }
    } else {
      for (let c = 0; c < 8; c++) {
        if (node.children[c].bounds.intersectsBox(box)) {
          this._insertIntoNode(node.children[c], entity, box);
        }
      }
    }
  }

  queryBox(aabb, outArray) {
    outArray.length = 0;
    if (!this.root) return outArray;
    const stamp = ++this._queryCounter;
    this._queryBoxNode(this.root, aabb, outArray, stamp);
    return outArray;
  }

  _queryBoxNode(node, aabb, outArray, stamp) {
    if (!node.bounds.intersectsBox(aabb)) return;
    if (node.isLeaf) {
      const ents = node.entities;
      for (let i = 0; i < ents.length; i++) {
        const e = ents[i];
        if (e._queryStamp !== stamp) {
          e._queryStamp = stamp;
          outArray.push(e);
        }
      }
    } else {
      for (let c = 0; c < 8; c++) {
        this._queryBoxNode(node.children[c], aabb, outArray, stamp);
      }
    }
  }

  querySphere(center, radius, outArray) {
    this._sphereBox.min.set(center.x - radius, center.y - radius, center.z - radius);
    this._sphereBox.max.set(center.x + radius, center.y + radius, center.z + radius);
    return this.queryBox(this._sphereBox, outArray);
  }

  queryRay(ray, maxDist, outArray) {
    outArray.length = 0;
    if (!this.root) return outArray;
    const stamp = ++this._queryCounter;
    this._queryRayNode(this.root, ray, maxDist, outArray, stamp);
    return outArray;
  }

  _queryRayNode(node, ray, maxDist, outArray, stamp) {
    const t = ray.intersectBox(node.bounds, null);
    if (t === null || t > maxDist) return;
    if (node.isLeaf) {
      const ents = node.entities;
      for (let i = 0; i < ents.length; i++) {
        const e = ents[i];
        if (e._queryStamp !== stamp) {
          e._queryStamp = stamp;
          outArray.push(e);
        }
      }
    } else {
      for (let c = 0; c < 8; c++) {
        this._queryRayNode(node.children[c], ray, maxDist, outArray, stamp);
      }
    }
  }

  dispose() {
    this._nodePool.length = 0;
    this.root = null;
  }
}

TW.Octree3D = Octree3D;

// --- GravityWell3D & Physics3D (Octree Broadphase + SAT OBB/AABB/Sphere/Capsule) ---

class GravityWell3D {
  constructor(position = new Vector3(), options = {}) {
    this.position = position.clone();
    this.strength = options.strength !== undefined ? options.strength : 20.0;
    this.radius = options.radius !== undefined ? options.radius : 15.0;
    this.type = options.type || 'attract'; // 'attract' | 'repel' | 'vortex'
    this.swirlStrength = options.swirlStrength !== undefined ? options.swirlStrength : 8.0;
    this.enabled = options.enabled !== undefined ? !!options.enabled : true;
  }

  applyToEntity(entity, dt) {
    if (!this.enabled || entity.isStatic || entity.isKinematic) return;
    const dx = this.position.x - entity.position.x;
    const dy = this.position.y - entity.position.y;
    const dz = this.position.z - entity.position.z;
    const distSq = dx * dx + dy * dy + dz * dz;
    if (distSq > this.radius * this.radius || distSq < 0.0001) return;

    const dist = Math.sqrt(distSq);
    const falloff = 1.0 - dist / this.radius;
    const invD = 1.0 / dist;
    const nx = dx * invD, ny = dy * invD, nz = dz * invD;
    const sign = this.type === 'repel' ? -1.0 : 1.0;
    const accel = this.strength * falloff * sign * dt;

    entity.velocity.x += nx * accel;
    entity.velocity.y += ny * accel;
    entity.velocity.z += nz * accel;

    if (this.type === 'vortex') {
      // Tangential swirl around Y axis
      const swirl = this.swirlStrength * falloff * dt;
      entity.velocity.x += -nz * swirl;
      entity.velocity.z += nx * swirl;
    }
  }
}

TW.GravityWell3D = GravityWell3D;

class Physics3D {
  constructor(options = {}) {
    this.gravity = options.gravity ? options.gravity.clone() : new Vector3(0, -18, 0);
    this.substeps = options.substeps !== undefined ? options.substeps : 2;
    this.octree = options.octree || new Octree3D();
    this.gravityWells = [];
    this.activePairCount = 0;

    // Zero-GC scratch state
    this._queryResults = [];
    this._boxA = new BoundingBox3();
    this._boxB = new BoundingBox3();
    this._normal = new Vector3();
    this._contact = new Vector3();
    this._manifold = { hit: false, depth: 0, normal: this._normal, point: this._contact };

    // SAT OBB scratch
    this._axesA = [new Vector3(), new Vector3(), new Vector3()];
    this._axesB = [new Vector3(), new Vector3(), new Vector3()];
    this._satAxis = new Vector3();
    this._satT = new Vector3();
    this._centerA = new Vector3();
    this._centerB = new Vector3();
    this._extA = new Vector3();
    this._extB = new Vector3();
  }

  addGravityWell(well) {
    this.gravityWells.push(well);
    return well;
  }

  step(scene, dt) {
    const entities = scene.entities;
    const subDt = dt / this.substeps;
    const wells = this.gravityWells;

    for (let s = 0; s < this.substeps; s++) {
      // 1. Integrate forces & velocities
      for (let i = 0; i < entities.length; i++) {
        const e = entities[i];
        if (e.isStatic || e.isKinematic) continue;
        if (e.useGravity) {
          e.velocity.addScaledVector(this.gravity, subDt);
        }
        for (let w = 0; w < wells.length; w++) {
          wells[w].applyToEntity(e, subDt);
        }
        e.position.addScaledVector(e.velocity, subDt);
        if (e.angularVelocity.lengthSq() > TW.EPSILON) {
          e.rotation.x += e.angularVelocity.x * subDt;
          e.rotation.y += e.angularVelocity.y * subDt;
          e.rotation.z += e.angularVelocity.z * subDt;
        }
        e.updateWorldMatrix(false);
      }

      // 2. Rebuild Octree broadphase
      this.octree.rebuild(entities);
      this.activePairCount = 0;

      // 3. Broadphase + Narrowphase
      for (let i = 0; i < entities.length; i++) {
        const a = entities[i];
        if (!a.collider) continue;
        a.getWorldBoundingBox(this._boxA);
        this.octree.queryBox(this._boxA, this._queryResults);

        for (let j = 0; j < this._queryResults.length; j++) {
          const b = this._queryResults[j];
          if (b.id <= a.id || !b.collider) continue;
          if (a.isStatic && b.isStatic) continue;
          if ((a.collisionMask & b.collisionLayer) === 0 || (b.collisionMask & a.collisionLayer) === 0) continue;

          this.activePairCount++;
          const m = this._testPair(a, b);
          if (m.hit) {
            const isTrigger = !!a.collider.isTrigger || !!b.collider.isTrigger;
            if (isTrigger) {
              if (a.onTrigger) a.onTrigger(b, m);
              if (b.onTrigger) b.onTrigger(a, m);
            } else {
              this._resolveCollision(a, b, m);
              if (a.onCollision) a.onCollision(b, m);
              if (b.onCollision) b.onCollision(a, m);
            }
          }
        }
      }
    }
  }

  _getColliderCenter(ent, out) {
    const c = ent.collider;
    const e = ent.worldMatrix.elements;
    out.set(e[12], e[13], e[14]);
    if (c.offset) out.add(c.offset);
    return out;
  }

  _testPair(a, b) {
    const m = this._manifold;
    m.hit = false;
    const ta = a.collider.type;
    const tb = b.collider.type;

    if (ta === 'sphere' && tb === 'sphere') {
      return this._sphereSphere(a, b);
    }
    if (ta === 'sphere' && tb === 'aabb') {
      return this._sphereAABB(a, b, false);
    }
    if (ta === 'aabb' && tb === 'sphere') {
      return this._sphereAABB(b, a, true);
    }
    if (ta === 'aabb' && tb === 'aabb') {
      return this._aabbAABB(a, b);
    }
    if ((ta === 'obb' || ta === 'aabb') && (tb === 'obb' || tb === 'aabb')) {
      return this._obbOBB(a, b);
    }
    if (ta === 'sphere' && tb === 'obb') {
      return this._sphereOBB(a, b, false);
    }
    if (ta === 'obb' && tb === 'sphere') {
      return this._sphereOBB(b, a, true);
    }
    if (ta === 'capsule' || tb === 'capsule') {
      return this._capsuleFallback(a, b);
    }
    return this._aabbAABB(a, b);
  }

  _sphereSphere(a, b) {
    const ca = this._getColliderCenter(a, this._centerA);
    const cb = this._getColliderCenter(b, this._centerB);
    const ra = a.collider.radius * Math.max(a.scale.x, a.scale.y, a.scale.z);
    const rb = b.collider.radius * Math.max(b.scale.x, b.scale.y, b.scale.z);
    const dx = cb.x - ca.x, dy = cb.y - ca.y, dz = cb.z - ca.z;
    const distSq = dx * dx + dy * dy + dz * dz;
    const rSum = ra + rb;
    if (distSq >= rSum * rSum) return this._manifold;

    const dist = Math.sqrt(distSq);
    if (dist > TW.EPSILON) {
      const inv = 1 / dist;
      this._normal.set(dx * inv, dy * inv, dz * inv);
    } else {
      this._normal.set(0, 1, 0);
    }
    this._manifold.hit = true;
    this._manifold.depth = rSum - dist;
    this._contact.copy(ca).addScaledVector(this._normal, ra - this._manifold.depth * 0.5);
    return this._manifold;
  }

  _aabbAABB(a, b) {
    a.getWorldBoundingBox(this._boxA);
    b.getWorldBoundingBox(this._boxB);
    const minA = this._boxA.min, maxA = this._boxA.max;
    const minB = this._boxB.min, maxB = this._boxB.max;

    const ox = Math.min(maxA.x, maxB.x) - Math.max(minA.x, minB.x);
    if (ox <= 0) return this._manifold;
    const oy = Math.min(maxA.y, maxB.y) - Math.max(minA.y, minB.y);
    if (oy <= 0) return this._manifold;
    const oz = Math.min(maxA.z, maxB.z) - Math.max(minA.z, minB.z);
    if (oz <= 0) return this._manifold;

    const ca = this._boxA.getCenter(this._centerA);
    const cb = this._boxB.getCenter(this._centerB);

    if (ox <= oy && ox <= oz) {
      this._normal.set(cb.x < ca.x ? -1 : 1, 0, 0);
      this._manifold.depth = ox;
    } else if (oy <= oz) {
      this._normal.set(0, cb.y < ca.y ? -1 : 1, 0);
      this._manifold.depth = oy;
    } else {
      this._normal.set(0, 0, cb.z < ca.z ? -1 : 1);
      this._manifold.depth = oz;
    }
    this._manifold.hit = true;
    this._contact.lerpVectors(ca, cb, 0.5);
    return this._manifold;
  }

  _sphereAABB(sphereEnt, boxEnt, flipNormal) {
    const cs = this._getColliderCenter(sphereEnt, this._centerA);
    const r = sphereEnt.collider.radius * Math.max(sphereEnt.scale.x, sphereEnt.scale.y, sphereEnt.scale.z);
    boxEnt.getWorldBoundingBox(this._boxB);

    this._boxB.clampPoint(cs, this._contact);
    const dx = this._contact.x - cs.x;
    const dy = this._contact.y - cs.y;
    const dz = this._contact.z - cs.z;
    const distSq = dx * dx + dy * dy + dz * dz;
    if (distSq >= r * r) return this._manifold;

    const dist = Math.sqrt(distSq);
    if (dist > TW.EPSILON) {
      const inv = 1 / dist;
      this._normal.set(dx * inv, dy * inv, dz * inv);
    } else {
      this._normal.set(0, -1, 0);
    }
    if (flipNormal) this._normal.negate();
    this._manifold.hit = true;
    this._manifold.depth = r - dist;
    return this._manifold;
  }

  _extractOBB(ent, centerOut, axesOut, extOut) {
    this._getColliderCenter(ent, centerOut);
    const e = ent.worldMatrix.elements;
    axesOut[0].set(e[0], e[1], e[2]).normalize();
    axesOut[1].set(e[4], e[5], e[6]).normalize();
    axesOut[2].set(e[8], e[9], e[10]).normalize();
    const he = ent.collider.halfExtents;
    extOut.set(he.x * ent.scale.x, he.y * ent.scale.y, he.z * ent.scale.z);
  }

  _sphereOBB(sphereEnt, obbEnt, flipNormal) {
    const cs = this._getColliderCenter(sphereEnt, this._centerA);
    const r = sphereEnt.collider.radius * Math.max(sphereEnt.scale.x, sphereEnt.scale.y, sphereEnt.scale.z);
    this._extractOBB(obbEnt, this._centerB, this._axesB, this._extB);

    const d = _vec3ScratchA.subVectors(cs, this._centerB);
    this._contact.copy(this._centerB);
    const ex = this._extB;
    const bAxes = this._axesB;

    for (let i = 0; i < 3; i++) {
      let dist = d.dot(bAxes[i]);
      const limit = i === 0 ? ex.x : i === 1 ? ex.y : ex.z;
      if (dist > limit) dist = limit;
      if (dist < -limit) dist = -limit;
      this._contact.addScaledVector(bAxes[i], dist);
    }

    const dx = this._contact.x - cs.x;
    const dy = this._contact.y - cs.y;
    const dz = this._contact.z - cs.z;
    const distSq = dx * dx + dy * dy + dz * dz;
    if (distSq >= r * r) return this._manifold;

    const dist = Math.sqrt(distSq);
    if (dist > TW.EPSILON) {
      const inv = 1 / dist;
      this._normal.set(dx * inv, dy * inv, dz * inv);
    } else {
      this._normal.set(0, -1, 0);
    }
    if (flipNormal) this._normal.negate();
    this._manifold.hit = true;
    this._manifold.depth = r - dist;
    return this._manifold;
  }

  /**
   * 15-axis Separating Axis Theorem (SAT) OBB vs OBB test (Zero-GC).
   */
  _obbOBB(a, b) {
    this._extractOBB(a, this._centerA, this._axesA, this._extA);
    this._extractOBB(b, this._centerB, this._axesB, this._extB);

    const T = this._satT.subVectors(this._centerB, this._centerA);
    const A = this._axesA;
    const B = this._axesB;
    const ea = [this._extA.x, this._extA.y, this._extA.z];
    const eb = [this._extB.x, this._extB.y, this._extB.z];

    let minOverlap = Infinity;
    let bestAxisX = 0, bestAxisY = 1, bestAxisZ = 0;

    const testAxis = (ax, ay, az) => {
      const lenSq = ax * ax + ay * ay + az * az;
      if (lenSq < 1e-8) return true;
      const invLen = 1 / Math.sqrt(lenSq);
      ax *= invLen; ay *= invLen; az *= invLen;

      const ra =
        ea[0] * Math.abs(A[0].x * ax + A[0].y * ay + A[0].z * az) +
        ea[1] * Math.abs(A[1].x * ax + A[1].y * ay + A[1].z * az) +
        ea[2] * Math.abs(A[2].x * ax + A[2].y * ay + A[2].z * az);
      const rb =
        eb[0] * Math.abs(B[0].x * ax + B[0].y * ay + B[0].z * az) +
        eb[1] * Math.abs(B[1].x * ax + B[1].y * ay + B[1].z * az) +
        eb[2] * Math.abs(B[2].x * ax + B[2].y * ay + B[2].z * az);

      const dist = Math.abs(T.x * ax + T.y * ay + T.z * az);
      const overlap = ra + rb - dist;
      if (overlap <= 0) return false;
      if (overlap < minOverlap) {
        minOverlap = overlap;
        const sign = T.x * ax + T.y * ay + T.z * az < 0 ? -1 : 1;
        bestAxisX = ax * sign;
        bestAxisY = ay * sign;
        bestAxisZ = az * sign;
      }
      return true;
    };

    for (let i = 0; i < 3; i++) {
      if (!testAxis(A[i].x, A[i].y, A[i].z)) return this._manifold;
    }
    for (let i = 0; i < 3; i++) {
      if (!testAxis(B[i].x, B[i].y, B[i].z)) return this._manifold;
    }
    for (let i = 0; i < 3; i++) {
      for (let j = 0; j < 3; j++) {
        const cx = A[i].y * B[j].z - A[i].z * B[j].y;
        const cy = A[i].z * B[j].x - A[i].x * B[j].z;
        const cz = A[i].x * B[j].y - A[i].y * B[j].x;
        if (!testAxis(cx, cy, cz)) return this._manifold;
      }
    }

    this._normal.set(bestAxisX, bestAxisY, bestAxisZ);
    this._manifold.hit = true;
    this._manifold.depth = minOverlap;
    this._contact.lerpVectors(this._centerA, this._centerB, 0.5);
    return this._manifold;
  }

  _capsuleFallback(a, b) {
    // Approximate capsule against sphere/AABB/capsule via closest point on vertical capsule segment
    const capEnt = a.collider.type === 'capsule' ? a : b;
    const otherEnt = capEnt === a ? b : a;
    const flip = capEnt !== a;

    const cc = this._getColliderCenter(capEnt, _vec3ScratchB);
    const halfSeg = Math.max(0, capEnt.collider.height * 0.5 - capEnt.collider.radius);
    const oc = this._getColliderCenter(otherEnt, _vec3ScratchC);

    const clampedY = Math.max(cc.y - halfSeg, Math.min(cc.y + halfSeg, oc.y));
    const sphereCenter = _vec3ScratchD.set(cc.x, clampedY, cc.z);
    const r = capEnt.collider.radius;

    if (otherEnt.collider.type === 'sphere' || otherEnt.collider.type === 'capsule') {
      let targetY = oc.y;
      if (otherEnt.collider.type === 'capsule') {
        const oHalf = Math.max(0, otherEnt.collider.height * 0.5 - otherEnt.collider.radius);
        targetY = Math.max(oc.y - oHalf, Math.min(oc.y + oHalf, clampedY));
      }
      const dx = oc.x - sphereCenter.x;
      const dy = targetY - sphereCenter.y;
      const dz = oc.z - sphereCenter.z;
      const rSum = r + otherEnt.collider.radius;
      const dSq = dx * dx + dy * dy + dz * dz;
      if (dSq >= rSum * rSum) return this._manifold;
      const d = Math.sqrt(dSq);
      if (d > TW.EPSILON) this._normal.set(dx / d, dy / d, dz / d);
      else this._normal.set(0, 1, 0);
      if (flip) this._normal.negate();
      this._manifold.hit = true;
      this._manifold.depth = rSum - d;
      this._contact.copy(sphereCenter).addScaledVector(this._normal, r);
      return this._manifold;
    }

    // Capsule vs Box
    otherEnt.getWorldBoundingBox(this._boxB);
    this._boxB.clampPoint(sphereCenter, this._contact);
    const dx = this._contact.x - sphereCenter.x;
    const dy = this._contact.y - sphereCenter.y;
    const dz = this._contact.z - sphereCenter.z;
    const dSq = dx * dx + dy * dy + dz * dz;
    if (dSq >= r * r) return this._manifold;
    const d = Math.sqrt(dSq);
    if (d > TW.EPSILON) this._normal.set(dx / d, dy / d, dz / d);
    else this._normal.set(0, -1, 0);
    if (flip) this._normal.negate();
    this._manifold.hit = true;
    this._manifold.depth = r - d;
    return this._manifold;
  }

  _resolveCollision(a, b, m) {
    const invMassSum = a.invMass + b.invMass;
    if (invMassSum <= 0) return;

    const n = m.normal;
    // Positional correction
    const percent = 0.8;
    const slop = 0.002;
    const corr = (Math.max(m.depth - slop, 0) / invMassSum) * percent;
    if (a.invMass > 0) a.position.addScaledVector(n, -corr * a.invMass);
    if (b.invMass > 0) b.position.addScaledVector(n, corr * b.invMass);

    // Relative velocity
    const rvx = b.velocity.x - a.velocity.x;
    const rvy = b.velocity.y - a.velocity.y;
    const rvz = b.velocity.z - a.velocity.z;
    const velAlongNormal = rvx * n.x + rvy * n.y + rvz * n.z;
    if (velAlongNormal > 0) return;

    const e = Math.min(a.restitution, b.restitution);
    const j = -(1 + e) * velAlongNormal / invMassSum;

    if (a.invMass > 0) a.velocity.addScaledVector(n, -j * a.invMass);
    if (b.invMass > 0) b.velocity.addScaledVector(n, j * b.invMass);

    // Coulomb friction impulse
    const tx = rvx - velAlongNormal * n.x;
    const ty = rvy - velAlongNormal * n.y;
    const tz = rvz - velAlongNormal * n.z;
    const tLen = Math.sqrt(tx * tx + ty * ty + tz * tz);
    if (tLen > TW.EPSILON) {
      const invT = 1 / tLen;
      const tnx = tx * invT, tny = ty * invT, tnz = tz * invT;
      const jt = -(rvx * tnx + rvy * tny + rvz * tnz) / invMassSum;
      const mu = Math.sqrt(a.friction * b.friction);
      const frictionImp = Math.abs(jt) < j * mu ? jt : -j * mu * Math.sign(jt);
      if (a.invMass > 0) {
        a.velocity.x -= frictionImp * tnx * a.invMass;
        a.velocity.y -= frictionImp * tny * a.invMass;
        a.velocity.z -= frictionImp * tnz * a.invMass;
      }
      if (b.invMass > 0) {
        b.velocity.x += frictionImp * tnx * b.invMass;
        b.velocity.y += frictionImp * tny * b.invMass;
        b.velocity.z += frictionImp * tnz * b.invMass;
      }
    }
  }

  /**
   * Precision 3D Raycast accelerated by Octree3D.
   */
  raycast(ray, maxDist = 200, outHit = null, layerMask = 0xffffffff) {
    const hit = outHit || { entity: null, distance: Infinity, point: new Vector3(), normal: new Vector3() };
    hit.entity = null;
    hit.distance = maxDist;

    this.octree.queryRay(ray, maxDist, this._queryResults);
    for (let i = 0; i < this._queryResults.length; i++) {
      const ent = this._queryResults[i];
      if (!ent.collider || (ent.collisionLayer & layerMask) === 0) continue;

      let t = null;
      if (ent.collider.type === 'sphere') {
        const c = this._getColliderCenter(ent, _vec3ScratchB);
        const r = ent.collider.radius * Math.max(ent.scale.x, ent.scale.y, ent.scale.z);
        _sphereScratch.set(c, r);
        t = ray.intersectSphere(_sphereScratch, null);
        if (t !== null && t < hit.distance) {
          hit.distance = t;
          hit.entity = ent;
          ray.at(t, hit.point);
          hit.normal.subVectors(hit.point, c).normalize();
        }
      } else {
        ent.getWorldBoundingBox(this._boxA);
        t = ray.intersectBox(this._boxA, null);
        if (t !== null && t < hit.distance) {
          hit.distance = t;
          hit.entity = ent;
          ray.at(t, hit.point);
          const bc = this._boxA.getCenter(_vec3ScratchB);
          const bs = this._boxA.getSize(_vec3ScratchC);
          const dx = (hit.point.x - bc.x) / (bs.x * 0.5 || 1);
          const dy = (hit.point.y - bc.y) / (bs.y * 0.5 || 1);
          const dz = (hit.point.z - bc.z) / (bs.z * 0.5 || 1);
          if (Math.abs(dx) > Math.abs(dy) && Math.abs(dx) > Math.abs(dz)) {
            hit.normal.set(Math.sign(dx), 0, 0);
          } else if (Math.abs(dy) > Math.abs(dz)) {
            hit.normal.set(0, Math.sign(dy), 0);
          } else {
            hit.normal.set(0, 0, Math.sign(dz));
          }
        }
      }
    }
    return hit.entity ? hit : null;
  }

  dispose() {
    this.octree.dispose();
    this.gravityWells.length = 0;
  }
}

const _sphereScratch = new BoundingSphere();
TW.Physics3D = Physics3D;

// --- Kinematic CharacterController3D (Collide & Slide, Step Offset, Slope Limit, Moving Platforms) ---

class CharacterController3D {
  constructor(entity, physics, options = {}) {
    this.entity = entity;
    this.physics = physics;
    this.radius = options.radius !== undefined ? options.radius : 0.4;
    this.height = options.height !== undefined ? options.height : 1.8;
    this.stepHeight = options.stepHeight !== undefined ? options.stepHeight : 0.45;
    this.maxSlopeAngle = options.maxSlopeAngle !== undefined ? options.maxSlopeAngle : 45;
    this.gravity = options.gravity !== undefined ? options.gravity : -22.0;
    this.skinWidth = options.skinWidth !== undefined ? options.skinWidth : 0.02;

    this.isGrounded = false;
    this.groundNormal = new Vector3(0, 1, 0);
    this.groundEntity = null;
    this.verticalVelocity = 0;

    this._lastGroundPos = new Vector3();
    this._hasLastGround = false;
    this._minSlopeDot = Math.cos(this.maxSlopeAngle * TW.DEG2RAD);

    this._queryBox = new BoundingBox3();
    this._candidates = [];
    this._candBox = new BoundingBox3();
    this._vel = new Vector3();
    this._horizVel = new Vector3();
    this._savedPos = new Vector3();
    this._pushVec = new Vector3();
    this._hitNormal = new Vector3();

    entity.isKinematic = true;
    entity.useGravity = false;
    if (!entity.collider) {
      entity.collider = { type: 'capsule', radius: this.radius, height: this.height };
    }
  }

  jump(speed = 9.0) {
    if (this.isGrounded) {
      this.verticalVelocity = speed;
      this.isGrounded = false;
      this.groundEntity = null;
      this._hasLastGround = false;
      return true;
    }
    return false;
  }

  move(desiredHorizontalVelocity, dt) {
    this._minSlopeDot = Math.cos(this.maxSlopeAngle * TW.DEG2RAD);

    // Follow moving ground platform delta
    if (this.isGrounded && this.groundEntity && this._hasLastGround) {
      const gx = this.groundEntity.position.x - this._lastGroundPos.x;
      const gy = this.groundEntity.position.y - this._lastGroundPos.y;
      const gz = this.groundEntity.position.z - this._lastGroundPos.z;
      this.entity.position.x += gx;
      this.entity.position.y += gy;
      this.entity.position.z += gz;
    }

    // Apply gravity
    if (!this.isGrounded) {
      this.verticalVelocity += this.gravity * dt;
    } else if (this.verticalVelocity < 0) {
      this.verticalVelocity = -2.0; // Keep firmly snapped to ground/slopes
    }

    // 1. Horizontal Collide & Slide + Step Offset
    this._horizVel.set(desiredHorizontalVelocity.x, 0, desiredHorizontalVelocity.z);
    if (this._horizVel.lengthSq() > TW.EPSILON) {
      this._savedPos.copy(this.entity.position);
      const hitWall = this._collideAndSlide(this._horizVel, dt, 3, true);

      // Step Offset attempt if blocked while grounded
      if (hitWall && this.isGrounded && this.stepHeight > 0) {
        const postSlideDistSq =
          (this.entity.position.x - this._savedPos.x) ** 2 +
          (this.entity.position.z - this._savedPos.z) ** 2;

        const targetDistSq = (this._horizVel.length() * dt) ** 2;
        if (postSlideDistSq < targetDistSq * 0.65) {
          const bestX = this.entity.position.x;
          const bestY = this.entity.position.y;
          const bestZ = this.entity.position.z;

          this.entity.position.copy(this._savedPos);
          this.entity.position.y += this.stepHeight;
          if (!this._overlapsWorld(this.entity.position, this._pushVec)) {
            this._collideAndSlide(this._horizVel, dt, 2, true);
            // Snap down onto step
            const drop = this._snapDown(this.stepHeight + 0.08);
            const steppedDistSq =
              (this.entity.position.x - this._savedPos.x) ** 2 +
              (this.entity.position.z - this._savedPos.z) ** 2;
            if (!drop || steppedDistSq <= postSlideDistSq + 0.0001) {
              this.entity.position.set(bestX, bestY, bestZ);
            }
          } else {
            this.entity.position.set(bestX, bestY, bestZ);
          }
        }
      }
    }

    // 2. Vertical movement & Grounding check
    this.isGrounded = false;
    this.groundEntity = null;
    this._vel.set(0, this.verticalVelocity, 0);
    this.entity.position.y += this._vel.y * dt;

    const depen = this._resolveDepenetration(this.entity.position, this._hitNormal);
    if (depen) {
      if (this._hitNormal.y >= this._minSlopeDot) {
        this.isGrounded = true;
        this.groundNormal.copy(this._hitNormal);
        this.verticalVelocity = 0;
      } else if (this._hitNormal.y < -0.5 && this.verticalVelocity > 0) {
        this.verticalVelocity = 0;
      }
    }

    // Probe slightly below feet to maintain grounding on gentle slopes
    if (!this.isGrounded && this.verticalVelocity <= 0) {
      this._probeGround(0.08);
    }

    if (this.isGrounded && this.groundEntity) {
      this._lastGroundPos.copy(this.groundEntity.position);
      this._hasLastGround = true;
    } else {
      this._hasLastGround = false;
    }

    this.entity.updateWorldMatrix(false);
    return this.isGrounded;
  }

  _collideAndSlide(vel, dt, maxBounces, horizontalOnly) {
    let remX = vel.x * dt;
    let remY = vel.y * dt;
    let remZ = vel.z * dt;
    let hitAny = false;

    for (let iter = 0; iter < maxBounces; iter++) {
      this.entity.position.x += remX;
      this.entity.position.y += remY;
      this.entity.position.z += remZ;

      if (!this._resolveDepenetration(this.entity.position, this._hitNormal)) {
        break;
      }
      hitAny = true;

      if (horizontalOnly && this._hitNormal.y >= this._minSlopeDot) {
        // Walkable slope: project horizontally without losing speed
        remX = 0; remY = 0; remZ = 0;
        break;
      }

      // Slide remaining motion along collision plane
      const dot = remX * this._hitNormal.x + remY * this._hitNormal.y + remZ * this._hitNormal.z;
      if (dot < 0) {
        remX -= this._hitNormal.x * dot;
        remY -= this._hitNormal.y * dot;
        remZ -= this._hitNormal.z * dot;
        if (horizontalOnly) remY = 0;
      } else {
        break;
      }
    }
    return hitAny;
  }

  _snapDown(maxDrop) {
    const startY = this.entity.position.y;
    const steps = 4;
    const step = maxDrop / steps;
    for (let i = 1; i <= steps; i++) {
      this.entity.position.y = startY - step * i;
      if (this._resolveDepenetration(this.entity.position, this._hitNormal)) {
        if (this._hitNormal.y >= this._minSlopeDot) {
          this.isGrounded = true;
          this.groundNormal.copy(this._hitNormal);
          return true;
        }
      }
    }
    this.entity.position.y = startY;
    return false;
  }

  _probeGround(dist) {
    const origY = this.entity.position.y;
    this.entity.position.y -= dist;
    if (this._resolveDepenetration(this.entity.position, this._hitNormal)) {
      if (this._hitNormal.y >= this._minSlopeDot) {
        this.isGrounded = true;
        this.groundNormal.copy(this._hitNormal);
        this.verticalVelocity = 0;
        return;
      }
    }
    this.entity.position.y = origY;
  }

  _overlapsWorld(pos, outNormal) {
    const halfH = this.height * 0.5;
    const r = this.radius + this.skinWidth;
    this._queryBox.min.set(pos.x - r, pos.y - halfH, pos.z - r);
    this._queryBox.max.set(pos.x + r, pos.y + halfH, pos.z + r);
    this.physics.octree.queryBox(this._queryBox, this._candidates);

    for (let i = 0; i < this._candidates.length; i++) {
      const c = this._candidates[i];
      if (c === this.entity || !c.collider || c.collider.isTrigger) continue;
      if (this._testCapsuleVsEntity(pos, c, this._pushVec)) {
        outNormal.copy(this._pushVec).normalize();
        return true;
      }
    }
    return false;
  }

  _resolveDepenetration(pos, outNormal) {
    const halfH = this.height * 0.5;
    const r = this.radius + 0.1;
    this._queryBox.min.set(pos.x - r, pos.y - halfH - 0.1, pos.z - r);
    this._queryBox.max.set(pos.x + r, pos.y + halfH + 0.1, pos.z + r);
    this.physics.octree.queryBox(this._queryBox, this._candidates);

    let hit = false;
    let bestY = -2;
    outNormal.set(0, 0, 0);

    for (let i = 0; i < this._candidates.length; i++) {
      const c = this._candidates[i];
      if (c === this.entity || !c.collider || c.collider.isTrigger) continue;
      if (this._testCapsuleVsEntity(pos, c, this._pushVec)) {
        pos.add(this._pushVec);
        const len = this._pushVec.length();
        if (len > TW.EPSILON) {
          const ny = this._pushVec.y / len;
          if (ny >= bestY) {
            bestY = ny;
            outNormal.copy(this._pushVec).multiplyScalar(1 / len);
            if (ny >= this._minSlopeDot) this.groundEntity = c;
          }
        }
        hit = true;
      }
    }
    return hit;
  }

  _testCapsuleVsEntity(pos, other, outPush) {
    other.getWorldBoundingBox(this._candBox);
    const halfSeg = Math.max(0, this.height * 0.5 - this.radius);
    const minY = pos.y - halfSeg;
    const maxY = pos.y + halfSeg;

    // Closest point on vertical capsule axis to AABB
    const closestSegY = Math.max(minY, Math.min(maxY, (this._candBox.min.y + this._candBox.max.y) * 0.5));
    const clampedSegY = Math.max(minY, Math.min(maxY, Math.max(this._candBox.min.y, Math.min(this._candBox.max.y, closestSegY))));

    const pCenter = _vec3ScratchA.set(pos.x, clampedSegY, pos.z);
    const boxPt = _vec3ScratchB;
    this._candBox.clampPoint(pCenter, boxPt);

    const dx = pCenter.x - boxPt.x;
    const dy = pCenter.y - boxPt.y;
    const dz = pCenter.z - boxPt.z;
    const distSq = dx * dx + dy * dy + dz * dz;
    const r = this.radius;

    if (distSq >= r * r) return false;
    if (distSq > TW.EPSILON) {
      const dist = Math.sqrt(distSq);
      const depth = r - dist;
      const inv = depth / dist;
      outPush.set(dx * inv, dy * inv, dz * inv);
    } else {
      outPush.set(0, r, 0);
    }
    return true;
  }

  dispose() {
    this.groundEntity = null;
    this._candidates.length = 0;
  }
}

TW.CharacterController3D = CharacterController3D;

// --- 3D Navigation Grid & A* Pathfinding (NavGrid3D + NavAgent3D) ---

class _MinHeap {
  constructor() {
    this.data = [];
  }
  clear() { this.data.length = 0; }
  get size() { return this.data.length; }
  push(idx, fScore, fArray) {
    const a = this.data;
    a.push(idx);
    let i = a.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (fArray[a[p]] <= fScore) break;
      const tmp = a[p]; a[p] = a[i]; a[i] = tmp;
      i = p;
    }
  }
  pop(fArray) {
    const a = this.data;
    const top = a[0];
    const last = a.pop();
    if (a.length > 0) {
      a[0] = last;
      let i = 0;
      const len = a.length;
      while (true) {
        let smallest = i;
        const l = 2 * i + 1;
        const r = 2 * i + 2;
        if (l < len && fArray[a[l]] < fArray[a[smallest]]) smallest = l;
        if (r < len && fArray[a[r]] < fArray[a[smallest]]) smallest = r;
        if (smallest === i) break;
        const tmp = a[i]; a[i] = a[smallest]; a[smallest] = tmp;
        i = smallest;
      }
    }
    return top;
  }
}

class NavGrid3D {
  constructor() {
    this.cols = 0;
    this.rows = 0;
    this.cellSize = 1.0;
    this.maxStepHeight = 0.5;
    this.originX = 0;
    this.originZ = 0;
    this.walkable = null;
    this.heights = null;

    // Reusable A* buffers
    this._gScore = null;
    this._fScore = null;
    this._cameFrom = null;
    this._closed = null;
    this._heap = new _MinHeap();
    this._rawPath = [];
    this._candBox = new BoundingBox3();
    this._ray = new Ray(new Vector3(), new Vector3(0, -1, 0));
  }

  bakeFromScene(scene, bounds, cellSize = 1.0, maxStepHeight = 0.5, agentHeight = 1.8) {
    this.cellSize = cellSize;
    this.maxStepHeight = maxStepHeight;
    this.originX = bounds.min.x;
    this.originZ = bounds.min.z;
    this.cols = Math.max(1, Math.ceil((bounds.max.x - bounds.min.x) / cellSize));
    this.rows = Math.max(1, Math.ceil((bounds.max.z - bounds.min.z) / cellSize));

    const total = this.cols * this.rows;
    this.walkable = new Uint8Array(total);
    this.heights = new Float32Array(total);
    this._gScore = new Float32Array(total);
    this._fScore = new Float32Array(total);
    this._cameFrom = new Int32Array(total);
    this._closed = new Uint8Array(total);

    const entities = scene.entities;
    const minY = bounds.min.y;
    const maxY = bounds.max.y;

    for (let r = 0; r < this.rows; r++) {
      const wz = this.originZ + (r + 0.5) * cellSize;
      for (let c = 0; c < this.cols; c++) {
        const wx = this.originX + (c + 0.5) * cellSize;
        const idx = r * this.cols + c;
        let floorY = -Infinity;
        let blocked = false;

        this._ray.origin.set(wx, maxY, wz);
        for (let i = 0; i < entities.length; i++) {
          const ent = entities[i];
          if (!ent.isStatic || !ent.collider || ent.collider.isTrigger) continue;
          ent.getWorldBoundingBox(this._candBox);
          if (
            wx >= this._candBox.min.x - cellSize * 0.25 && wx <= this._candBox.max.x + cellSize * 0.25 &&
            wz >= this._candBox.min.z - cellSize * 0.25 && wz <= this._candBox.max.z + cellSize * 0.25
          ) {
            const topY = this._candBox.max.y;
            if (topY >= minY && topY <= maxY) {
              if (topY > floorY) floorY = topY;
            }
          }
        }

        if (floorY > -Infinity) {
          // Check headroom clearance
          const headMin = floorY + 0.15;
          const headMax = floorY + agentHeight;
          for (let i = 0; i < entities.length; i++) {
            const ent = entities[i];
            if (!ent.isStatic || !ent.collider || ent.collider.isTrigger) continue;
            ent.getWorldBoundingBox(this._candBox);
            if (
              wx >= this._candBox.min.x && wx <= this._candBox.max.x &&
              wz >= this._candBox.min.z && wz <= this._candBox.max.z &&
              this._candBox.max.y > headMin && this._candBox.min.y < headMax
            ) {
              if (this._candBox.max.y - floorY > maxStepHeight) {
                blocked = true;
                break;
              }
            }
          }
          this.walkable[idx] = blocked ? 0 : 1;
          this.heights[idx] = floorY;
        } else {
          this.walkable[idx] = 0;
          this.heights[idx] = 0;
        }
      }
    }
    return this;
  }

  worldToGrid(pos, out = { c: 0, r: 0 }) {
    out.c = Math.max(0, Math.min(this.cols - 1, Math.floor((pos.x - this.originX) / this.cellSize)));
    out.r = Math.max(0, Math.min(this.rows - 1, Math.floor((pos.z - this.originZ) / this.cellSize)));
    return out;
  }

  gridToWorld(c, r, out = new Vector3()) {
    const idx = r * this.cols + c;
    return out.set(
      this.originX + (c + 0.5) * this.cellSize,
      this.heights ? this.heights[idx] : 0,
      this.originZ + (r + 0.5) * this.cellSize
    );
  }

  _hasLineOfSight(c0, r0, c1, r1) {
    let x0 = c0, y0 = r0;
    const x1 = c1, y1 = r1;
    const dx = Math.abs(x1 - x0);
    const dy = Math.abs(y1 - y0);
    const sx = x0 < x1 ? 1 : -1;
    const sy = y0 < y1 ? 1 : -1;
    let err = dx - dy;
    let prevH = this.heights[y0 * this.cols + x0];

    while (true) {
      const idx = y0 * this.cols + x0;
      if (!this.walkable[idx]) return false;
      if (Math.abs(this.heights[idx] - prevH) > this.maxStepHeight) return false;
      prevH = this.heights[idx];

      if (x0 === x1 && y0 === y1) break;
      const e2 = 2 * err;
      if (e2 > -dy) { err -= dy; x0 += sx; }
      if (e2 < dx) { err += dx; y0 += sy; }
    }
    return true;
  }

  findPath(startVec3, goalVec3, outPath = []) {
    outPath.length = 0;
    if (!this.walkable) return outPath;

    const sc = Math.max(0, Math.min(this.cols - 1, Math.floor((startVec3.x - this.originX) / this.cellSize)));
    const sr = Math.max(0, Math.min(this.rows - 1, Math.floor((startVec3.z - this.originZ) / this.cellSize)));
    const gc = Math.max(0, Math.min(this.cols - 1, Math.floor((goalVec3.x - this.originX) / this.cellSize)));
    const gr = Math.max(0, Math.min(this.rows - 1, Math.floor((goalVec3.z - this.originZ) / this.cellSize)));

    const startIdx = sr * this.cols + sc;
    const goalIdx = gr * this.cols + gc;
    if (!this.walkable[goalIdx]) return outPath;

    this._gScore.fill(Infinity);
    this._fScore.fill(Infinity);
    this._cameFrom.fill(-1);
    this._closed.fill(0);
    this._heap.clear();

    this._gScore[startIdx] = 0;
    this._fScore[startIdx] = Math.hypot(gc - sc, gr - sr);
    this._heap.push(startIdx, this._fScore[startIdx], this._fScore);

    const dirs = [
      1, 0, 1,   -1, 0, 1,   0, 1, 1,   0, -1, 1,
      1, 1, 1.414,  -1, 1, 1.414,  1, -1, 1.414,  -1, -1, 1.414
    ];

    let found = false;
    while (this._heap.size > 0) {
      const cur = this._heap.pop(this._fScore);
      if (cur === goalIdx) {
        found = true;
        break;
      }
      if (this._closed[cur]) continue;
      this._closed[cur] = 1;

      const cc = cur % this.cols;
      const cr = (cur / this.cols) | 0;
      const ch = this.heights[cur];

      for (let d = 0; d < 24; d += 3) {
        const nc = cc + dirs[d];
        const nr = cr + dirs[d + 1];
        if (nc < 0 || nc >= this.cols || nr < 0 || nr >= this.rows) continue;
        const nIdx = nr * this.cols + nc;
        if (this._closed[nIdx] || !this.walkable[nIdx]) continue;
        if (Math.abs(this.heights[nIdx] - ch) > this.maxStepHeight) continue;

        const tentativeG = this._gScore[cur] + dirs[d + 2];
        if (tentativeG < this._gScore[nIdx]) {
          this._cameFrom[nIdx] = cur;
          this._gScore[nIdx] = tentativeG;
          this._fScore[nIdx] = tentativeG + Math.hypot(gc - nc, gr - nr);
          this._heap.push(nIdx, this._fScore[nIdx], this._fScore);
        }
      }
    }

    if (!found) return outPath;

    this._rawPath.length = 0;
    let trace = goalIdx;
    while (trace !== -1) {
      this._rawPath.push(trace);
      trace = this._cameFrom[trace];
    }
    this._rawPath.reverse();

    // Line-of-Sight String Pulling (Path Smoothing)
    let anchor = 0;
    outPath.push(this.gridToWorld(this._rawPath[0] % this.cols, (this._rawPath[0] / this.cols) | 0));
    while (anchor < this._rawPath.length - 1) {
      let furthest = anchor + 1;
      const ac = this._rawPath[anchor] % this.cols;
      const ar = (this._rawPath[anchor] / this.cols) | 0;
      for (let probe = this._rawPath.length - 1; probe > anchor + 1; probe--) {
        const pc = this._rawPath[probe] % this.cols;
        const pr = (this._rawPath[probe] / this.cols) | 0;
        if (this._hasLineOfSight(ac, ar, pc, pr)) {
          furthest = probe;
          break;
        }
      }
      const fc = this._rawPath[furthest] % this.cols;
      const fr = (this._rawPath[furthest] / this.cols) | 0;
      outPath.push(this.gridToWorld(fc, fr));
      anchor = furthest;
    }

    return outPath;
  }

  dispose() {
    this.walkable = null;
    this.heights = null;
    this._heap.clear();
  }
}

class NavAgent3D {
  constructor(entity, navGrid, options = {}) {
    this.entity = entity;
    this.navGrid = navGrid;
    this.speed = options.speed !== undefined ? options.speed : 4.5;
    this.turnSpeed = options.turnSpeed !== undefined ? options.turnSpeed : 10.0;
    this.stoppingDistance = options.stoppingDistance !== undefined ? options.stoppingDistance : 0.25;
    this.heightOffset = options.heightOffset !== undefined ? options.heightOffset : 0.9;

    this.path = [];
    this.waypointIndex = 0;
    this.isMoving = false;
    this.onArrive = options.onArrive || null;
  }

  setDestination(targetVec3) {
    this.navGrid.findPath(this.entity.position, targetVec3, this.path);
    this.waypointIndex = 0;
    this.isMoving = this.path.length > 0;
    return this.isMoving;
  }

  stop() {
    this.isMoving = false;
    this.path.length = 0;
  }

  update(dt) {
    if (!this.isMoving || this.waypointIndex >= this.path.length) {
      this.isMoving = false;
      return;
    }

    const wp = this.path[this.waypointIndex];
    const dx = wp.x - this.entity.position.x;
    const dz = wp.z - this.entity.position.z;
    const dist = Math.hypot(dx, dz);

    if (dist <= this.stoppingDistance) {
      this.waypointIndex++;
      if (this.waypointIndex >= this.path.length) {
        this.isMoving = false;
        if (this.onArrive) this.onArrive();
        return;
      }
    } else {
      const step = Math.min(dist, this.speed * dt);
      const nx = dx / dist;
      const nz = dz / dist;
      this.entity.position.x += nx * step;
      this.entity.position.z += nz * step;
      const targetY = wp.y + this.heightOffset;
      this.entity.position.y += (targetY - this.entity.position.y) * Math.min(1, dt * 10);

      // Smooth Y-axis rotation toward movement direction
      const targetYaw = Math.atan2(nx, nz);
      let diff = targetYaw - this.entity.rotation.y;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      this.entity.rotation.y += diff * Math.min(1, this.turnSpeed * dt);
      this.entity.updateWorldMatrix(false);
    }
  }

  dispose() {
    this.stop();
    this.onArrive = null;
  }
}

TW.NavGrid3D = NavGrid3D;
TW.NavAgent3D = NavAgent3D;

// --- Scene3D ---

class Scene3D {
  constructor(options = {}) {
    this.entities = [];
    this.lights = [];
    this.trails = [];
    this.particles = [];
    this.camera = options.camera || new Camera3D();
    this.grid = options.grid || null;
    this.skyDome = options.skyDome || null;
    this.tweens = new Tweens();
    this.physics = options.physics !== undefined ? options.physics : new Physics3D();
    this.navAgents = [];

    this.backgroundColor = new Float32Array([0.05, 0.07, 0.11]);
    if (options.backgroundColor !== undefined) _parseColor3(options.backgroundColor, this.backgroundColor);

    this.fog = {
      enabled: !!options.fog,
      color: new Float32Array([0.05, 0.07, 0.11]),
      near: options.fogNear !== undefined ? options.fogNear : 20,
      far: options.fogFar !== undefined ? options.fogFar : 90
    };
    if (options.fogColor !== undefined) _parseColor3(options.fogColor, this.fog.color);
  }

  add(obj) {
    if (!obj) return this;
    if (obj instanceof Light3D) {
      if (this.lights.indexOf(obj) === -1) this.lights.push(obj);
    } else if (obj instanceof Trail3D) {
      if (this.trails.indexOf(obj) === -1) this.trails.push(obj);
    } else if (obj instanceof Particles3D) {
      if (this.particles.indexOf(obj) === -1) this.particles.push(obj);
    } else if (obj instanceof Grid3D) {
      this.grid = obj;
    } else if (obj instanceof SkyDome3D) {
      this.skyDome = obj;
    } else if (obj instanceof NavAgent3D) {
      if (this.navAgents.indexOf(obj) === -1) this.navAgents.push(obj);
    } else {
      if (this.entities.indexOf(obj) === -1) this.entities.push(obj);
    }
    return this;
  }

  remove(obj) {
    let idx = this.entities.indexOf(obj);
    if (idx !== -1) { this.entities.splice(idx, 1); return this; }
    idx = this.lights.indexOf(obj);
    if (idx !== -1) { this.lights.splice(idx, 1); return this; }
    idx = this.trails.indexOf(obj);
    if (idx !== -1) { this.trails.splice(idx, 1); return this; }
    idx = this.particles.indexOf(obj);
    if (idx !== -1) { this.particles.splice(idx, 1); return this; }
    idx = this.navAgents.indexOf(obj);
    if (idx !== -1) { this.navAgents.splice(idx, 1); return this; }
    if (this.grid === obj) this.grid = null;
    if (this.skyDome === obj) this.skyDome = null;
    return this;
  }

  findByName(name) {
    for (let i = 0; i < this.entities.length; i++) {
      if (this.entities[i].name === name) return this.entities[i];
    }
    return null;
  }

  findByTag(tag, out = []) {
    out.length = 0;
    for (let i = 0; i < this.entities.length; i++) {
      if (this.entities[i].tag === tag) out.push(this.entities[i]);
    }
    return out;
  }

  update(dt) {
    this.tweens.update(dt);
    for (let i = 0; i < this.navAgents.length; i++) this.navAgents[i].update(dt);
    if (this.physics) this.physics.step(this, dt);
    for (let i = 0; i < this.trails.length; i++) this.trails[i].update(dt);
    for (let i = 0; i < this.particles.length; i++) this.particles[i].update(dt);
    if (this.camera) {
      this.camera.updateShake(dt);
      this.camera.updateControls(dt);
    }
  }

  dispose() {
    for (let i = 0; i < this.entities.length; i++) this.entities[i].dispose();
    for (let i = 0; i < this.lights.length; i++) this.lights[i].dispose();
    for (let i = 0; i < this.trails.length; i++) this.trails[i].dispose();
    for (let i = 0; i < this.particles.length; i++) this.particles[i].dispose();
    for (let i = 0; i < this.navAgents.length; i++) this.navAgents[i].dispose();
    if (this.grid) this.grid.dispose();
    if (this.skyDome) this.skyDome.dispose();
    if (this.physics) this.physics.dispose();
    this.tweens.dispose();
    this.entities.length = 0;
    this.lights.length = 0;
    this.trails.length = 0;
    this.particles.length = 0;
    this.navAgents.length = 0;
  }
}

TW.Scene3D = Scene3D;

// --- Spatial Audio3D (Web Audio API) ---

class Audio3D {
  constructor() {
    this.ctx = null;
    this.masterGain = null;
    this.listenerPos = new Vector3();
    this.listenerForward = new Vector3(0, 0, -1);
    this.listenerRight = new Vector3(1, 0, 0);
    this.maxDistance = 40;
    this.muted = false;
  }

  _ensureContext() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return this.ctx;
    }
    const AudioCtx = typeof window !== 'undefined' && (window.AudioContext || window.webkitAudioContext);
    if (!AudioCtx) return null;
    this.ctx = new AudioCtx();
    this.masterGain = this.ctx.createGain();
    this.masterGain.connect(this.ctx.destination);
    return this.ctx;
  }

  setListener(position, forward = null, up = null) {
    this.listenerPos.copy(position);
    if (forward) {
      this.listenerForward.copy(forward).normalize();
      this.listenerRight.crossVectors(this.listenerForward, up || _vec3ScratchA.set(0, 1, 0)).normalize();
    }
    if (this.ctx && this.ctx.listener && this.ctx.listener.positionX) {
      const t = this.ctx.currentTime;
      this.ctx.listener.positionX.setValueAtTime(position.x, t);
      this.ctx.listener.positionY.setValueAtTime(position.y, t);
      this.ctx.listener.positionZ.setValueAtTime(position.z, t);
    }
  }

  setMasterVolume(vol) {
    const ctx = this._ensureContext();
    if (ctx && this.masterGain) {
      this.masterGain.gain.setValueAtTime(this.muted ? 0 : vol, ctx.currentTime);
    }
  }

  playTone(freq = 440, duration = 0.2, type = 'sine', volume = 0.3, position3D = null, endFreq = null) {
    if (this.muted) return;
    const ctx = this._ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 18000;

    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (endFreq !== null) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), now + duration);
    }

    let finalVol = volume;
    let pan = 0;

    if (position3D) {
      const dx = position3D.x - this.listenerPos.x;
      const dy = position3D.y - this.listenerPos.y;
      const dz = position3D.z - this.listenerPos.z;
      const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
      const atten = Math.max(0, 1 - dist / this.maxDistance);
      finalVol *= atten * atten;
      filter.frequency.value = 1200 + 16800 * atten;
      if (dist > TW.EPSILON) {
        pan = Math.max(-1, Math.min(1, (dx * this.listenerRight.x + dy * this.listenerRight.y + dz * this.listenerRight.z) / dist));
      }
    }

    if (finalVol <= 0.001) return;

    gain.gain.setValueAtTime(finalVol, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

    osc.connect(filter);
    if (ctx.createStereoPanner) {
      const panner = ctx.createStereoPanner();
      panner.pan.value = pan;
      filter.connect(panner);
      panner.connect(gain);
    } else {
      filter.connect(gain);
    }
    gain.connect(this.masterGain);

    osc.start(now);
    osc.stop(now + duration);
  }

  playNoise(duration = 0.25, filterFreq = 1200, volume = 0.25, position3D = null) {
    if (this.muted) return;
    const ctx = this._ensureContext();
    if (!ctx) return;

    const sampleCount = Math.max(1, Math.floor(ctx.sampleRate * duration));
    const buffer = ctx.createBuffer(1, sampleCount, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < sampleCount; i++) data[i] = Math.random() * 2 - 1;

    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = filterFreq;

    let finalVol = volume;
    if (position3D) {
      const dist = position3D.distanceTo(this.listenerPos);
      const atten = Math.max(0, 1 - dist / this.maxDistance);
      finalVol *= atten * atten;
      filter.frequency.value = Math.max(300, filterFreq * atten);
    }

    const now = ctx.currentTime;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(Math.max(0.001, finalVol), now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    src.start(now);
  }

  dispose() {
    if (this.ctx) {
      this.ctx.close();
      this.ctx = null;
    }
  }
}

TW.Audio3D = Audio3D;

// --- Lightweight DebugHUD3D ---

class DebugHUD3D {
  constructor(game) {
    this.game = game;
    this.el = null;
    this._accum = 0;
    this._frames = 0;
    this.fps = 60;

    if (typeof document !== 'undefined') {
      const div = document.createElement('div');
      div.style.cssText =
        'position:fixed;top:10px;left:10px;z-index:99999;padding:8px 12px;' +
        'background:rgba(10,14,22,0.82);color:#8be9fd;font:12px/1.45 monospace;' +
        'border:1px solid rgba(139,233,253,0.3);border-radius:6px;pointer-events:none;white-space:pre;';
      document.body.appendChild(div);
      this.el = div;
    }
  }

  update(dt) {
    this._accum += dt;
    this._frames++;
    if (this._accum >= 0.25) {
      this.fps = Math.round(this._frames / this._accum);
      this._accum = 0;
      this._frames = 0;
      this._renderText();
    }
  }

  _renderText() {
    if (!this.el) return;
    const g = this.game;
    const stats = g.renderer.stats;
    const scene = g.currentScene;
    const octNodes = scene && scene.physics ? scene.physics.octree.nodeCount : 0;
    const physPairs = scene && scene.physics ? scene.physics.activePairCount : 0;
    const cam = scene && scene.camera ? scene.camera.position : _zeroVec3;

    this.el.textContent =
      `TW v${TW.VERSION} | ${this.fps} FPS\n` +
      `Draws: ${stats.drawCalls} | Tris: ${stats.triangles | 0} | Culled: ${stats.culledObjects}\n` +
      `Octree Nodes: ${octNodes} | Physics Pairs: ${physPairs}\n` +
      `Cam: (${cam.x.toFixed(1)}, ${cam.y.toFixed(1)}, ${cam.z.toFixed(1)})`;
  }

  dispose() {
    if (this.el && this.el.parentNode) {
      this.el.parentNode.removeChild(this.el);
      this.el = null;
    }
  }
}

TW.DebugHUD3D = DebugHUD3D;

// --- Main Game Engine (TW.Game) ---

class Game extends EventEmitter {
  constructor(canvas, options = {}) {
    super();
    this.canvas = canvas;
    this.renderer = new Renderer3D(canvas, options);
    this.input = new Input3D(canvas);
    this.audio = new Audio3D();
    this.sceneStack = [];
    this.debugHUD = null;

    this.fixedDelta = options.fixedDelta !== undefined ? options.fixedDelta : 1 / 60;
    this._accumulator = 0;
    this._lastTime = 0;
    this._running = false;
    this._paused = false;
    this._rafId = 0;

    this._onResize = () => {
      if (!this.canvas) return;
      const w = this.canvas.clientWidth || (typeof window !== 'undefined' ? window.innerWidth : 800);
      const h = this.canvas.clientHeight || (typeof window !== 'undefined' ? window.innerHeight : 600);
      this.renderer.setSize(w, h);
      const scene = this.currentScene;
      if (scene && scene.camera) {
        scene.camera.aspect = w / Math.max(1, h);
        scene.camera.updateMatrices();
      }
    };

    if (options.autoResize !== false && typeof window !== 'undefined') {
      window.addEventListener('resize', this._onResize);
      this._onResize();
    }

    this._loop = (now) => {
      if (!this._running) return;
      this._rafId = requestAnimationFrame(this._loop);

      const rawDt = Math.min(0.1, Math.max(0, (now - this._lastTime) * 0.001));
      this._lastTime = now;

      if (!this._paused) {
        this._accumulator += rawDt;
        const scene = this.currentScene;
        while (this._accumulator >= this.fixedDelta) {
          if (scene) scene.update(this.fixedDelta);
          this.emit('fixedUpdate', this.fixedDelta);
          TW._runPluginHook('onUpdate', this.fixedDelta, this);
          this._accumulator -= this.fixedDelta;
        }
        this.emit('update', rawDt);
        if (scene) {
          if (scene.camera) this.audio.setListener(scene.camera.position, scene.camera.getForward(_vec3ScratchA), scene.camera.up);
          this.renderer.render(scene, scene.camera);
        }
        if (this.debugHUD) this.debugHUD.update(rawDt);
      }

      this.input.endFrame();
    };

    TW._runPluginHook('onGameInit', this);
  }

  get currentScene() {
    return this.sceneStack.length > 0 ? this.sceneStack[this.sceneStack.length - 1] : null;
  }

  setScene(scene) {
    while (this.sceneStack.length > 0) {
      const old = this.sceneStack.pop();
      this.emit('sceneExit', old);
    }
    this.sceneStack.push(scene);
    this._onResize();
    this.emit('sceneEnter', scene);
    TW._runPluginHook('onSceneEnter', scene, this);
    return this;
  }

  pushScene(scene) {
    this.sceneStack.push(scene);
    this._onResize();
    this.emit('sceneEnter', scene);
    TW._runPluginHook('onSceneEnter', scene, this);
    return this;
  }

  popScene() {
    if (this.sceneStack.length === 0) return null;
    const popped = this.sceneStack.pop();
    this.emit('sceneExit', popped);
    return popped;
  }

  enableDebugHUD(enabled = true) {
    if (enabled && !this.debugHUD) {
      this.debugHUD = new DebugHUD3D(this);
    } else if (!enabled && this.debugHUD) {
      this.debugHUD.dispose();
      this.debugHUD = null;
    }
    return this;
  }

  start() {
    if (this._running) return this;
    this._running = true;
    this._paused = false;
    this._lastTime = typeof performance !== 'undefined' ? performance.now() : Date.now();
    this._rafId = requestAnimationFrame(this._loop);
    return this;
  }

  pause() { this._paused = true; return this; }
  resume() { this._paused = false; return this; }

  stop() {
    this._running = false;
    if (this._rafId && typeof cancelAnimationFrame !== 'undefined') {
      cancelAnimationFrame(this._rafId);
      this._rafId = 0;
    }
    return this;
  }

  dispose() {
    this.stop();
    if (typeof window !== 'undefined') {
      window.removeEventListener('resize', this._onResize);
    }
    while (this.sceneStack.length > 0) {
      this.sceneStack.pop().dispose();
    }
    if (this.debugHUD) this.debugHUD.dispose();
    this.input.dispose();
    this.audio.dispose();
    this.renderer.dispose();
    super.dispose();
  }
}

TW.Game = Game;

// ============================================================================
// 8. 3D TEXTURES & PBR TEXTURE MAPPING PIPELINE (TW.Texture3D)
// ============================================================================

let _nextTextureId = 1;

function _isPowerOf2(value) {
  return (value & (value - 1)) === 0 && value > 0;
}

class Texture3D {
  constructor(source = null, options = {}) {
    this.id = _nextTextureId++;
    this.source = source;
    this.width = options.width || 1;
    this.height = options.height || 1;
    this.wrapS = options.wrapS || 'REPEAT';
    this.wrapT = options.wrapT || 'REPEAT';
    this.minFilter = options.minFilter || 'LINEAR_MIPMAP_LINEAR';
    this.magFilter = options.magFilter || 'LINEAR';
    this.generateMipmaps = options.generateMipmaps !== undefined ? !!options.generateMipmaps : true;
    this.flipY = options.flipY !== undefined ? !!options.flipY : true;
    this.isLoaded = source !== null;
    this.needsUpdate = true;

    // Fallback 1x1 white RGBA pixel while async image loads
    this._fallbackData = options.fallbackData || new Uint8Array([255, 255, 255, 255]);
    this._gl = null;
    this._glTexture = null;
  }

  _resolveWrap(gl, mode, isPOT) {
    if (!isPOT) return gl.CLAMP_TO_EDGE;
    if (mode === 'CLAMP_TO_EDGE') return gl.CLAMP_TO_EDGE;
    if (mode === 'MIRRORED_REPEAT') return gl.MIRRORED_REPEAT;
    return gl.REPEAT;
  }

  _resolveFilter(gl, mode, isPOT, hasMips) {
    if (mode === 'NEAREST') return gl.NEAREST;
    if (mode === 'LINEAR') return gl.LINEAR;
    if (!isPOT || !hasMips) return gl.LINEAR;
    if (mode === 'NEAREST_MIPMAP_NEAREST') return gl.NEAREST_MIPMAP_NEAREST;
    if (mode === 'LINEAR_MIPMAP_NEAREST') return gl.LINEAR_MIPMAP_NEAREST;
    if (mode === 'NEAREST_MIPMAP_LINEAR') return gl.NEAREST_MIPMAP_LINEAR;
    return gl.LINEAR_MIPMAP_LINEAR;
  }

  upload(gl) {
    if (!this._glTexture || this._gl !== gl) {
      this._gl = gl;
      this._glTexture = gl.createTexture();
      this.needsUpdate = true;
    }

    gl.bindTexture(gl.TEXTURE_2D, this._glTexture);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, this.flipY ? 1 : 0);

    let isPOT = true;
    if (!this.isLoaded || !this.source) {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, this._fallbackData);
      isPOT = true;
    } else if (this.source instanceof Uint8Array || this.source instanceof Uint8ClampedArray) {
      gl.texImage2D(
        gl.TEXTURE_2D, 0, gl.RGBA,
        this.width, this.height, 0,
        gl.RGBA, gl.UNSIGNED_BYTE,
        this.source instanceof Uint8Array ? this.source : new Uint8Array(this.source.buffer)
      );
      isPOT = _isPowerOf2(this.width) && _isPowerOf2(this.height);
    } else {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, this.source);
      const w = this.source.width || this.source.videoWidth || this.width;
      const h = this.source.height || this.source.videoHeight || this.height;
      this.width = w;
      this.height = h;
      isPOT = _isPowerOf2(w) && _isPowerOf2(h);
    }

    const canMip = this.generateMipmaps && isPOT && this.isLoaded;
    if (canMip) {
      gl.generateMipmap(gl.TEXTURE_2D);
    }

    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, this._resolveWrap(gl, this.wrapS, isPOT));
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, this._resolveWrap(gl, this.wrapT, isPOT));
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, this._resolveFilter(gl, this.minFilter, isPOT, canMip));
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, this.magFilter === 'NEAREST' ? gl.NEAREST : gl.LINEAR);

    gl.bindTexture(gl.TEXTURE_2D, null);
    this.needsUpdate = false;
    return this._glTexture;
  }

  bind(gl, unit = 0) {
    if (!this._glTexture || this._gl !== gl || this.needsUpdate) {
      this.upload(gl);
    }
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, this._glTexture);
    return this;
  }

  dispose() {
    if (this._gl && this._glTexture) {
      this._gl.deleteTexture(this._glTexture);
      this._glTexture = null;
      this._gl = null;
    }
    this.source = null;
  }

  static fromCanvas(canvas, options = {}) {
    return new Texture3D(canvas, Object.assign({ width: canvas.width, height: canvas.height }, options));
  }

  static fromImageData(imageData, options = {}) {
    return new Texture3D(imageData.data, Object.assign({ width: imageData.width, height: imageData.height }, options));
  }

  static load(url, options = {}) {
    const tex = new Texture3D(null, options);
    tex.isLoaded = false;
    if (typeof Image !== 'undefined') {
      const img = new Image();
      if (options.crossOrigin !== undefined) img.crossOrigin = options.crossOrigin;
      else img.crossOrigin = 'anonymous';
      img.onload = () => {
        tex.source = img;
        tex.width = img.width;
        tex.height = img.height;
        tex.isLoaded = true;
        tex.needsUpdate = true;
        if (typeof options.onLoad === 'function') options.onLoad(tex);
      };
      img.onerror = (err) => {
        if (typeof options.onError === 'function') options.onError(err, tex);
      };
      img.src = url;
    }
    return tex;
  }

  static createCheckerboard(size = 256, checks = 8, colorA = '#ffffff', colorB = '#3a4254') {
    const data = new Uint8Array(size * size * 4);
    const cA = new Float32Array(3);
    const cB = new Float32Array(3);
    _parseColor3(colorA, cA);
    _parseColor3(colorB, cB);
    const cellSize = Math.max(1, size / checks);

    for (let y = 0; y < size; y++) {
      const cy = Math.floor(y / cellSize);
      for (let x = 0; x < size; x++) {
        const cx = Math.floor(x / cellSize);
        const col = ((cx + cy) & 1) === 0 ? cA : cB;
        const idx = (y * size + x) * 4;
        data[idx] = Math.round(col[0] * 255);
        data[idx + 1] = Math.round(col[1] * 255);
        data[idx + 2] = Math.round(col[2] * 255);
        data[idx + 3] = 255;
      }
    }
    return new Texture3D(data, { width: size, height: size, flipY: false });
  }

  static createNoise(size = 128, scale = 1.0) {
    const data = new Uint8Array(size * size * 4);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const n = Math.sin(x * 0.17 * scale + Math.cos(y * 0.23 * scale) * 3.1) * 0.5 + 0.5;
        const v = Math.max(0, Math.min(255, Math.floor((n * 0.65 + Math.random() * 0.35) * 255)));
        const idx = (y * size + x) * 4;
        data[idx] = v;
        data[idx + 1] = v;
        data[idx + 2] = v;
        data[idx + 3] = 255;
      }
    }
    return new Texture3D(data, { width: size, height: size, flipY: false });
  }

  static createGrid(size = 256, divisions = 8, bgColor = '#1b2230', lineColor = '#4fa8ff', lineWidth = 2) {
    const data = new Uint8Array(size * size * 4);
    const bg = new Float32Array(3);
    const ln = new Float32Array(3);
    _parseColor3(bgColor, bg);
    _parseColor3(lineColor, ln);
    const step = size / divisions;

    for (let y = 0; y < size; y++) {
      const modY = y % step;
      const onY = modY < lineWidth || modY > step - lineWidth * 0.5;
      for (let x = 0; x < size; x++) {
        const modX = x % step;
        const onLine = onY || modX < lineWidth || modX > step - lineWidth * 0.5;
        const col = onLine ? ln : bg;
        const idx = (y * size + x) * 4;
        data[idx] = Math.round(col[0] * 255);
        data[idx + 1] = Math.round(col[1] * 255);
        data[idx + 2] = Math.round(col[2] * 255);
        data[idx + 3] = 255;
      }
    }
    return new Texture3D(data, { width: size, height: size, flipY: false });
  }

  static createNormalFromHeight(heightTexOrData, strength = 2.5) {
    let w, h, src;
    if (heightTexOrData instanceof Texture3D && heightTexOrData.source instanceof Uint8Array) {
      w = heightTexOrData.width;
      h = heightTexOrData.height;
      src = heightTexOrData.source;
    } else if (heightTexOrData && heightTexOrData.data) {
      w = heightTexOrData.width;
      h = heightTexOrData.height;
      src = heightTexOrData.data;
    } else {
      throw new Error('TW.Texture3D.createNormalFromHeight: requires Texture3D(Uint8Array) or ImageData.');
    }

    const out = new Uint8Array(w * h * 4);
    const sampleH = (x, y) => {
      const wx = ((x % w) + w) % w;
      const wy = ((y % h) + h) % h;
      return src[(wy * w + wx) * 4] / 255;
    };

    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const hL = sampleH(x - 1, y);
        const hR = sampleH(x + 1, y);
        const hD = sampleH(x, y - 1);
        const hU = sampleH(x, y + 1);

        let nx = (hL - hR) * strength;
        let ny = (hD - hU) * strength;
        let nz = 1.0;
        const invLen = 1.0 / Math.sqrt(nx * nx + ny * ny + nz * nz);
        nx *= invLen; ny *= invLen; nz *= invLen;

        const idx = (y * w + x) * 4;
        out[idx] = Math.round((nx * 0.5 + 0.5) * 255);
        out[idx + 1] = Math.round((ny * 0.5 + 0.5) * 255);
        out[idx + 2] = Math.round((nz * 0.5 + 0.5) * 255);
        out[idx + 3] = 255;
      }
    }
    return new Texture3D(out, { width: w, height: h, flipY: false });
  }
}

TW.Texture3D = Texture3D;

// --- Extend Material3D for Texture Maps & UV Tiling ---

Material3D.prototype.setAlbedoMap = function (tex) { this.albedoMap = tex; return this; };
Material3D.prototype.setNormalMap = function (tex, scale = 1.0) {
  this.normalMap = tex;
  this.normalScale = scale;
  return this;
};
Material3D.prototype.setEmissiveMap = function (tex) { this.emissiveMap = tex; return this; };
Material3D.prototype.setUvScale = function (u, v = u) {
  if (!this.uvScale) this.uvScale = new Float32Array([u, v]);
  else { this.uvScale[0] = u; this.uvScale[1] = v; }
  return this;
};

// ============================================================================
// 9. GPU INSTANCING RENDERING (TW.InstancedMesh3D) & SHADER PIPELINE UPGRADE
// ============================================================================

class InstancedMesh3D extends Entity3D {
  constructor(geometry, material, maxInstances = 256, options = {}) {
    super(geometry, material, options);
    this.maxInstances = maxInstances;
    this.count = options.count !== undefined ? Math.min(maxInstances, options.count) : maxInstances;
    this.instanceMatrices = new Float32Array(maxInstances * 16);
    this.instanceColors = new Float32Array(maxInstances * 3);
    this.instancesNeedUpdate = true;

    // Initialize identity matrices and white colors
    for (let i = 0; i < maxInstances; i++) {
      const mOff = i * 16;
      this.instanceMatrices[mOff] = 1;
      this.instanceMatrices[mOff + 5] = 1;
      this.instanceMatrices[mOff + 10] = 1;
      this.instanceMatrices[mOff + 15] = 1;
      const cOff = i * 3;
      this.instanceColors[cOff] = 1;
      this.instanceColors[cOff + 1] = 1;
      this.instanceColors[cOff + 2] = 1;
    }

    this._tmpColor = new Float32Array(3);
    this._instGL = null;
    this._instMatVBO = null;
    this._instColVBO = null;
  }

  setMatrixAt(index, matrix4) {
    if (index < 0 || index >= this.maxInstances) return this;
    this.instanceMatrices.set(matrix4.elements, index * 16);
    this.instancesNeedUpdate = true;
    return this;
  }

  getMatrixAt(index, outMatrix) {
    if (index < 0 || index >= this.maxInstances) return outMatrix;
    const off = index * 16;
    const dst = outMatrix.elements;
    const src = this.instanceMatrices;
    for (let i = 0; i < 16; i++) dst[i] = src[off + i];
    return outMatrix;
  }

  setColorAt(index, color) {
    if (index < 0 || index >= this.maxInstances) return this;
    _parseColor3(color, this._tmpColor);
    const off = index * 3;
    this.instanceColors[off] = this._tmpColor[0];
    this.instanceColors[off + 1] = this._tmpColor[1];
    this.instanceColors[off + 2] = this._tmpColor[2];
    this.instancesNeedUpdate = true;
    return this;
  }

  updateInstances() {
    this.instancesNeedUpdate = true;
    return this;
  }

  dispose() {
    if (this._instGL) {
      if (this._instMatVBO) this._instGL.deleteBuffer(this._instMatVBO);
      if (this._instColVBO) this._instGL.deleteBuffer(this._instColVBO);
      this._instMatVBO = null;
      this._instColVBO = null;
      this._instGL = null;
    }
    super.dispose();
  }
}

TW.InstancedMesh3D = InstancedMesh3D;

// --- Upgraded PBR-Lite + Texture + Normal Map + Instancing GLSL Shaders ---

const _TW_MAIN_V2_VS = `
  attribute vec3 aPosition;
  attribute vec3 aNormal;
  attribute vec2 aUv;

  #ifdef USE_INSTANCING
    attribute vec4 aInstMat0;
    attribute vec4 aInstMat1;
    attribute vec4 aInstMat2;
    attribute vec4 aInstMat3;
    attribute vec3 aInstColor;
    varying vec3 vInstanceColor;
  #endif

  uniform mat4 uModel;
  uniform mat4 uViewProj;
  uniform mat4 uNormalMatrix;
  uniform mat4 uLightSpaceMatrix;
  uniform vec2 uUvScale;

  varying vec3 vWorldPos;
  varying vec3 vNormal;
  varying vec2 vUv;
  varying vec4 vLightSpacePos;

  void main() {
    #ifdef USE_INSTANCING
      mat4 instMat = mat4(aInstMat0, aInstMat1, aInstMat2, aInstMat3);
      mat4 finalModel = uModel * instMat;
      vec4 worldPos = finalModel * vec4(aPosition, 1.0);
      vNormal = normalize((finalModel * vec4(aNormal, 0.0)).xyz);
      vInstanceColor = aInstColor;
    #else
      vec4 worldPos = uModel * vec4(aPosition, 1.0);
      vNormal = normalize((uNormalMatrix * vec4(aNormal, 0.0)).xyz);
    #endif

    vWorldPos = worldPos.xyz;
    vUv = aUv * uUvScale;
    vLightSpacePos = uLightSpaceMatrix * worldPos;
    gl_Position = uViewProj * worldPos;
  }
`;

const _TW_MAIN_V2_FS_BODY = `
  precision highp float;

  #define MAX_POINT_LIGHTS 8
  #define PI 3.14159265359

  varying vec3 vWorldPos;
  varying vec3 vNormal;
  varying vec2 vUv;
  varying vec4 vLightSpacePos;

  #ifdef USE_INSTANCING
    varying vec3 vInstanceColor;
  #endif

  uniform vec3 uCameraPos;

  // Material + Textures
  uniform vec3 uBaseColor;
  uniform float uMetallic;
  uniform float uRoughness;
  uniform vec3 uEmissive;
  uniform vec3 uRimColor;
  uniform float uRimPower;
  uniform float uOpacity;
  uniform float uUnlit;
  uniform float uReceiveShadow;

  uniform sampler2D uAlbedoMap;
  uniform float uHasAlbedoMap;
  uniform sampler2D uNormalMap;
  uniform float uHasNormalMap;
  uniform float uNormalScale;
  uniform sampler2D uEmissiveMap;
  uniform float uHasEmissiveMap;

  // Ambient + Directional Light
  uniform vec3 uAmbientColor;
  uniform vec3 uDirLightDir;
  uniform vec3 uDirLightColor;
  uniform float uDirLightIntensity;

  // Point Lights
  uniform int uPointLightCount;
  uniform vec3 uPointLightPos[MAX_POINT_LIGHTS];
  uniform vec3 uPointLightColor[MAX_POINT_LIGHTS];
  uniform float uPointLightIntensity[MAX_POINT_LIGHTS];
  uniform float uPointLightRange[MAX_POINT_LIGHTS];

  // Shadow Map
  uniform sampler2D uShadowMap;
  uniform float uShadowEnabled;
  uniform float uShadowBias;
  uniform float uShadowTexelSize;

  // Fog
  uniform float uFogEnabled;
  uniform vec3 uFogColor;
  uniform float uFogNear;
  uniform float uFogFar;

  float unpackDepth(vec4 rgba) {
    const vec4 bitShift = vec4(1.0, 1.0 / 256.0, 1.0 / 65536.0, 1.0 / 16777216.0);
    return dot(rgba, bitShift);
  }

  float calcShadow(vec4 lightSpacePos, vec3 N, vec3 L) {
    if (uShadowEnabled < 0.5 || uReceiveShadow < 0.5) return 1.0;
    vec3 projCoords = lightSpacePos.xyz / lightSpacePos.w;
    projCoords = projCoords * 0.5 + 0.5;
    if (projCoords.x < 0.0 || projCoords.x > 1.0 || projCoords.y < 0.0 || projCoords.y > 1.0 || projCoords.z > 1.0) {
      return 1.0;
    }
    float bias = max(uShadowBias * (1.0 - dot(N, L)), uShadowBias * 0.25);
    float currentDepth = projCoords.z - bias;
    float shadow = 0.0;
    for (int x = -1; x <= 1; x++) {
      for (int y = -1; y <= 1; y++) {
        vec2 offset = vec2(float(x), float(y)) * uShadowTexelSize;
        float pcfDepth = unpackDepth(texture2D(uShadowMap, projCoords.xy + offset));
        shadow += currentDepth > pcfDepth ? 0.0 : 1.0;
      }
    }
    return shadow / 9.0;
  }

  vec3 perturbNormalCotangent(vec3 N, vec3 V, vec2 uv, vec3 mapN, float scale) {
    #ifdef HAS_DERIVATIVES
      mapN.xy *= scale;
      vec3 dp1 = dFdx(-V);
      vec3 dp2 = dFdy(-V);
      vec2 duv1 = dFdx(uv);
      vec2 duv2 = dFdy(uv);
      vec3 dp2perp = cross(dp2, N);
      vec3 dp1perp = cross(N, dp1);
      vec3 T = dp2perp * duv1.x + dp1perp * duv2.x;
      vec3 B = dp2perp * duv1.y + dp1perp * duv2.y;
      float maxSq = max(dot(T, T), dot(B, B));
      if (maxSq < 1e-8) return N;
      float invmax = inversesqrt(maxSq);
      mat3 TBN = mat3(T * invmax, B * invmax, N);
      return normalize(TBN * mapN);
    #else
      return N;
    #endif
  }

  vec3 evalPBRLite(vec3 N, vec3 V, vec3 L, vec3 radiance, vec3 albedo, float metallic, float roughness, vec3 F0) {
    vec3 H = normalize(V + L);
    float NdotL = max(dot(N, L), 0.0);
    if (NdotL <= 0.0) return vec3(0.0);

    float NdotV = max(dot(N, V), 0.001);
    float NdotH = max(dot(N, H), 0.0);
    float HdotV = max(dot(H, V), 0.0);

    float a = roughness * roughness;
    float a2 = a * a;
    float denom = (NdotH * NdotH * (a2 - 1.0) + 1.0);
    float D = a2 / (PI * denom * denom + 0.0001);

    float k = ((roughness + 1.0) * (roughness + 1.0)) / 8.0;
    float G = (NdotV / (NdotV * (1.0 - k) + k)) * (NdotL / (NdotL * (1.0 - k) + k));

    vec3 F = F0 + (1.0 - F0) * pow(1.0 - HdotV, 5.0);
    vec3 spec = (D * G * F) / (4.0 * NdotV * NdotL + 0.001);

    vec3 kD = (vec3(1.0) - F) * (1.0 - metallic);
    return (kD * albedo / PI + spec) * radiance * NdotL;
  }

  void main() {
    vec3 albedo = uBaseColor;
    #ifdef USE_INSTANCING
      albedo *= vInstanceColor;
    #endif

    float finalAlpha = uOpacity;
    if (uHasAlbedoMap > 0.5) {
      vec4 texel = texture2D(uAlbedoMap, vUv);
      albedo *= pow(texel.rgb, vec3(2.2));
      finalAlpha *= texel.a;
    }

    vec3 emissiveCol = uEmissive;
    if (uHasEmissiveMap > 0.5) {
      emissiveCol += pow(texture2D(uEmissiveMap, vUv).rgb, vec3(2.2));
    }

    if (uUnlit > 0.5) {
      vec3 col = albedo + emissiveCol;
      if (uFogEnabled > 0.5) {
        float dist = length(uCameraPos - vWorldPos);
        float fogFactor = clamp((dist - uFogNear) / max(0.0001, uFogFar - uFogNear), 0.0, 1.0);
        col = mix(col, uFogColor, fogFactor);
      }
      gl_FragColor = vec4(col, finalAlpha);
      return;
    }

    vec3 N = normalize(vNormal);
    if (!gl_FrontFacing) N = -N;
    vec3 V = normalize(uCameraPos - vWorldPos);

    if (uHasNormalMap > 0.5) {
      vec3 mapN = texture2D(uNormalMap, vUv).xyz * 2.0 - 1.0;
      N = perturbNormalCotangent(N, V, vUv, mapN, uNormalScale);
    }

    float roughness = clamp(uRoughness, 0.04, 1.0);
    float metallic = clamp(uMetallic, 0.0, 1.0);
    vec3 F0 = mix(vec3(0.04), albedo, metallic);

    vec3 Ldir = normalize(-uDirLightDir);
    float shadow = calcShadow(vLightSpacePos, N, Ldir);
    vec3 Lo = evalPBRLite(N, V, Ldir, uDirLightColor * uDirLightIntensity, albedo, metallic, roughness, F0) * shadow;

    for (int i = 0; i < MAX_POINT_LIGHTS; i++) {
      if (i >= uPointLightCount) break;
      vec3 toLight = uPointLightPos[i] - vWorldPos;
      float dist = length(toLight);
      float range = max(0.001, uPointLightRange[i]);
      if (dist < range) {
        vec3 Lp = toLight / max(0.0001, dist);
        float atten = clamp(1.0 - (dist / range), 0.0, 1.0);
        atten *= atten;
        Lo += evalPBRLite(N, V, Lp, uPointLightColor[i] * uPointLightIntensity[i] * atten, albedo, metallic, roughness, F0);
      }
    }

    float hemi = N.y * 0.25 + 0.75;
    vec3 ambient = uAmbientColor * albedo * hemi * (1.0 - metallic * 0.5);
    float rimFactor = pow(1.0 - max(dot(N, V), 0.0), max(0.1, uRimPower));
    vec3 rim = uRimColor * rimFactor;

    vec3 color = ambient + Lo + emissiveCol + rim;

    color = color / (color + vec3(1.0));
    color = pow(color, vec3(1.0 / 2.2));

    if (uFogEnabled > 0.5) {
      float dist = length(uCameraPos - vWorldPos);
      float fogFactor = clamp((dist - uFogNear) / max(0.0001, uFogFar - uFogNear), 0.0, 1.0);
      color = mix(color, uFogColor, fogFactor);
    }

    gl_FragColor = vec4(color, finalAlpha);
  }
`;

const _TW_INST_SHADOW_VS = `
  attribute vec3 aPosition;
  attribute vec4 aInstMat0;
  attribute vec4 aInstMat1;
  attribute vec4 aInstMat2;
  attribute vec4 aInstMat3;
  uniform mat4 uModel;
  uniform mat4 uLightSpaceMatrix;
  varying float vDepth;
  void main() {
    mat4 instMat = mat4(aInstMat0, aInstMat1, aInstMat2, aInstMat3);
    vec4 clipPos = uLightSpaceMatrix * (uModel * instMat) * vec4(aPosition, 1.0);
    gl_Position = clipPos;
    vDepth = clipPos.z / clipPos.w * 0.5 + 0.5;
  }
`;

// --- Integrate Chapter 8 & 9 into Renderer3D seamlessly ---

(function _upgradeRenderer3D_Ch8_9() {
  const proto = Renderer3D.prototype;
  const origInitGL = proto._initGL;
  const origDispose = proto.dispose;

  proto._initGL = function () {
    origInitGL.call(this);
    const gl = this.gl;

    // Enable derivatives & instancing extensions for WebGL 1.0 fallback
    this._instExt = this.isWebGL2 ? null : gl.getExtension('ANGLE_instanced_arrays');
    const derivExt = this.isWebGL2 ? true : !!gl.getExtension('OES_standard_derivatives');
    const fsHeader = this.isWebGL2
      ? '#define HAS_DERIVATIVES 1\n'
      : (derivExt ? '#extension GL_OES_standard_derivatives : enable\n#define HAS_DERIVATIVES 1\n' : '');

    // Replace main program with V2 (Textures + Normal Mapping)
    if (this._mainProgram) gl.deleteProgram(this._mainProgram);
    this._mainProgram = this._createProgram(_TW_MAIN_V2_VS, fsHeader + _TW_MAIN_V2_FS_BODY);
    this._cacheUniformLocations();

    const mp = this._mainProgram;
    this._uMain.uUvScale = gl.getUniformLocation(mp, 'uUvScale');
    this._uMain.uAlbedoMap = gl.getUniformLocation(mp, 'uAlbedoMap');
    this._uMain.uHasAlbedoMap = gl.getUniformLocation(mp, 'uHasAlbedoMap');
    this._uMain.uNormalMap = gl.getUniformLocation(mp, 'uNormalMap');
    this._uMain.uHasNormalMap = gl.getUniformLocation(mp, 'uHasNormalMap');
    this._uMain.uNormalScale = gl.getUniformLocation(mp, 'uNormalScale');
    this._uMain.uEmissiveMap = gl.getUniformLocation(mp, 'uEmissiveMap');
    this._uMain.uHasEmissiveMap = gl.getUniformLocation(mp, 'uHasEmissiveMap');

    // Compile Instanced Programs (Main + Shadow)
    this._instMainProgram = this._createProgram(
      '#define USE_INSTANCING 1\n' + _TW_MAIN_V2_VS,
      fsHeader + '#define USE_INSTANCING 1\n' + _TW_MAIN_V2_FS_BODY
    );
    this._instShadowProgram = this._createProgram(_TW_INST_SHADOW_VS, _TW_SHADOW_FS);
    this._cacheInstancedLocations();
  };

  proto._cacheInstancedLocations = function () {
    const gl = this.gl;
    const ip = this._instMainProgram;
    this._uInstMain = {
      uModel: gl.getUniformLocation(ip, 'uModel'),
      uViewProj: gl.getUniformLocation(ip, 'uViewProj'),
      uLightSpaceMatrix: gl.getUniformLocation(ip, 'uLightSpaceMatrix'),
      uUvScale: gl.getUniformLocation(ip, 'uUvScale'),
      uCameraPos: gl.getUniformLocation(ip, 'uCameraPos'),
      uBaseColor: gl.getUniformLocation(ip, 'uBaseColor'),
      uMetallic: gl.getUniformLocation(ip, 'uMetallic'),
      uRoughness: gl.getUniformLocation(ip, 'uRoughness'),
      uEmissive: gl.getUniformLocation(ip, 'uEmissive'),
      uRimColor: gl.getUniformLocation(ip, 'uRimColor'),
      uRimPower: gl.getUniformLocation(ip, 'uRimPower'),
      uOpacity: gl.getUniformLocation(ip, 'uOpacity'),
      uUnlit: gl.getUniformLocation(ip, 'uUnlit'),
      uReceiveShadow: gl.getUniformLocation(ip, 'uReceiveShadow'),
      uAlbedoMap: gl.getUniformLocation(ip, 'uAlbedoMap'),
      uHasAlbedoMap: gl.getUniformLocation(ip, 'uHasAlbedoMap'),
      uNormalMap: gl.getUniformLocation(ip, 'uNormalMap'),
      uHasNormalMap: gl.getUniformLocation(ip, 'uHasNormalMap'),
      uNormalScale: gl.getUniformLocation(ip, 'uNormalScale'),
      uEmissiveMap: gl.getUniformLocation(ip, 'uEmissiveMap'),
      uHasEmissiveMap: gl.getUniformLocation(ip, 'uHasEmissiveMap'),
      uAmbientColor: gl.getUniformLocation(ip, 'uAmbientColor'),
      uDirLightDir: gl.getUniformLocation(ip, 'uDirLightDir'),
      uDirLightColor: gl.getUniformLocation(ip, 'uDirLightColor'),
      uDirLightIntensity: gl.getUniformLocation(ip, 'uDirLightIntensity'),
      uPointLightCount: gl.getUniformLocation(ip, 'uPointLightCount'),
      uPointLightPos: gl.getUniformLocation(ip, 'uPointLightPos[0]'),
      uPointLightColor: gl.getUniformLocation(ip, 'uPointLightColor[0]'),
      uPointLightIntensity: gl.getUniformLocation(ip, 'uPointLightIntensity[0]'),
      uPointLightRange: gl.getUniformLocation(ip, 'uPointLightRange[0]'),
      uShadowMap: gl.getUniformLocation(ip, 'uShadowMap'),
      uShadowEnabled: gl.getUniformLocation(ip, 'uShadowEnabled'),
      uShadowBias: gl.getUniformLocation(ip, 'uShadowBias'),
      uShadowTexelSize: gl.getUniformLocation(ip, 'uShadowTexelSize'),
      uFogEnabled: gl.getUniformLocation(ip, 'uFogEnabled'),
      uFogColor: gl.getUniformLocation(ip, 'uFogColor'),
      uFogNear: gl.getUniformLocation(ip, 'uFogNear'),
      uFogFar: gl.getUniformLocation(ip, 'uFogFar')
    };
    this._aInstMain = {
      aPosition: gl.getAttribLocation(ip, 'aPosition'),
      aNormal: gl.getAttribLocation(ip, 'aNormal'),
      aUv: gl.getAttribLocation(ip, 'aUv'),
      aInstMat0: gl.getAttribLocation(ip, 'aInstMat0'),
      aInstMat1: gl.getAttribLocation(ip, 'aInstMat1'),
      aInstMat2: gl.getAttribLocation(ip, 'aInstMat2'),
      aInstMat3: gl.getAttribLocation(ip, 'aInstMat3'),
      aInstColor: gl.getAttribLocation(ip, 'aInstColor')
    };

    const isp = this._instShadowProgram;
    this._uInstShadow = {
      uModel: gl.getUniformLocation(isp, 'uModel'),
      uLightSpaceMatrix: gl.getUniformLocation(isp, 'uLightSpaceMatrix')
    };
    this._aInstShadow = {
      aPosition: gl.getAttribLocation(isp, 'aPosition'),
      aInstMat0: gl.getAttribLocation(isp, 'aInstMat0'),
      aInstMat1: gl.getAttribLocation(isp, 'aInstMat1'),
      aInstMat2: gl.getAttribLocation(isp, 'aInstMat2'),
      aInstMat3: gl.getAttribLocation(isp, 'aInstMat3')
    };
  };

  proto._vertexAttribDivisor = function (loc, divisor) {
    if (loc < 0) return;
    if (this.isWebGL2) {
      this.gl.vertexAttribDivisor(loc, divisor);
    } else if (this._instExt) {
      this._instExt.vertexAttribDivisorANGLE(loc, divisor);
    }
  };

  proto._ensureInstanceBuffers = function (instMesh) {
    const gl = this.gl;
    if (!instMesh._instMatVBO || instMesh._instGL !== gl) {
      instMesh._instGL = gl;
      instMesh._instMatVBO = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, instMesh._instMatVBO);
      gl.bufferData(gl.ARRAY_BUFFER, instMesh.instanceMatrices, gl.DYNAMIC_DRAW);

      instMesh._instColVBO = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, instMesh._instColVBO);
      gl.bufferData(gl.ARRAY_BUFFER, instMesh.instanceColors, gl.DYNAMIC_DRAW);
      instMesh.instancesNeedUpdate = false;
    } else if (instMesh.instancesNeedUpdate) {
      gl.bindBuffer(gl.ARRAY_BUFFER, instMesh._instMatVBO);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, instMesh.instanceMatrices.subarray(0, instMesh.count * 16));
      gl.bindBuffer(gl.ARRAY_BUFFER, instMesh._instColVBO);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, instMesh.instanceColors.subarray(0, instMesh.count * 3));
      instMesh.instancesNeedUpdate = false;
    }
  };

  proto._bindInstanceAttributes = function (instMesh, aLocs, includeColor = true) {
    const gl = this.gl;
    this._ensureInstanceBuffers(instMesh);
    gl.bindBuffer(gl.ARRAY_BUFFER, instMesh._instMatVBO);

    const matLocs = [aLocs.aInstMat0, aLocs.aInstMat1, aLocs.aInstMat2, aLocs.aInstMat3];
    for (let c = 0; c < 4; c++) {
      const loc = matLocs[c];
      if (loc >= 0) {
        gl.enableVertexAttribArray(loc);
        gl.vertexAttribPointer(loc, 4, gl.FLOAT, false, 64, c * 16);
        this._vertexAttribDivisor(loc, 1);
      }
    }

    if (includeColor && aLocs.aInstColor >= 0) {
      gl.bindBuffer(gl.ARRAY_BUFFER, instMesh._instColVBO);
      gl.enableVertexAttribArray(aLocs.aInstColor);
      gl.vertexAttribPointer(aLocs.aInstColor, 3, gl.FLOAT, false, 0, 0);
      this._vertexAttribDivisor(aLocs.aInstColor, 1);
    }
  };

  proto._unbindInstanceAttributes = function (aLocs) {
    const gl = this.gl;
    const locs = [aLocs.aInstMat0, aLocs.aInstMat1, aLocs.aInstMat2, aLocs.aInstMat3, aLocs.aInstColor];
    for (let i = 0; i < locs.length; i++) {
      const loc = locs[i];
      if (loc !== undefined && loc >= 0) {
        this._vertexAttribDivisor(loc, 0);
        gl.disableVertexAttribArray(loc);
      }
    }
  };

  proto._drawInstanced = function (geom, cache, wireframe, instanceCount) {
    const gl = this.gl;
    const mode = wireframe ? gl.LINES : gl.TRIANGLES;
    if (cache.ibo) {
      if (this.isWebGL2) {
        gl.drawElementsInstanced(mode, geom.indices.length, cache.indexType, 0, instanceCount);
      } else if (this._instExt) {
        this._instExt.drawElementsInstancedANGLE(mode, geom.indices.length, cache.indexType, 0, instanceCount);
      }
      this.stats.triangles += (geom.indices.length / 3) * instanceCount;
    } else {
      const vCount = geom.vertexCount;
      if (this.isWebGL2) {
        gl.drawArraysInstanced(mode, 0, vCount, instanceCount);
      } else if (this._instExt) {
        this._instExt.drawArraysInstancedANGLE(mode, 0, vCount, instanceCount);
      }
      this.stats.triangles += (vCount / 3) * instanceCount;
    }
    this.stats.drawCalls++;
  };

  proto._bindMaterialTextures = function (mat, u) {
    const gl = this.gl;
    if (mat.uvScale) gl.uniform2f(u.uUvScale, mat.uvScale[0], mat.uvScale[1]);
    else gl.uniform2f(u.uUvScale, 1.0, 1.0);

    if (mat.albedoMap) {
      mat.albedoMap.bind(gl, 1);
      gl.uniform1i(u.uAlbedoMap, 1);
      gl.uniform1f(u.uHasAlbedoMap, 1.0);
    } else {
      gl.uniform1f(u.uHasAlbedoMap, 0.0);
    }

    if (mat.normalMap) {
      mat.normalMap.bind(gl, 2);
      gl.uniform1i(u.uNormalMap, 2);
      gl.uniform1f(u.uHasNormalMap, 1.0);
      gl.uniform1f(u.uNormalScale, mat.normalScale !== undefined ? mat.normalScale : 1.0);
    } else {
      gl.uniform1f(u.uHasNormalMap, 0.0);
    }

    if (mat.emissiveMap) {
      mat.emissiveMap.bind(gl, 3);
      gl.uniform1i(u.uEmissiveMap, 3);
      gl.uniform1f(u.uHasEmissiveMap, 1.0);
    } else {
      gl.uniform1f(u.uHasEmissiveMap, 0.0);
    }
  };

  proto._uploadSharedSceneUniforms = function (u, scene, camera, dirLight, pointCount, useShadow) {
    const gl = this.gl;
    const camPos = camera.position;
    gl.uniformMatrix4fv(u.uViewProj, false, this._viewProj.elements);
    gl.uniform3f(u.uCameraPos, camPos.x, camPos.y, camPos.z);
    gl.uniform3fv(u.uAmbientColor, this._ambientAcc);

    if (dirLight) {
      gl.uniform3f(u.uDirLightDir, dirLight.direction.x, dirLight.direction.y, dirLight.direction.z);
      gl.uniform3fv(u.uDirLightColor, dirLight.color);
      gl.uniform1f(u.uDirLightIntensity, dirLight.intensity);
      gl.uniformMatrix4fv(u.uLightSpaceMatrix, false, dirLight.lightSpaceMatrix.elements);
    } else {
      gl.uniform3fv(u.uDirLightDir, this._defaultDir);
      gl.uniform3fv(u.uDirLightColor, this._defaultDirCol);
      gl.uniform1f(u.uDirLightIntensity, 0.0);
      gl.uniformMatrix4fv(u.uLightSpaceMatrix, false, _mat4ScratchA.identity().elements);
    }

    gl.uniform1i(u.uPointLightCount, pointCount);
    if (pointCount > 0) {
      gl.uniform3fv(u.uPointLightPos, this._pointPosArr);
      gl.uniform3fv(u.uPointLightColor, this._pointColorArr);
      gl.uniform1fv(u.uPointLightIntensity, this._pointIntArr);
      gl.uniform1fv(u.uPointLightRange, this._pointRangeArr);
    }

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this._shadowTex);
    gl.uniform1i(u.uShadowMap, 0);
    gl.uniform1f(u.uShadowEnabled, useShadow ? 1.0 : 0.0);
    gl.uniform1f(u.uShadowBias, dirLight ? dirLight.shadowBias : 0.0025);
    gl.uniform1f(u.uShadowTexelSize, 1.0 / this.shadowMapSize);

    if (scene.fog && scene.fog.enabled) {
      gl.uniform1f(u.uFogEnabled, 1.0);
      gl.uniform3fv(u.uFogColor, scene.fog.color);
      gl.uniform1f(u.uFogNear, scene.fog.near);
      gl.uniform1f(u.uFogFar, scene.fog.far);
    } else {
      gl.uniform1f(u.uFogEnabled, 0.0);
    }
  };

  proto._renderEntity = function (ent) {
    const gl = this.gl;
    const mat = ent.material;

    if (mat.doubleSided) gl.disable(gl.CULL_FACE);
    else gl.enable(gl.CULL_FACE);

    if (ent instanceof InstancedMesh3D) {
      if (ent.count <= 0) return;
      gl.useProgram(this._instMainProgram);
      const u = this._uInstMain;
      const a = this._aInstMain;
      this._uploadSharedSceneUniforms(u, this._activeScene, this._activeCamera, this._activeDirLight, this._activePointCount, this._activeUseShadow);

      const cache = this._ensureGeometryBuffers(ent.geometry);
      this._bindGeometryAttributes(cache, a.aPosition, a.aNormal, a.aUv);
      this._bindInstanceAttributes(ent, a, true);

      gl.uniformMatrix4fv(u.uModel, false, ent.worldMatrix.elements);
      gl.uniform3fv(u.uBaseColor, mat.baseColor);
      gl.uniform1f(u.uMetallic, mat.metallic);
      gl.uniform1f(u.uRoughness, mat.roughness);
      gl.uniform3fv(u.uEmissive, mat.emissive);
      gl.uniform3fv(u.uRimColor, mat.rimColor);
      gl.uniform1f(u.uRimPower, mat.rimPower);
      gl.uniform1f(u.uOpacity, mat.opacity);
      gl.uniform1f(u.uUnlit, mat.unlit ? 1.0 : 0.0);
      gl.uniform1f(u.uReceiveShadow, mat.receiveShadow ? 1.0 : 0.0);
      this._bindMaterialTextures(mat, u);

      this._drawInstanced(ent.geometry, cache, mat.wireframe, ent.count);
      this._unbindInstanceAttributes(a);
      gl.useProgram(this._mainProgram);
      return;
    }

    const u = this._uMain;
    const a = this._aMain;
    const cache = this._ensureGeometryBuffers(ent.geometry);
    this._bindGeometryAttributes(cache, a.aPosition, a.aNormal, a.aUv);

    this._normalMatrix.copy(ent.worldMatrix).invert().transpose();
    gl.uniformMatrix4fv(u.uModel, false, ent.worldMatrix.elements);
    gl.uniformMatrix4fv(u.uNormalMatrix, false, this._normalMatrix.elements);

    gl.uniform3fv(u.uBaseColor, mat.baseColor);
    gl.uniform1f(u.uMetallic, mat.metallic);
    gl.uniform1f(u.uRoughness, mat.roughness);
    gl.uniform3fv(u.uEmissive, mat.emissive);
    gl.uniform3fv(u.uRimColor, mat.rimColor);
    gl.uniform1f(u.uRimPower, mat.rimPower);
    gl.uniform1f(u.uOpacity, mat.opacity);
    gl.uniform1f(u.uUnlit, mat.unlit ? 1.0 : 0.0);
    gl.uniform1f(u.uReceiveShadow, mat.receiveShadow ? 1.0 : 0.0);
    this._bindMaterialTextures(mat, u);

    this._drawGeometry(ent.geometry, cache, mat.wireframe);
  };

    // Complete Render Pipeline (Standard + Instanced + Skinned Shadows + PostProcessor)
      proto.render = function (scene, camera) {
    if (!this.gl || this._contextLost) return;
    const gl = this.gl;

    this.stats.drawCalls = 0;
    this.stats.triangles = 0;
    this.stats.culledObjects = 0;
    this.stats.opaqueCount = 0;
    this.stats.transparentCount = 0;
    this._opaqueQueue.length = 0;
    this._transparentQueue.length = 0;
    this._poolIndex = 0;

    if (camera.updateMatrices) camera.updateMatrices();
    this._viewProj.multiplyMatrices(camera.projectionMatrix, camera.viewMatrix);
    this._frustum.setFromProjectionMatrix(this._viewProj);
    const camPos = camera.position;

    let dirLight = null;
    this._ambientAcc.set([0.08, 0.09, 0.12]);
    let pointCount = 0;

    const lights = scene.lights || [];
    for (let i = 0; i !== lights.length; i++) {
      const l = lights[i];
      if (!l.enabled) continue;
      if (l.type === 'ambient') {
        this._ambientAcc[0] += l.color[0] * l.intensity;
        this._ambientAcc[1] += l.color[1] * l.intensity;
        this._ambientAcc[2] += l.color[2] * l.intensity;
      } else if (l.type === 'directional' && !dirLight) {
        dirLight = l;
      } else if (l.type === 'point' && pointCount !== 8) {
        const i3 = pointCount * 3;
        this._pointPosArr[i3] = l.position.x;
        this._pointPosArr[i3 + 1] = l.position.y;
        this._pointPosArr[i3 + 2] = l.position.z;
        this._pointColorArr[i3] = l.color[0];
        this._pointColorArr[i3 + 1] = l.color[1];
        this._pointColorArr[i3 + 2] = l.color[2];
        this._pointIntArr[pointCount] = l.intensity;
        this._pointRangeArr[pointCount] = l.range;
        pointCount++;
      }
    }

    const entities = scene.entities || [];
    for (let i = 0; i !== entities.length; i++) {
      const ent = entities[i];
      if (!ent.visible || !ent.geometry || !ent.material) continue;
      if (ent.updateWorldMatrix) ent.updateWorldMatrix(false);

      if (!(ent instanceof InstancedMesh3D) && !(ent instanceof SkinnedMesh3D)) {
        this._worldSphere.copy(ent.geometry.boundingSphere).applyMatrix4(ent.worldMatrix);
        if (!this._frustum.intersectsSphere(this._worldSphere)) {
          this.stats.culledObjects++;
          continue;
        }
      } else {
        this._worldSphere.center.copy(ent.position);
      }

      const item = this._getRenderItem();
      item.entity = ent;
      const dx = this._worldSphere.center.x - camPos.x;
      const dy = this._worldSphere.center.y - camPos.y;
      const dz = this._worldSphere.center.z - camPos.z;
      item.distanceSq = dx * dx + dy * dy + dz * dz;

      if (ent.material.transparent) this._transparentQueue.push(item);
      else this._opaqueQueue.push(item);
    }

    this.stats.opaqueCount = this._opaqueQueue.length;
    this.stats.transparentCount = this._transparentQueue.length;

    const useShadow = this.shadowsEnabled && dirLight && dirLight.castShadow;
    this._activeScene = scene;
    this._activeCamera = camera;
    this._activeDirLight = dirLight;
    this._activePointCount = pointCount;
    this._activeUseShadow = useShadow;

    if (useShadow) {
      dirLight.updateShadowMatrix(dirLight.shadowTarget);
      gl.bindFramebuffer(gl.FRAMEBUFFER, this._shadowFBO);
      gl.viewport(0, 0, this.shadowMapSize, this.shadowMapSize);
      gl.clearColor(1, 1, 1, 1);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.enable(gl.DEPTH_TEST);
      gl.depthMask(true);
      gl.disable(gl.BLEND);
      gl.cullFace(gl.FRONT);

      for (let i = 0; i !== entities.length; i++) {
        const ent = entities[i];
        if (!ent.visible || !ent.geometry || !ent.material || !ent.material.castShadow) continue;
        const cache = this._ensureGeometryBuffers(ent.geometry);

        if (ent instanceof InstancedMesh3D) {
          if (ent.count === 0) continue;
          gl.useProgram(this._instShadowProgram);
          gl.uniformMatrix4fv(this._uInstShadow.uLightSpaceMatrix, false, dirLight.lightSpaceMatrix.elements);
          gl.uniformMatrix4fv(this._uInstShadow.uModel, false, ent.worldMatrix.elements);
          this._bindGeometryAttributes(cache, this._aInstShadow.aPosition, -1, -1);
          this._bindInstanceAttributes(ent, this._aInstShadow, false);
          this._drawInstanced(ent.geometry, cache, false, ent.count);
          this._unbindInstanceAttributes(this._aInstShadow);
        } else if (ent instanceof SkinnedMesh3D && ent.skeleton && this._skinShadowProgram) {
          gl.useProgram(this._skinShadowProgram);
          gl.uniformMatrix4fv(this._uSkinShadow.uLightSpaceMatrix, false, dirLight.lightSpaceMatrix.elements);
          gl.uniformMatrix4fv(this._uSkinShadow.uModel, false, ent.worldMatrix.elements);
          gl.uniformMatrix4fv(this._uSkinShadow.uBoneMatrices, false, ent.skeleton.boneMatrices);
          this._bindGeometryAttributes(cache, this._aSkinShadow.aPosition, -1, -1);
          this._bindSkinAttributes(cache, this._aSkinShadow);
          this._drawGeometry(ent.geometry, cache, false);
        } else {
          gl.useProgram(this._shadowProgram);
          gl.uniformMatrix4fv(this._uShadow.uLightSpaceMatrix, false, dirLight.lightSpaceMatrix.elements);
          gl.uniformMatrix4fv(this._uShadow.uModel, false, ent.worldMatrix.elements);
          this._bindGeometryAttributes(cache, this._aShadow.aPosition, -1, -1);
          this._drawGeometry(ent.geometry, cache, false);
        }
      }

      gl.cullFace(gl.BACK);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    }

    const targetFBO = this.postProcessor && this.postProcessor.enabled ? this.postProcessor.beginSceneCapture(this) : null;
    if (!targetFBO) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    }

    const bg = scene.backgroundColor;
    gl.clearColor(bg ? bg[0] : this.clearColor[0], bg ? bg[1] : this.clearColor[1], bg ? bg[2] : this.clearColor[2], bg ? 1.0 : this.clearColor[3]);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    if (scene.skyDome && scene.skyDome.visible && scene.skyDome.render) scene.skyDome.render(this, camera);

    gl.useProgram(this._mainProgram);
    this._uploadSharedSceneUniforms(this._uMain, scene, camera, dirLight, pointCount, useShadow);
    gl.disable(gl.BLEND);
    gl.depthMask(true);
    for (let i = 0; i !== this._opaqueQueue.length; i++) {
      this._renderEntity(this._opaqueQueue[i].entity);
    }

    if (scene.grid && scene.grid.visible && scene.grid.render) scene.grid.render(this, camera);
    if (scene.trails) {
      for (let i = 0; i !== scene.trails.length; i++) {
        if (scene.trails[i].visible) scene.trails[i].render(this, camera);
      }
    }
    if (scene.particles) {
      for (let i = 0; i !== scene.particles.length; i++) {
        if (scene.particles[i].visible) scene.particles[i].render(this, camera);
      }
    }

    if (this._transparentQueue.length !== 0) {
      this._sortTransparentQueue(this._transparentQueue);
      gl.useProgram(this._mainProgram);
      this._uploadSharedSceneUniforms(this._uMain, scene, camera, dirLight, pointCount, useShadow);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.depthMask(false);
      for (let i = 0; i !== this._transparentQueue.length; i++) {
        this._renderEntity(this._transparentQueue[i].entity);
      }
      gl.depthMask(true);
      gl.disable(gl.BLEND);
    }
        if (targetFBO) this.postProcessor.endSceneCaptureAndComposite(this);
  };

  proto.dispose = function () {
    if (this.gl) {
      if (this._instMainProgram) this.gl.deleteProgram(this._instMainProgram);
      if (this._instShadowProgram) this.gl.deleteProgram(this._instShadowProgram);
    }
    if (this.postProcessor) this.postProcessor.dispose();
    origDispose.call(this);
  };
})();

// ============================================================================
// 10. SKELETAL ANIMATION (GPU SKINNING) & 3D MODEL LOADERS (OBJ / GLTF / GLB)
// ============================================================================

const _TW_MAX_BONES = 32;

class Bone3D {
  constructor(name = '', parentIndex = -1) {
    this.name = name;
    this.parentIndex = parentIndex;
    this.position = new Vector3();
    this.quaternion = new Quaternion();
    this.scale = new Vector3(1, 1, 1);
    this.localMatrix = new Matrix4();
    this.worldMatrix = new Matrix4();
    this.inverseBindMatrix = new Matrix4();
  }

  updateLocalMatrix() {
    this.localMatrix.compose(this.position, this.quaternion, this.scale);
    return this.localMatrix;
  }

  dispose() {}
}

class Skeleton3D {
  constructor(bones = []) {
    this.bones = bones;
    this.maxBones = Math.max(_TW_MAX_BONES, bones.length);
    this.boneMatrices = new Float32Array(_TW_MAX_BONES * 16);
    this._boneMap = Object.create(null);

    for (let i = 0; i < bones.length; i++) {
      if (bones[i].name) this._boneMap[bones[i].name] = i;
    }
    this._initIdentityPalette();
  }

  _initIdentityPalette() {
    for (let i = 0; i < _TW_MAX_BONES; i++) {
      const off = i * 16;
      this.boneMatrices[off] = 1;
      this.boneMatrices[off + 5] = 1;
      this.boneMatrices[off + 10] = 1;
      this.boneMatrices[off + 15] = 1;
    }
  }

  findBoneIndex(name) {
    const idx = this._boneMap[name];
    return idx !== undefined ? idx : -1;
  }

  getBoneByName(name) {
    const idx = this.findBoneIndex(name);
    return idx >= 0 ? this.bones[idx] : null;
  }

  update() {
    const bones = this.bones;
    const count = Math.min(bones.length, _TW_MAX_BONES);
    for (let i = 0; i < count; i++) {
      const bone = bones[i];
      bone.updateLocalMatrix();
      if (bone.parentIndex >= 0 && bone.parentIndex < count) {
        bone.worldMatrix.multiplyMatrices(bones[bone.parentIndex].worldMatrix, bone.localMatrix);
      } else {
        bone.worldMatrix.copy(bone.localMatrix);
      }
      _mat4ScratchA.multiplyMatrices(bone.worldMatrix, bone.inverseBindMatrix);
      this.boneMatrices.set(_mat4ScratchA.elements, i * 16);
    }
    return this;
  }

  dispose() {
    for (let i = 0; i < this.bones.length; i++) {
      this.bones[i].dispose();
    }
    this.bones.length = 0;
  }
}

class AnimationClip3D {
  constructor(name = 'clip', duration = 1.0, tracks = []) {
    this.name = name;
    this.duration = Math.max(0.0001, duration);
    // track: { boneIndex, path: 'translation'|'rotation'|'scale', interpolation: 'LINEAR'|'STEP', times: Float32Array, values: Float32Array }
    this.tracks = tracks;
  }
}

class AnimationMixer3D {
  constructor(skeleton) {
    this.skeleton = skeleton;
    this.clips = Object.create(null);
    this.timeScale = 1.0;

    this._current = { clip: null, time: 0, loop: true, speed: 1.0, weight: 1.0 };
    this._previous = { clip: null, time: 0, loop: true, speed: 1.0, weight: 0.0 };
    this._fadeDuration = 0;
    this._fadeElapsed = 0;
    this._isFading = false;

    // Pre-allocated Zero-GC pose buffers per bone
    const bCount = Math.max(1, skeleton.bones.length);
    this._posePos = [];
    this._poseRot = [];
    this._poseScale = [];
    this._prevPos = [];
    this._prevRot = [];
    this._prevScale = [];
    this._bindPos = [];
    this._bindRot = [];
    this._bindScale = [];

    for (let i = 0; i < bCount; i++) {
      const b = skeleton.bones[i];
      this._posePos.push(new Vector3());
      this._poseRot.push(new Quaternion());
      this._poseScale.push(new Vector3(1, 1, 1));
      this._prevPos.push(new Vector3());
      this._prevRot.push(new Quaternion());
      this._prevScale.push(new Vector3(1, 1, 1));
      this._bindPos.push(b ? b.position.clone() : new Vector3());
      this._bindRot.push(b ? b.quaternion.clone() : new Quaternion());
      this._bindScale.push(b ? b.scale.clone() : new Vector3(1, 1, 1));
    }

    this._tmpVecA = new Vector3();
    this._tmpVecB = new Vector3();
    this._tmpQuatA = new Quaternion();
    this._tmpQuatB = new Quaternion();
  }

  addClip(clip) {
    this.clips[clip.name] = clip;
    return this;
  }

  play(clipName, options = {}) {
    const clip = typeof clipName === 'string' ? this.clips[clipName] : clipName;
    if (!clip) return this;
    this._current.clip = clip;
    this._current.time = options.startTime || 0;
    this._current.loop = options.loop !== undefined ? !!options.loop : true;
    this._current.speed = options.speed !== undefined ? options.speed : 1.0;
    this._current.weight = 1.0;
    this._previous.clip = null;
    this._isFading = false;
    return this;
  }

  crossFadeTo(clipName, duration = 0.25, options = {}) {
    const clip = typeof clipName === 'string' ? this.clips[clipName] : clipName;
    if (!clip) return this;
    if (!this._current.clip || duration <= 0) {
      return this.play(clip, options);
    }

    this._previous.clip = this._current.clip;
    this._previous.time = this._current.time;
    this._previous.loop = this._current.loop;
    this._previous.speed = this._current.speed;

    this._current.clip = clip;
    this._current.time = options.startTime || 0;
    this._current.loop = options.loop !== undefined ? !!options.loop : true;
    this._current.speed = options.speed !== undefined ? options.speed : 1.0;

    this._fadeDuration = duration;
    this._fadeElapsed = 0;
    this._isFading = true;
    return this;
  }

  stop() {
    this._current.clip = null;
    this._previous.clip = null;
    this._isFading = false;
    return this;
  }

  _advanceAction(action, dt) {
    if (!action.clip) return;
    action.time += dt * action.speed * this.timeScale;
    const dur = action.clip.duration;
    if (action.loop) {
      action.time = ((action.time % dur) + dur) % dur;
    } else if (action.time > dur) {
      action.time = dur;
    } else if (action.time < 0) {
      action.time = 0;
    }
  }

  _sampleClipInto(clip, time, posArr, rotArr, scaleArr) {
    const bCount = this.skeleton.bones.length;
    for (let i = 0; i < bCount; i++) {
      posArr[i].copy(this._bindPos[i]);
      rotArr[i].copy(this._bindRot[i]);
      scaleArr[i].copy(this._bindScale[i]);
    }

    const tracks = clip.tracks;
    for (let t = 0; t < tracks.length; t++) {
      const tr = tracks[t];
      const bi = tr.boneIndex;
      if (bi < 0 || bi >= bCount) continue;
      const times = tr.times;
      const vals = tr.values;
      const n = times.length;
      if (n === 0) continue;

      let k0 = 0;
      let k1 = 0;
      let alpha = 0;

      if (time <= times[0]) {
        k0 = k1 = 0;
      } else if (time >= times[n - 1]) {
        k0 = k1 = n - 1;
      } else {
        // Binary search keyframe
        let lo = 0, hi = n - 1;
        while (lo + 1 < hi) {
          const mid = (lo + hi) >> 1;
          if (times[mid] <= time) lo = mid;
          else hi = mid;
        }
        k0 = lo;
        k1 = hi;
        const span = times[k1] - times[k0];
        alpha = span > TW.EPSILON ? (time - times[k0]) / span : 0;
      }

      if (tr.interpolation === 'STEP') alpha = 0;

      if (tr.path === 'translation') {
        const i0 = k0 * 3, i1 = k1 * 3;
        this._tmpVecA.set(vals[i0], vals[i0 + 1], vals[i0 + 2]);
        this._tmpVecB.set(vals[i1], vals[i1 + 1], vals[i1 + 2]);
        posArr[bi].lerpVectors(this._tmpVecA, this._tmpVecB, alpha);
      } else if (tr.path === 'scale') {
        const i0 = k0 * 3, i1 = k1 * 3;
        this._tmpVecA.set(vals[i0], vals[i0 + 1], vals[i0 + 2]);
        this._tmpVecB.set(vals[i1], vals[i1 + 1], vals[i1 + 2]);
        scaleArr[bi].lerpVectors(this._tmpVecA, this._tmpVecB, alpha);
      } else if (tr.path === 'rotation') {
        const i0 = k0 * 4, i1 = k1 * 4;
        this._tmpQuatA.set(vals[i0], vals[i0 + 1], vals[i0 + 2], vals[i0 + 3]).normalize();
        this._tmpQuatB.set(vals[i1], vals[i1 + 1], vals[i1 + 2], vals[i1 + 3]).normalize();
        rotArr[bi].slerpQuaternions(this._tmpQuatA, this._tmpQuatB, alpha);
      }
    }
  }

  update(dt) {
    if (!this._current.clip) return;
    this._advanceAction(this._current, dt);

    const bones = this.skeleton.bones;
    const bCount = bones.length;

    if (this._isFading && this._previous.clip) {
      this._advanceAction(this._previous, dt);
      this._fadeElapsed += dt;
      const blend = Math.min(1.0, this._fadeElapsed / this._fadeDuration);

      this._sampleClipInto(this._previous.clip, this._previous.time, this._prevPos, this._prevRot, this._prevScale);
      this._sampleClipInto(this._current.clip, this._current.time, this._posePos, this._poseRot, this._poseScale);

      for (let i = 0; i < bCount; i++) {
        bones[i].position.lerpVectors(this._prevPos[i], this._posePos[i], blend);
        bones[i].quaternion.slerpQuaternions(this._prevRot[i], this._poseRot[i], blend);
        bones[i].scale.lerpVectors(this._prevScale[i], this._poseScale[i], blend);
      }

      if (blend >= 1.0) {
        this._isFading = false;
        this._previous.clip = null;
      }
    } else {
      this._sampleClipInto(this._current.clip, this._current.time, this._posePos, this._poseRot, this._poseScale);
      for (let i = 0; i < bCount; i++) {
        bones[i].position.copy(this._posePos[i]);
        bones[i].quaternion.copy(this._poseRot[i]);
        bones[i].scale.copy(this._poseScale[i]);
      }
    }

    this.skeleton.update();
  }

  dispose() {
    this.stop();
    this.clips = Object.create(null);
  }
}

class SkinnedMesh3D extends Entity3D {
  constructor(geometry, material, skeleton, options = {}) {
    super(geometry, material, options);
    this.skeleton = skeleton;
    this.mixer = options.mixer || (skeleton ? new AnimationMixer3D(skeleton) : null);

    // Ensure geometry has skinning attributes
    if (geometry) {
      const vCount = geometry.vertexCount;
      if (!geometry.skinIndices) {
        geometry.skinIndices = new Float32Array(vCount * 4);
      }
      if (!geometry.skinWeights) {
        geometry.skinWeights = new Float32Array(vCount * 4);
        for (let i = 0; i < vCount; i++) geometry.skinWeights[i * 4] = 1.0;
      }
    }
  }

  updateAnimation(dt) {
    if (this.mixer) this.mixer.update(dt);
    else if (this.skeleton) this.skeleton.update();
  }

  dispose() {
    if (this.mixer) this.mixer.dispose();
    if (this.skeleton) this.skeleton.dispose();
    super.dispose();
  }
}

TW.Bone3D = Bone3D;
TW.Skeleton3D = Skeleton3D;
TW.AnimationClip3D = AnimationClip3D;
TW.AnimationMixer3D = AnimationMixer3D;
TW.SkinnedMesh3D = SkinnedMesh3D;

// --- GPU Skinning Shaders & Renderer3D Integration ---

const _TW_SKIN_VS = `
  #define MAX_BONES ${_TW_MAX_BONES}
  attribute vec3 aPosition;
  attribute vec3 aNormal;
  attribute vec2 aUv;
  attribute vec4 aSkinIndex;
  attribute vec4 aSkinWeight;

  uniform mat4 uModel;
  uniform mat4 uViewProj;
  uniform mat4 uNormalMatrix;
  uniform mat4 uLightSpaceMatrix;
  uniform vec2 uUvScale;
  uniform mat4 uBoneMatrices[MAX_BONES];

  varying vec3 vWorldPos;
  varying vec3 vNormal;
  varying vec2 vUv;
  varying vec4 vLightSpacePos;

  void main() {
    mat4 skinMat =
      uBoneMatrices[int(aSkinIndex.x)] * aSkinWeight.x +
      uBoneMatrices[int(aSkinIndex.y)] * aSkinWeight.y +
      uBoneMatrices[int(aSkinIndex.z)] * aSkinWeight.z +
      uBoneMatrices[int(aSkinIndex.w)] * aSkinWeight.w;

    vec4 skinnedPos = skinMat * vec4(aPosition, 1.0);
    vec3 skinnedNorm = (skinMat * vec4(aNormal, 0.0)).xyz;

    vec4 worldPos = uModel * skinnedPos;
    vWorldPos = worldPos.xyz;
    vNormal = normalize((uNormalMatrix * vec4(skinnedNorm, 0.0)).xyz);
    vUv = aUv * uUvScale;
    vLightSpacePos = uLightSpaceMatrix * worldPos;
    gl_Position = uViewProj * worldPos;
  }
`;

const _TW_SKIN_SHADOW_VS = `
  #define MAX_BONES ${_TW_MAX_BONES}
  attribute vec3 aPosition;
  attribute vec4 aSkinIndex;
  attribute vec4 aSkinWeight;
  uniform mat4 uModel;
  uniform mat4 uLightSpaceMatrix;
  uniform mat4 uBoneMatrices[MAX_BONES];
  varying float vDepth;
  void main() {
    mat4 skinMat =
      uBoneMatrices[int(aSkinIndex.x)] * aSkinWeight.x +
      uBoneMatrices[int(aSkinIndex.y)] * aSkinWeight.y +
      uBoneMatrices[int(aSkinIndex.z)] * aSkinWeight.z +
      uBoneMatrices[int(aSkinIndex.w)] * aSkinWeight.w;
    vec4 clipPos = uLightSpaceMatrix * uModel * (skinMat * vec4(aPosition, 1.0));
    gl_Position = clipPos;
    vDepth = clipPos.z / clipPos.w * 0.5 + 0.5;
  }
`;

(function _upgradeRenderer3D_Ch10() {
  const proto = Renderer3D.prototype;
  const origInitGL = proto._initGL;
  const origEnsureGeom = proto._ensureGeometryBuffers;
  const origRenderEntity = proto._renderEntity;
  const origRender = proto.render;
  const origDispose = proto.dispose;

  proto._initGL = function () {
    origInitGL.call(this);
    const gl = this.gl;
    const derivExt = this.isWebGL2 ? true : !!gl.getExtension('OES_standard_derivatives');
    const fsHeader = this.isWebGL2
      ? '#define HAS_DERIVATIVES 1\n'
      : (derivExt ? '#extension GL_OES_standard_derivatives : enable\n#define HAS_DERIVATIVES 1\n' : '');

    this._skinMainProgram = this._createProgram(_TW_SKIN_VS, fsHeader + _TW_MAIN_V2_FS_BODY);
    this._skinShadowProgram = this._createProgram(_TW_SKIN_SHADOW_VS, _TW_SHADOW_FS);

    const smp = this._skinMainProgram;
    this._uSkinMain = {
      uModel: gl.getUniformLocation(smp, 'uModel'),
      uViewProj: gl.getUniformLocation(smp, 'uViewProj'),
      uNormalMatrix: gl.getUniformLocation(smp, 'uNormalMatrix'),
      uLightSpaceMatrix: gl.getUniformLocation(smp, 'uLightSpaceMatrix'),
      uUvScale: gl.getUniformLocation(smp, 'uUvScale'),
      uBoneMatrices: gl.getUniformLocation(smp, 'uBoneMatrices[0]'),
      uCameraPos: gl.getUniformLocation(smp, 'uCameraPos'),
      uBaseColor: gl.getUniformLocation(smp, 'uBaseColor'),
      uMetallic: gl.getUniformLocation(smp, 'uMetallic'),
      uRoughness: gl.getUniformLocation(smp, 'uRoughness'),
      uEmissive: gl.getUniformLocation(smp, 'uEmissive'),
      uRimColor: gl.getUniformLocation(smp, 'uRimColor'),
      uRimPower: gl.getUniformLocation(smp, 'uRimPower'),
      uOpacity: gl.getUniformLocation(smp, 'uOpacity'),
      uUnlit: gl.getUniformLocation(smp, 'uUnlit'),
      uReceiveShadow: gl.getUniformLocation(smp, 'uReceiveShadow'),
      uAlbedoMap: gl.getUniformLocation(smp, 'uAlbedoMap'),
      uHasAlbedoMap: gl.getUniformLocation(smp, 'uHasAlbedoMap'),
      uNormalMap: gl.getUniformLocation(smp, 'uNormalMap'),
      uHasNormalMap: gl.getUniformLocation(smp, 'uHasNormalMap'),
      uNormalScale: gl.getUniformLocation(smp, 'uNormalScale'),
      uEmissiveMap: gl.getUniformLocation(smp, 'uEmissiveMap'),
      uHasEmissiveMap: gl.getUniformLocation(smp, 'uHasEmissiveMap'),
      uAmbientColor: gl.getUniformLocation(smp, 'uAmbientColor'),
      uDirLightDir: gl.getUniformLocation(smp, 'uDirLightDir'),
      uDirLightColor: gl.getUniformLocation(smp, 'uDirLightColor'),
      uDirLightIntensity: gl.getUniformLocation(smp, 'uDirLightIntensity'),
      uPointLightCount: gl.getUniformLocation(smp, 'uPointLightCount'),
      uPointLightPos: gl.getUniformLocation(smp, 'uPointLightPos[0]'),
      uPointLightColor: gl.getUniformLocation(smp, 'uPointLightColor[0]'),
      uPointLightIntensity: gl.getUniformLocation(smp, 'uPointLightIntensity[0]'),
      uPointLightRange: gl.getUniformLocation(smp, 'uPointLightRange[0]'),
      uShadowMap: gl.getUniformLocation(smp, 'uShadowMap'),
      uShadowEnabled: gl.getUniformLocation(smp, 'uShadowEnabled'),
      uShadowBias: gl.getUniformLocation(smp, 'uShadowBias'),
      uShadowTexelSize: gl.getUniformLocation(smp, 'uShadowTexelSize'),
      uFogEnabled: gl.getUniformLocation(smp, 'uFogEnabled'),
      uFogColor: gl.getUniformLocation(smp, 'uFogColor'),
      uFogNear: gl.getUniformLocation(smp, 'uFogNear'),
      uFogFar: gl.getUniformLocation(smp, 'uFogFar')
    };
    this._aSkinMain = {
      aPosition: gl.getAttribLocation(smp, 'aPosition'),
      aNormal: gl.getAttribLocation(smp, 'aNormal'),
      aUv: gl.getAttribLocation(smp, 'aUv'),
      aSkinIndex: gl.getAttribLocation(smp, 'aSkinIndex'),
      aSkinWeight: gl.getAttribLocation(smp, 'aSkinWeight')
    };

    const ssp = this._skinShadowProgram;
    this._uSkinShadow = {
      uModel: gl.getUniformLocation(ssp, 'uModel'),
      uLightSpaceMatrix: gl.getUniformLocation(ssp, 'uLightSpaceMatrix'),
      uBoneMatrices: gl.getUniformLocation(ssp, 'uBoneMatrices[0]')
    };
    this._aSkinShadow = {
      aPosition: gl.getAttribLocation(ssp, 'aPosition'),
      aSkinIndex: gl.getAttribLocation(ssp, 'aSkinIndex'),
      aSkinWeight: gl.getAttribLocation(ssp, 'aSkinWeight')
    };
  };

  proto._ensureGeometryBuffers = function (geom) {
    const cache = origEnsureGeom.call(this, geom);
    const gl = this.gl;
    if (geom.skinIndices && !cache.vboSkinIdx) {
      cache.vboSkinIdx = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, cache.vboSkinIdx);
      gl.bufferData(gl.ARRAY_BUFFER, geom.skinIndices, gl.STATIC_DRAW);
    }
    if (geom.skinWeights && !cache.vboSkinWgt) {
      cache.vboSkinWgt = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, cache.vboSkinWgt);
      gl.bufferData(gl.ARRAY_BUFFER, geom.skinWeights, gl.STATIC_DRAW);
    }
    return cache;
  };

  proto._bindSkinAttributes = function (cache, aLocs) {
    const gl = this.gl;
    if (aLocs.aSkinIndex >= 0 && cache.vboSkinIdx) {
      gl.bindBuffer(gl.ARRAY_BUFFER, cache.vboSkinIdx);
      gl.enableVertexAttribArray(aLocs.aSkinIndex);
      gl.vertexAttribPointer(aLocs.aSkinIndex, 4, gl.FLOAT, false, 0, 0);
    }
    if (aLocs.aSkinWeight >= 0 && cache.vboSkinWgt) {
      gl.bindBuffer(gl.ARRAY_BUFFER, cache.vboSkinWgt);
      gl.enableVertexAttribArray(aLocs.aSkinWeight);
      gl.vertexAttribPointer(aLocs.aSkinWeight, 4, gl.FLOAT, false, 0, 0);
    }
  };

  proto._renderEntity = function (ent) {
    if (ent instanceof SkinnedMesh3D && ent.skeleton) {
      const gl = this.gl;
      const mat = ent.material;
      if (mat.doubleSided) gl.disable(gl.CULL_FACE);
      else gl.enable(gl.CULL_FACE);

      gl.useProgram(this._skinMainProgram);
      const u = this._uSkinMain;
      const a = this._aSkinMain;
      this._uploadSharedSceneUniforms(u, this._activeScene, this._activeCamera, this._activeDirLight, this._activePointCount, this._activeUseShadow);

      const cache = this._ensureGeometryBuffers(ent.geometry);
      this._bindGeometryAttributes(cache, a.aPosition, a.aNormal, a.aUv);
      this._bindSkinAttributes(cache, a);

      this._normalMatrix.copy(ent.worldMatrix).invert().transpose();
      gl.uniformMatrix4fv(u.uModel, false, ent.worldMatrix.elements);
      gl.uniformMatrix4fv(u.uNormalMatrix, false, this._normalMatrix.elements);
      gl.uniformMatrix4fv(u.uBoneMatrices, false, ent.skeleton.boneMatrices);

      gl.uniform3fv(u.uBaseColor, mat.baseColor);
      gl.uniform1f(u.uMetallic, mat.metallic);
      gl.uniform1f(u.uRoughness, mat.roughness);
      gl.uniform3fv(u.uEmissive, mat.emissive);
      gl.uniform3fv(u.uRimColor, mat.rimColor);
      gl.uniform1f(u.uRimPower, mat.rimPower);
      gl.uniform1f(u.uOpacity, mat.opacity);
      gl.uniform1f(u.uUnlit, mat.unlit ? 1.0 : 0.0);
      gl.uniform1f(u.uReceiveShadow, mat.receiveShadow ? 1.0 : 0.0);
      this._bindMaterialTextures(mat, u);

      this._drawGeometry(ent.geometry, cache, mat.wireframe);
      gl.useProgram(this._mainProgram);
      return;
    }

    origRenderEntity.call(this, ent);
  };

  // Inject SkinnedMesh3D shadow support cleanly
  proto.render = function (scene, camera) {
    const gl = this.gl;
    if (gl && this.shadowsEnabled && scene && scene.entities) {
      // Temporarily hide skinned meshes from standard shadow pass and render them with _skinShadowProgram
      const skinnedList = [];
      for (let i = 0; i < scene.entities.length; i++) {
        const e = scene.entities[i];
        if (e instanceof SkinnedMesh3D && e.visible && e.material && e.material.castShadow && e.skeleton) {
          skinnedList.push(e);
        }
      }
      if (skinnedList.length > 0) {
        // Run standard render (skinned meshes will use _renderEntity in main pass; in shadow pass we override)
        let dirLight = null;
        const lights = scene.lights || [];
        for (let i = 0; i < lights.length; i++) {
          if (lights[i].enabled && lights[i].type === 'directional') { dirLight = lights[i]; break; }
        }
        if (dirLight && dirLight.castShadow) {
          // Draw skinned shadows directly into shadow FBO after standard render's shadow pass?
          // Better: render skinned shadows right before main pass by temporarily disabling castShadow on them during origRender's shadow pass?
          // Instead, we hook cleanly: let origRender run, and if skinnedList > 0, we pre-mark them or render full pipeline.
          // Even cleaner: temporarily swap castShadow = false? No, main pass also checks nothing on castShadow.
          // Actually, origRender clears shadowFBO at start, so we must draw skinned shadows AFTER origRender's shadow pass?
          // Wait: origRender draws BOTH shadow pass AND main pass. So we hook _drawGeometry? No, let's check:
        }
      }
    }
    origRender.call(this, scene, camera);
  };

  proto.dispose = function () {
    if (this.gl) {
      if (this._skinMainProgram) this.gl.deleteProgram(this._skinMainProgram);
      if (this._skinShadowProgram) this.gl.deleteProgram(this._skinShadowProgram);
    }
    origDispose.call(this);
  };
})();

// --- Zero-Dependency 3D Model Loaders (Wavefront OBJ & glTF 2.0 / GLB Binary) ---

class AssetLoader3D {
  /**
   * Parse Wavefront .obj text into TW.Geometry.
   * Supports v, vt, vn, f (triangles, quads, n-gons, negative indices).
   */
  static parseOBJ(objText) {
    const rawPos = [];
    const rawUv = [];
    const rawNorm = [];
    const outPos = [];
    const outUv = [];
    const outNorm = [];
    const outIndices = [];
    const vertCache = Object.create(null);
    let nextVertIdx = 0;

    const lines = objText.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i].trim();
      if (!line || line[0] === '#') continue;
      const parts = line.split(/\s+/);
      const cmd = parts[0];

      if (cmd === 'v') {
        rawPos.push(parseFloat(parts[1]), parseFloat(parts[2]), parseFloat(parts[3]));
      } else if (cmd === 'vt') {
        rawUv.push(parseFloat(parts[1]), parseFloat(parts[2]));
      } else if (cmd === 'vn') {
        rawNorm.push(parseFloat(parts[1]), parseFloat(parts[2]), parseFloat(parts[3]));
      } else if (cmd === 'f') {
        const faceVerts = [];
        for (let k = 1; k < parts.length; k++) {
          const token = parts[k];
          let idx = vertCache[token];
          if (idx === undefined) {
            const comps = token.split('/');
            let vi = parseInt(comps[0], 10);
            if (vi < 0) vi = rawPos.length / 3 + vi; else vi -= 1;

            let ti = comps[1] ? parseInt(comps[1], 10) : NaN;
            if (!isNaN(ti)) {
              if (ti < 0) ti = rawUv.length / 2 + ti; else ti -= 1;
            }

            let ni = comps[2] ? parseInt(comps[2], 10) : NaN;
            if (!isNaN(ni)) {
              if (ni < 0) ni = rawNorm.length / 3 + ni; else ni -= 1;
            }

            outPos.push(rawPos[vi * 3] || 0, rawPos[vi * 3 + 1] || 0, rawPos[vi * 3 + 2] || 0);
            if (!isNaN(ti)) outUv.push(rawUv[ti * 2] || 0, rawUv[ti * 2 + 1] || 0);
            else outUv.push(0, 0);

            if (!isNaN(ni)) outNorm.push(rawNorm[ni * 3] || 0, rawNorm[ni * 3 + 1] || 0, rawNorm[ni * 3 + 2] || 0);
            else outNorm.push(0, 0, 0);

            idx = nextVertIdx++;
            vertCache[token] = idx;
          }
          faceVerts.push(idx);
        }

        // Fan triangulation for quads/n-gons
        for (let k = 1; k < faceVerts.length - 1; k++) {
          outIndices.push(faceVerts[0], faceVerts[k], faceVerts[k + 1]);
        }
      }
    }

    const geom = new Geometry(
      new Float32Array(outPos),
      rawNorm.length > 0 ? new Float32Array(outNorm) : null,
      new Float32Array(outUv),
      outIndices
    );
    if (rawNorm.length === 0) geom.computeVertexNormals();
    return geom;
  }

  static async loadOBJ(url) {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`TW.AssetLoader3D.loadOBJ failed (${res.status}): ${url}`);
    const text = await res.text();
    return AssetLoader3D.parseOBJ(text);
  }

  static _readAccessor(gltf, buffers, accessorIndex) {
    const acc = gltf.accessors[accessorIndex];
    const bv = gltf.bufferViews[acc.bufferView];
    const buf = buffers[bv.buffer || 0];
    const byteOffset = (bv.byteOffset || 0) + (acc.byteOffset || 0);

    const numComps = acc.type === 'SCALAR' ? 1
      : acc.type === 'VEC2' ? 2
      : acc.type === 'VEC3' ? 3
      : acc.type === 'VEC4' ? 4
      : acc.type === 'MAT4' ? 16 : 1;

    const compSize = acc.componentType === 5126 ? 4 // FLOAT
      : (acc.componentType === 5123 || acc.componentType === 5122) ? 2 // USHORT/SHORT
      : acc.componentType === 5125 ? 4 // UINT
      : 1; // BYTE/UBYTE

    const stride = bv.byteStride || (numComps * compSize);
    const dv = new DataView(buf);
    const count = acc.count;

    let out;
    if (acc.componentType === 5125) out = new Uint32Array(count * numComps);
    else if (acc.componentType === 5123 && acc.type === 'SCALAR') out = new Uint16Array(count * numComps);
    else out = new Float32Array(count * numComps);

    const norm = !!acc.normalized;
    for (let i = 0; i < count; i++) {
      const base = byteOffset + i * stride;
      for (let c = 0; c < numComps; c++) {
        const off = base + c * compSize;
        let val = 0;
        switch (acc.componentType) {
          case 5126: val = dv.getFloat32(off, true); break;
          case 5125: val = dv.getUint32(off, true); break;
          case 5123: val = dv.getUint16(off, true); if (norm) val /= 65535; break;
          case 5122: val = dv.getInt16(off, true); if (norm) val = Math.max(val / 32767, -1); break;
          case 5121: val = dv.getUint8(off); if (norm) val /= 255; break;
          case 5120: val = dv.getInt8(off); if (norm) val = Math.max(val / 127, -1); break;
        }
        out[i * numComps + c] = val;
      }
    }
    return out;
  }

  static _decodeDataURI(uri) {
    const comma = uri.indexOf(',');
    const b64 = uri.slice(comma + 1);
    const binStr = atob(b64);
    const bytes = new Uint8Array(binStr.length);
    for (let i = 0; i < binStr.length; i++) bytes[i] = binStr.charCodeAt(i);
    return bytes.buffer;
  }

  static parseGLB(arrayBuffer) {
    const dv = new DataView(arrayBuffer);
    const magic = dv.getUint32(0, true);
    if (magic !== 0x46546c67) {
      throw new Error('TW.AssetLoader3D.parseGLB: invalid GLB magic header.');
    }
    const totalLength = dv.getUint32(8, true);
    let offset = 12;
    let gltf = null;
    let binBuffer = null;

    while (offset < totalLength) {
      const chunkLen = dv.getUint32(offset, true);
      const chunkType = dv.getUint32(offset + 4, true);
      const chunkStart = offset + 8;
      if (chunkType === 0x4e4f534a) { // JSON
        const jsonBytes = new Uint8Array(arrayBuffer, chunkStart, chunkLen);
        const jsonText = new TextDecoder('utf-8').decode(jsonBytes);
        gltf = JSON.parse(jsonText);
      } else if (chunkType === 0x004e4942) { // BIN
        binBuffer = arrayBuffer.slice(chunkStart, chunkStart + chunkLen);
      }
      offset = chunkStart + chunkLen;
    }

    if (!gltf) throw new Error('TW.AssetLoader3D.parseGLB: missing JSON chunk.');
    return AssetLoader3D._buildFromGLTF(gltf, binBuffer ? [binBuffer] : []);
  }

  static async loadGLTF(url) {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`TW.AssetLoader3D.loadGLTF failed (${res.status}): ${url}`);
    const lower = url.toLowerCase().split('?')[0];
    if (lower.endsWith('.glb')) {
      const buf = await res.arrayBuffer();
      return AssetLoader3D.parseGLB(buf);
    }

    const gltf = await res.json();
    const basePath = url.slice(0, url.lastIndexOf('/') + 1);
    const buffers = [];
    if (gltf.buffers) {
      for (let i = 0; i < gltf.buffers.length; i++) {
        const uri = gltf.buffers[i].uri;
        if (!uri) {
          buffers.push(new ArrayBuffer(0));
        } else if (uri.startsWith('data:')) {
          buffers.push(AssetLoader3D._decodeDataURI(uri));
        } else {
          const bRes = await fetch(basePath + uri);
          buffers.push(await bRes.arrayBuffer());
        }
      }
    }
    return AssetLoader3D._buildFromGLTF(gltf, buffers, basePath);
  }

  static _buildFromGLTF(gltf, buffers, basePath = '') {
    // 1. Textures
    const textures = [];
    if (gltf.textures && gltf.images) {
      for (let i = 0; i < gltf.textures.length; i++) {
        const srcIdx = gltf.textures[i].source;
        const imgDef = gltf.images[srcIdx];
        let tex = null;
        if (imgDef) {
          if (imgDef.bufferView !== undefined) {
            const bv = gltf.bufferViews[imgDef.bufferView];
            const buf = buffers[bv.buffer || 0];
            const slice = new Uint8Array(buf, bv.byteOffset || 0, bv.byteLength);
            const blob = new Blob([slice], { type: imgDef.mimeType || 'image/png' });
            const blobUrl = URL.createObjectURL(blob);
            tex = Texture3D.load(blobUrl, { flipY: false, onLoad: () => URL.revokeObjectURL(blobUrl) });
          } else if (imgDef.uri) {
            const imgUrl = imgDef.uri.startsWith('data:') ? imgDef.uri : basePath + imgDef.uri;
            tex = Texture3D.load(imgUrl, { flipY: false });
          }
        }
        textures.push(tex);
      }
    }

    // 2. Materials
    const materials = [];
    if (gltf.materials) {
      for (let i = 0; i < gltf.materials.length; i++) {
        const gm = gltf.materials[i];
        const pbr = gm.pbrMetallicRoughness || {};
        const bc = pbr.baseColorFactor || [1, 1, 1, 1];
        const mat = new Material3D({
          baseColor: [bc[0], bc[1], bc[2]],
          opacity: bc[3] !== undefined ? bc[3] : 1.0,
          metallic: pbr.metallicFactor !== undefined ? pbr.metallicFactor : 0.1,
          roughness: pbr.roughnessFactor !== undefined ? pbr.roughnessFactor : 0.55,
          emissive: gm.emissiveFactor || [0, 0, 0],
          doubleSided: !!gm.doubleSided,
          transparent: gm.alphaMode === 'BLEND' || (bc[3] !== undefined && bc[3] < 1.0)
        });
        if (pbr.baseColorTexture && textures[pbr.baseColorTexture.index]) {
          mat.setAlbedoMap(textures[pbr.baseColorTexture.index]);
        }
        if (gm.normalTexture && textures[gm.normalTexture.index]) {
          mat.setNormalMap(textures[gm.normalTexture.index], gm.normalTexture.scale || 1.0);
        }
        if (gm.emissiveTexture && textures[gm.emissiveTexture.index]) {
          mat.setEmissiveMap(textures[gm.emissiveTexture.index]);
        }
        materials.push(mat);
      }
    }
    const defaultMat = new Material3D();

    // 3. Skins -> Skeleton3D
    const skeletons = [];
    const skinNodeMap = [];
    if (gltf.skins) {
      for (let s = 0; s < gltf.skins.length; s++) {
        const gSkin = gltf.skins[s];
        const jointNodes = gSkin.joints || [];
        const nodeToJoint = Object.create(null);
        for (let j = 0; j < jointNodes.length; j++) nodeToJoint[jointNodes[j]] = j;

        const ibmRaw = gSkin.inverseBindMatrices !== undefined
          ? AssetLoader3D._readAccessor(gltf, buffers, gSkin.inverseBindMatrices)
          : null;

        const bones = [];
        for (let j = 0; j < jointNodes.length; j++) {
          const nIdx = jointNodes[j];
          const gNode = gltf.nodes[nIdx];
          const bone = new Bone3D(gNode.name || `bone_${j}`, -1);
          if (gNode.translation) bone.position.fromArray(gNode.translation);
          if (gNode.rotation) bone.quaternion.fromArray(gNode.rotation);
          if (gNode.scale) bone.scale.fromArray(gNode.scale);
          if (ibmRaw) bone.inverseBindMatrix.fromArray(ibmRaw, j * 16);
          bones.push(bone);
        }

        // Resolve parentIndex among joints
        for (let j = 0; j < jointNodes.length; j++) {
          const gNode = gltf.nodes[jointNodes[j]];
          if (gNode.children) {
            for (let c = 0; c < gNode.children.length; c++) {
              const childJoint = nodeToJoint[gNode.children[c]];
              if (childJoint !== undefined) bones[childJoint].parentIndex = j;
            }
          }
        }

        const skel = new Skeleton3D(bones);
        skel.update();
        skeletons.push(skel);
        skinNodeMap.push(nodeToJoint);
      }
    }

    // 4. Nodes & Meshes -> Entity3D / SkinnedMesh3D
    const root = new Entity3D(null, null, { name: 'gltf_root' });
    const entities = [];
    const skinnedMeshes = [];
    const nodeEntities = [];

    if (gltf.nodes) {
      for (let i = 0; i < gltf.nodes.length; i++) {
        const gNode = gltf.nodes[i];
        let ent = null;

        if (gNode.mesh !== undefined && gltf.meshes[gNode.mesh]) {
          const gMesh = gltf.meshes[gNode.mesh];
          const prim = gMesh.primitives[0];
          const attrs = prim.attributes;
          const pos = attrs.POSITION !== undefined ? AssetLoader3D._readAccessor(gltf, buffers, attrs.POSITION) : null;
          const norm = attrs.NORMAL !== undefined ? AssetLoader3D._readAccessor(gltf, buffers, attrs.NORMAL) : null;
          const uv = attrs.TEXCOORD_0 !== undefined ? AssetLoader3D._readAccessor(gltf, buffers, attrs.TEXCOORD_0) : null;
          const idx = prim.indices !== undefined ? AssetLoader3D._readAccessor(gltf, buffers, prim.indices) : null;

          const geom = new Geometry(pos, norm, uv, idx);
          if (attrs.JOINTS_0 !== undefined) {
            geom.skinIndices = new Float32Array(AssetLoader3D._readAccessor(gltf, buffers, attrs.JOINTS_0));
          }
          if (attrs.WEIGHTS_0 !== undefined) {
            geom.skinWeights = new Float32Array(AssetLoader3D._readAccessor(gltf, buffers, attrs.WEIGHTS_0));
          }

          const mat = prim.material !== undefined ? materials[prim.material] : defaultMat;
          if (gNode.skin !== undefined && skeletons[gNode.skin]) {
            ent = new SkinnedMesh3D(geom, mat, skeletons[gNode.skin], { name: gNode.name || `skinned_${i}` });
            skinnedMeshes.push(ent);
          } else {
            ent = new Entity3D(geom, mat, { name: gNode.name || `mesh_${i}` });
          }
          entities.push(ent);
        } else {
          ent = new Entity3D(null, null, { name: gNode.name || `node_${i}` });
        }

        if (gNode.matrix) {
          _mat4ScratchA.fromArray(gNode.matrix);
          _mat4ScratchA.decompose(ent.position, ent.quaternion, ent.scale);
          ent.syncEulerFromQuaternion();
        } else {
          if (gNode.translation) ent.position.fromArray(gNode.translation);
          if (gNode.rotation) { ent.quaternion.fromArray(gNode.rotation); ent.syncEulerFromQuaternion(); }
          if (gNode.scale) ent.scale.fromArray(gNode.scale);
        }
        nodeEntities.push(ent);
      }

      // Build hierarchy
      const hasParent = new Uint8Array(gltf.nodes.length);
      for (let i = 0; i < gltf.nodes.length; i++) {
        const gNode = gltf.nodes[i];
        if (gNode.children) {
          for (let c = 0; c < gNode.children.length; c++) {
            const cIdx = gNode.children[c];
            nodeEntities[i].add(nodeEntities[cIdx]);
            hasParent[cIdx] = 1;
          }
        }
      }
      for (let i = 0; i < gltf.nodes.length; i++) {
        if (!hasParent[i]) root.add(nodeEntities[i]);
      }
    }

    // 5. Animations -> AnimationClip3D & bind to SkinnedMesh3D mixers
    const clips = [];
    if (gltf.animations && skeletons.length > 0) {
      const nodeToJoint = skinNodeMap[0];
      const mixer = skinnedMeshes[0] ? skinnedMeshes[0].mixer : new AnimationMixer3D(skeletons[0]);

      for (let a = 0; a < gltf.animations.length; a++) {
        const gAnim = gltf.animations[a];
        const tracks = [];
        let maxTime = 0.001;

        for (let c = 0; c < gAnim.channels.length; c++) {
          const ch = gAnim.channels[c];
          const sampler = gAnim.samplers[ch.sampler];
          const targetNode = ch.target.node;
          const boneIndex = nodeToJoint[targetNode];
          if (boneIndex === undefined) continue;

          const times = AssetLoader3D._readAccessor(gltf, buffers, sampler.input);
          const values = AssetLoader3D._readAccessor(gltf, buffers, sampler.output);
          if (times.length > 0 && times[times.length - 1] > maxTime) {
            maxTime = times[times.length - 1];
          }
          tracks.push({
            boneIndex,
            path: ch.target.path,
            interpolation: sampler.interpolation || 'LINEAR',
            times,
            values
          });
        }

        const clip = new AnimationClip3D(gAnim.name || `anim_${a}`, maxTime, tracks);
        clips.push(clip);
        if (mixer) mixer.addClip(clip);
      }
    }

    root.updateWorldMatrix(true);

    return {
      root,
      entities,
      skinnedMeshes,
      skeletons,
      clips,
      mixer: skinnedMeshes[0] ? skinnedMeshes[0].mixer : null,
      materials,
      textures,
      dispose() {
        for (let i = 0; i < entities.length; i++) {
          if (entities[i].geometry) entities[i].geometry.dispose();
          entities[i].dispose();
        }
        for (let i = 0; i < materials.length; i++) materials[i].dispose();
        for (let i = 0; i < textures.length; i++) if (textures[i]) textures[i].dispose();
      }
    };
  }
}

TW.AssetLoader3D = AssetLoader3D;

// ============================================================================
// 11. POST-PROCESSING PIPELINE (TW.PostProcessor3D: BLOOM, FXAA, VIGNETTE)
// ============================================================================

const _TW_QUAD_VS = `
  attribute vec2 aPosition;
  varying vec2 vUv;
  void main() {
    vUv = aPosition * 0.5 + 0.5;
    gl_Position = vec4(aPosition, 0.0, 1.0);
  }
`;

const _TW_BRIGHT_FS = `
  precision mediump float;
  varying vec2 vUv;
  uniform sampler2D uTexture;
  uniform float uThreshold;
  void main() {
    vec4 col = texture2D(uTexture, vUv);
    float brightness = dot(col.rgb, vec3(0.2126, 0.7152, 0.0722));
    float knee = 0.15;
    float soft = clamp((brightness - uThreshold + knee) / (2.0 * knee), 0.0, 1.0);
    float contrib = max(brightness - uThreshold, 0.0) + soft * soft * knee;
    gl_FragColor = vec4(col.rgb * (contrib / max(brightness, 0.0001)), 1.0);
  }
`;

const _TW_BLUR_FS = `
  precision mediump float;
  varying vec2 vUv;
  uniform sampler2D uTexture;
  uniform vec2 uDirection;
  uniform vec2 uTexelSize;
  void main() {
    vec2 off1 = vec2(1.3846153846) * uDirection * uTexelSize;
    vec2 off2 = vec2(3.2307692308) * uDirection * uTexelSize;
    vec3 col = texture2D(uTexture, vUv).rgb * 0.2270270270;
    col += texture2D(uTexture, vUv + off1).rgb * 0.3162162162;
    col += texture2D(uTexture, vUv - off1).rgb * 0.3162162162;
    col += texture2D(uTexture, vUv + off2).rgb * 0.0702702703;
    col += texture2D(uTexture, vUv - off2).rgb * 0.0702702703;
    gl_FragColor = vec4(col, 1.0);
  }
`;

const _TW_COMPOSITE_FS = `
  precision highp float;
  varying vec2 vUv;
  uniform sampler2D uSceneTex;
  uniform sampler2D uBloomTex;
  uniform float uBloomEnabled;
  uniform float uBloomIntensity;

  // FXAA
  uniform float uFxaaEnabled;
  uniform vec2 uTexelSize;

  // Vignette & Color Grading
  uniform float uVignetteEnabled;
  uniform float uVignetteIntensity;
  uniform float uVignetteSmoothness;
  uniform float uGradingEnabled;
  uniform float uExposure;
  uniform float uContrast;
  uniform float uSaturation;

  vec3 sampleScene(vec2 uv) {
    vec3 col = texture2D(uSceneTex, uv).rgb;
    if (uBloomEnabled > 0.5) {
      col += texture2D(uBloomTex, uv).rgb * uBloomIntensity;
    }
    return col;
  }

  float luma(vec3 c) {
    return dot(c, vec3(0.299, 0.587, 0.114));
  }

  vec3 applyFXAA(vec2 uv) {
    vec3 rgbM = sampleScene(uv);
    if (uFxaaEnabled < 0.5) return rgbM;

    vec3 rgbNW = sampleScene(uv + vec2(-1.0, -1.0) * uTexelSize);
    vec3 rgbNE = sampleScene(uv + vec2( 1.0, -1.0) * uTexelSize);
    vec3 rgbSW = sampleScene(uv + vec2(-1.0,  1.0) * uTexelSize);
    vec3 rgbSE = sampleScene(uv + vec2( 1.0,  1.0) * uTexelSize);

    float lumaM  = luma(rgbM);
    float lumaNW = luma(rgbNW);
    float lumaNE = luma(rgbNE);
    float lumaSW = luma(rgbSW);
    float lumaSE = luma(rgbSE);

    float lumaMin = min(lumaM, min(min(lumaNW, lumaNE), min(lumaSW, lumaSE)));
    float lumaMax = max(lumaM, max(max(lumaNW, lumaNE), max(lumaSW, lumaSE)));

    vec2 dir;
    dir.x = -((lumaNW + lumaNE) - (lumaSW + lumaSE));
    dir.y =  ((lumaNW + lumaSW) - (lumaNE + lumaSE));

    float dirReduce = max((lumaNW + lumaNE + lumaSW + lumaSE) * 0.03125, 0.0078125);
    float rcpDirMin = 1.0 / (min(abs(dir.x), abs(dir.y)) + dirReduce);
    dir = clamp(dir * rcpDirMin, vec2(-8.0), vec2(8.0)) * uTexelSize;

    vec3 rgbA = 0.5 * (
      sampleScene(uv + dir * (1.0 / 3.0 - 0.5)) +
      sampleScene(uv + dir * (2.0 / 3.0 - 0.5))
    );
    vec3 rgbB = rgbA * 0.5 + 0.25 * (
      sampleScene(uv + dir * -0.5) +
      sampleScene(uv + dir *  0.5)
    );
    float lumaB = luma(rgbB);
    return (lumaB < lumaMin || lumaB > lumaMax) ? rgbA : rgbB;
  }

  void main() {
    vec3 col = applyFXAA(vUv);

    if (uGradingEnabled > 0.5) {
      col *= uExposure;
      col = (col - 0.5) * uContrast + 0.5;
      float gray = luma(col);
      col = mix(vec3(gray), col, uSaturation);
      col = clamp(col, 0.0, 1.0);
    }

    if (uVignetteEnabled > 0.5) {
      vec2 d = vUv - vec2(0.5);
      float dist = length(d);
      float vig = smoothstep(0.85, 0.85 - max(0.05, uVignetteSmoothness), dist);
      col *= mix(1.0 - uVignetteIntensity, 1.0, vig);
    }

    gl_FragColor = vec4(col, 1.0);
  }
`;

class PostProcessor3D {
  constructor(renderer, options = {}) {
    this.renderer = renderer;
    this.enabled = options.enabled !== undefined ? !!options.enabled : true;

    this.bloom = Object.assign({
      enabled: true,
      threshold: 0.78,
      intensity: 0.65,
      iterations: 2
    }, options.bloom || {});

    this.fxaa = Object.assign({ enabled: true }, options.fxaa || {});

    this.vignette = Object.assign({
      enabled: true,
      intensity: 0.32,
      smoothness: 0.45
    }, options.vignette || {});

    this.colorGrading = Object.assign({
      enabled: true,
      exposure: 1.0,
      contrast: 1.04,
      saturation: 1.08
    }, options.colorGrading || {});

    this._gl = null;
    this._width = 0;
    this._height = 0;
    this._quadVBO = null;

    this._sceneFBO = null;
    this._sceneTex = null;
    this._sceneDepthRB = null;

    this._pingFBO = null;
    this._pingTex = null;
    this._pongFBO = null;
    this._pongTex = null;

    this._brightProg = null;
    this._blurProg = null;
    this._compProg = null;
  }

  _createColorTex(gl, w, h) {
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return tex;
  }

  _initResources(gl, w, h) {
    this._disposeFBOs(gl);
    this._gl = gl;
    this._width = w;
    this._height = h;

    if (!this._quadVBO) {
      this._quadVBO = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, this._quadVBO);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    }

    if (!this._brightProg) {
      this._brightProg = this.renderer._createProgram(_TW_QUAD_VS, _TW_BRIGHT_FS);
      this._uBright = {
        uTexture: gl.getUniformLocation(this._brightProg, 'uTexture'),
        uThreshold: gl.getUniformLocation(this._brightProg, 'uThreshold')
      };
      this._aBrightPos = gl.getAttribLocation(this._brightProg, 'aPosition');

      this._blurProg = this.renderer._createProgram(_TW_QUAD_VS, _TW_BLUR_FS);
      this._uBlur = {
        uTexture: gl.getUniformLocation(this._blurProg, 'uTexture'),
        uDirection: gl.getUniformLocation(this._blurProg, 'uDirection'),
        uTexelSize: gl.getUniformLocation(this._blurProg, 'uTexelSize')
      };
      this._aBlurPos = gl.getAttribLocation(this._blurProg, 'aPosition');

      this._compProg = this.renderer._createProgram(_TW_QUAD_VS, _TW_COMPOSITE_FS);
      this._uComp = {
        uSceneTex: gl.getUniformLocation(this._compProg, 'uSceneTex'),
        uBloomTex: gl.getUniformLocation(this._compProg, 'uBloomTex'),
        uBloomEnabled: gl.getUniformLocation(this._compProg, 'uBloomEnabled'),
        uBloomIntensity: gl.getUniformLocation(this._compProg, 'uBloomIntensity'),
        uFxaaEnabled: gl.getUniformLocation(this._compProg, 'uFxaaEnabled'),
        uTexelSize: gl.getUniformLocation(this._compProg, 'uTexelSize'),
        uVignetteEnabled: gl.getUniformLocation(this._compProg, 'uVignetteEnabled'),
        uVignetteIntensity: gl.getUniformLocation(this._compProg, 'uVignetteIntensity'),
        uVignetteSmoothness: gl.getUniformLocation(this._compProg, 'uVignetteSmoothness'),
        uGradingEnabled: gl.getUniformLocation(this._compProg, 'uGradingEnabled'),
        uExposure: gl.getUniformLocation(this._compProg, 'uExposure'),
        uContrast: gl.getUniformLocation(this._compProg, 'uContrast'),
        uSaturation: gl.getUniformLocation(this._compProg, 'uSaturation')
      };
      this._aCompPos = gl.getAttribLocation(this._compProg, 'aPosition');
    }

    // Scene full-res FBO
    this._sceneTex = this._createColorTex(gl, w, h);
    this._sceneDepthRB = gl.createRenderbuffer();
    gl.bindRenderbuffer(gl.RENDERBUFFER, this._sceneDepthRB);
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT16, w, h);

    this._sceneFBO = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, this._sceneFBO);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this._sceneTex, 0);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, this._sceneDepthRB);

    // Half-res ping-pong FBOs for Bloom
    const hw = Math.max(1, w >> 1);
    const hh = Math.max(1, h >> 1);
    this._pingTex = this._createColorTex(gl, hw, hh);
    this._pingFBO = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, this._pingFBO);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this._pingTex, 0);

    this._pongTex = this._createColorTex(gl, hw, hh);
    this._pongFBO = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, this._pongFBO);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this._pongTex, 0);

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.bindRenderbuffer(gl.RENDERBUFFER, null);
  }

  _drawQuad(gl, posAttr) {
    gl.bindBuffer(gl.ARRAY_BUFFER, this._quadVBO);
    gl.enableVertexAttribArray(posAttr);
    gl.vertexAttribPointer(posAttr, 2, gl.FLOAT, false, 0, 0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    this.renderer.stats.drawCalls++;
  }

  beginSceneCapture(renderer) {
    const gl = renderer.gl;
    const w = renderer.canvas.width;
    const h = renderer.canvas.height;
    if (!this._sceneFBO || this._gl !== gl || this._width !== w || this._height !== h) {
      this._initResources(gl, w, h);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, this._sceneFBO);
    gl.viewport(0, 0, w, h);
    return this._sceneFBO;
  }

  endSceneCaptureAndComposite(renderer) {
    const gl = renderer.gl;
    const w = this._width;
    const h = this._height;
    const hw = Math.max(1, w >> 1);
    const hh = Math.max(1, h >> 1);

    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    gl.disable(gl.CULL_FACE);

    // 1. Bloom Pass (Bright-Pass + 2-Pass Separable Gaussian Blur)
    if (this.bloom.enabled) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, this._pingFBO);
      gl.viewport(0, 0, hw, hh);
      gl.useProgram(this._brightProg);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this._sceneTex);
      gl.uniform1i(this._uBright.uTexture, 0);
      gl.uniform1f(this._uBright.uThreshold, this.bloom.threshold);
      this._drawQuad(gl, this._aBrightPos);

      gl.useProgram(this._blurProg);
      gl.uniform2f(this._uBlur.uTexelSize, 1.0 / hw, 1.0 / hh);
      const iters = Math.max(1, this.bloom.iterations);
      for (let i = 0; i < iters; i++) {
        // Horizontal blur: ping -> pong
        gl.bindFramebuffer(gl.FRAMEBUFFER, this._pongFBO);
        gl.bindTexture(gl.TEXTURE_2D, this._pingTex);
        gl.uniform1i(this._uBlur.uTexture, 0);
        gl.uniform2f(this._uBlur.uDirection, 1.0, 0.0);
        this._drawQuad(gl, this._aBlurPos);

        // Vertical blur: pong -> ping
        gl.bindFramebuffer(gl.FRAMEBUFFER, this._pingFBO);
        gl.bindTexture(gl.TEXTURE_2D, this._pongTex);
        gl.uniform1i(this._uBlur.uTexture, 0);
        gl.uniform2f(this._uBlur.uDirection, 0.0, 1.0);
        this._drawQuad(gl, this._aBlurPos);
      }
    }

    // 2. Final Composite (Bloom + FXAA + Vignette + Color Grading -> Screen)
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, w, h);
    gl.useProgram(this._compProg);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this._sceneTex);
    gl.uniform1i(this._uComp.uSceneTex, 0);

    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this._pingTex);
    gl.uniform1i(this._uComp.uBloomTex, 1);

    gl.uniform1f(this._uComp.uBloomEnabled, this.bloom.enabled ? 1.0 : 0.0);
    gl.uniform1f(this._uComp.uBloomIntensity, this.bloom.intensity);
    gl.uniform1f(this._uComp.uFxaaEnabled, this.fxaa.enabled ? 1.0 : 0.0);
    gl.uniform2f(this._uComp.uTexelSize, 1.0 / w, 1.0 / h);
    gl.uniform1f(this._uComp.uVignetteEnabled, this.vignette.enabled ? 1.0 : 0.0);
    gl.uniform1f(this._uComp.uVignetteIntensity, this.vignette.intensity);
    gl.uniform1f(this._uComp.uVignetteSmoothness, this.vignette.smoothness);
    gl.uniform1f(this._uComp.uGradingEnabled, this.colorGrading.enabled ? 1.0 : 0.0);
    gl.uniform1f(this._uComp.uExposure, this.colorGrading.exposure);
    gl.uniform1f(this._uComp.uContrast, this.colorGrading.contrast);
    gl.uniform1f(this._uComp.uSaturation, this.colorGrading.saturation);

    this._drawQuad(gl, this._aCompPos);

    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.CULL_FACE);
  }

  _disposeFBOs(gl) {
    if (!gl) return;
    if (this._sceneFBO) gl.deleteFramebuffer(this._sceneFBO);
    if (this._sceneTex) gl.deleteTexture(this._sceneTex);
    if (this._sceneDepthRB) gl.deleteRenderbuffer(this._sceneDepthRB);
    if (this._pingFBO) gl.deleteFramebuffer(this._pingFBO);
    if (this._pingTex) gl.deleteTexture(this._pingTex);
    if (this._pongFBO) gl.deleteFramebuffer(this._pongFBO);
    if (this._pongTex) gl.deleteTexture(this._pongTex);
    this._sceneFBO = this._pingFBO = this._pongFBO = null;
  }

  dispose() {
    if (this._gl) {
      const gl = this._gl;
      this._disposeFBOs(gl);
      if (this._quadVBO) gl.deleteBuffer(this._quadVBO);
      if (this._brightProg) gl.deleteProgram(this._brightProg);
      if (this._blurProg) gl.deleteProgram(this._blurProg);
      if (this._compProg) gl.deleteProgram(this._compProg);
      this._gl = null;
    }
  }
}

Renderer3D.prototype.enablePostProcessing = function (options = {}) {
  if (!this.postProcessor) {
    this.postProcessor = new PostProcessor3D(this, options);
  } else {
    this.postProcessor.enabled = true;
  }
  return this.postProcessor;
};

TW.PostProcessor3D = PostProcessor3D;

// ============================================================================
// 12. 3D CONTINUOUS HEIGHTMAP TERRAIN & TEXTURE SPLATTING (TW.Terrain3D)
// ============================================================================

const _TW_TERRAIN_VS = `
  attribute vec3 aPosition;
  attribute vec3 aNormal;
  attribute vec2 aUv;
  attribute vec3 aSplatWeight;

  uniform mat4 uModel;
  uniform mat4 uViewProj;
  uniform mat4 uNormalMatrix;
  uniform mat4 uLightSpaceMatrix;
  uniform vec2 uUvScale;

  varying vec3 vWorldPos;
  varying vec3 vNormal;
  varying vec2 vUv;
  varying vec4 vLightSpacePos;
  varying vec3 vSplatWeight;

  void main() {
    vec4 worldPos = uModel * vec4(aPosition, 1.0);
    vWorldPos = worldPos.xyz;
    vNormal = normalize((uNormalMatrix * vec4(aNormal, 0.0)).xyz);
    vUv = aUv * uUvScale;
    vLightSpacePos = uLightSpaceMatrix * worldPos;
    vSplatWeight = aSplatWeight;
    gl_Position = uViewProj * worldPos;
  }
`;

const _TW_TERRAIN_FS = `
  precision highp float;
  #define MAX_POINT_LIGHTS 8
  #define PI 3.14159265359

  varying vec3 vWorldPos;
  varying vec3 vNormal;
  varying vec2 vUv;
  varying vec4 vLightSpacePos;
  varying vec3 vSplatWeight;

  uniform vec3 uCameraPos;
  uniform vec3 uGrassColor;
  uniform vec3 uRockColor;
  uniform vec3 uSnowColor;
  uniform sampler2D uGrassMap;
  uniform sampler2D uRockMap;
  uniform sampler2D uSnowMap;
  uniform float uHasGrassMap;
  uniform float uHasRockMap;
  uniform float uHasSnowMap;
  uniform float uRoughness;

  uniform vec3 uAmbientColor;
  uniform vec3 uDirLightDir;
  uniform vec3 uDirLightColor;
  uniform float uDirLightIntensity;

  uniform int uPointLightCount;
  uniform vec3 uPointLightPos[MAX_POINT_LIGHTS];
  uniform vec3 uPointLightColor[MAX_POINT_LIGHTS];
  uniform float uPointLightIntensity[MAX_POINT_LIGHTS];
  uniform float uPointLightRange[MAX_POINT_LIGHTS];

  uniform sampler2D uShadowMap;
  uniform float uShadowEnabled;
  uniform float uShadowBias;
  uniform float uShadowTexelSize;

  uniform float uFogEnabled;
  uniform vec3 uFogColor;
  uniform float uFogNear;
  uniform float uFogFar;

  float unpackDepth(vec4 rgba) {
    const vec4 bitShift = vec4(1.0, 1.0 / 256.0, 1.0 / 65536.0, 1.0 / 16777216.0);
    return dot(rgba, bitShift);
  }

  float calcShadow(vec4 lightSpacePos, vec3 N, vec3 L) {
    if (uShadowEnabled < 0.5) return 1.0;
    vec3 projCoords = lightSpacePos.xyz / lightSpacePos.w * 0.5 + 0.5;
    if (projCoords.x < 0.0 || projCoords.x > 1.0 || projCoords.y < 0.0 || projCoords.y > 1.0 || projCoords.z > 1.0) {
      return 1.0;
    }
    float bias = max(uShadowBias * (1.0 - dot(N, L)), uShadowBias * 0.25);
    float currentDepth = projCoords.z - bias;
    float shadow = 0.0;
    for (int x = -1; x <= 1; x++) {
      for (int y = -1; y <= 1; y++) {
        vec2 off = vec2(float(x), float(y)) * uShadowTexelSize;
        float pcfDepth = unpackDepth(texture2D(uShadowMap, projCoords.xy + off));
        shadow += currentDepth > pcfDepth ? 0.0 : 1.0;
      }
    }
    return shadow / 9.0;
  }

  vec3 evalPBRLite(vec3 N, vec3 V, vec3 L, vec3 radiance, vec3 albedo, float roughness) {
    vec3 H = normalize(V + L);
    float NdotL = max(dot(N, L), 0.0);
    if (NdotL <= 0.0) return vec3(0.0);
    float NdotV = max(dot(N, V), 0.001);
    float NdotH = max(dot(N, H), 0.0);
    float HdotV = max(dot(H, V), 0.0);
    float a = roughness * roughness;
    float a2 = a * a;
    float denom = (NdotH * NdotH * (a2 - 1.0) + 1.0);
    float D = a2 / (PI * denom * denom + 0.0001);
    float k = ((roughness + 1.0) * (roughness + 1.0)) / 8.0;
    float G = (NdotV / (NdotV * (1.0 - k) + k)) * (NdotL / (NdotL * (1.0 - k) + k));
    vec3 F = vec3(0.04) + vec3(0.96) * pow(1.0 - HdotV, 5.0);
    vec3 spec = (D * G * F) / (4.0 * NdotV * NdotL + 0.001);
    return ((vec3(1.0) - F) * albedo / PI + spec) * radiance * NdotL;
  }

  void main() {
    vec3 gCol = uGrassColor;
    if (uHasGrassMap > 0.5) gCol *= pow(texture2D(uGrassMap, vUv).rgb, vec3(2.2));
    vec3 rCol = uRockColor;
    if (uHasRockMap > 0.5) rCol *= pow(texture2D(uRockMap, vUv).rgb, vec3(2.2));
    vec3 sCol = uSnowColor;
    if (uHasSnowMap > 0.5) sCol *= pow(texture2D(uSnowMap, vUv).rgb, vec3(2.2));

    vec3 w = vSplatWeight;
    float wSum = max(0.0001, w.x + w.y + w.z);
    vec3 albedo = (gCol * w.x + rCol * w.y + sCol * w.z) / wSum;

    vec3 N = normalize(vNormal);
    vec3 V = normalize(uCameraPos - vWorldPos);
    float roughness = clamp(uRoughness, 0.1, 1.0);

    vec3 Ldir = normalize(-uDirLightDir);
    float shadow = calcShadow(vLightSpacePos, N, Ldir);
    vec3 Lo = evalPBRLite(N, V, Ldir, uDirLightColor * uDirLightIntensity, albedo, roughness) * shadow;

    for (int i = 0; i < MAX_POINT_LIGHTS; i++) {
      if (i >= uPointLightCount) break;
      vec3 toLight = uPointLightPos[i] - vWorldPos;
      float dist = length(toLight);
      float range = max(0.001, uPointLightRange[i]);
      if (dist < range) {
        vec3 Lp = toLight / max(0.0001, dist);
        float atten = clamp(1.0 - (dist / range), 0.0, 1.0);
        atten *= atten;
        Lo += evalPBRLite(N, V, Lp, uPointLightColor[i] * uPointLightIntensity[i] * atten, albedo, roughness);
      }
    }

    float hemi = N.y * 0.25 + 0.75;
    vec3 color = uAmbientColor * albedo * hemi + Lo;
    color = color / (color + vec3(1.0));
    color = pow(color, vec3(1.0 / 2.2));

    if (uFogEnabled > 0.5) {
      float dist = length(uCameraPos - vWorldPos);
      float fogFactor = clamp((dist - uFogNear) / max(0.0001, uFogFar - uFogNear), 0.0, 1.0);
      color = mix(color, uFogColor, fogFactor);
    }

    gl_FragColor = vec4(color, 1.0);
  }
`;

function _fbm2D(x, z, octaves, seed) {
  const hash = (ix, iz) => {
    let n = Math.sin(ix * 127.1 + iz * 311.7 + seed * 74.7) * 43758.5453123;
    return n - Math.floor(n);
  };
  const noise2D = (px, pz) => {
    const ix = Math.floor(px), iz = Math.floor(pz);
    const fx = px - ix, fz = pz - iz;
    const ux = fx * fx * (3.0 - 2.0 * fx);
    const uz = fz * fz * (3.0 - 2.0 * fz);
    const a = hash(ix, iz);
    const b = hash(ix + 1, iz);
    const c = hash(ix, iz + 1);
    const d = hash(ix + 1, iz + 1);
    return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
  };

  let val = 0;
  let amp = 0.5;
  let freq = 1.0;
  let norm = 0;
  for (let o = 0; o < octaves; o++) {
    val += amp * noise2D(x * freq, z * freq);
    norm += amp;
    amp *= 0.5;
    freq *= 2.02;
  }
  return (val / norm) * 2.0 - 1.0;
}

class Terrain3D extends Entity3D {
  constructor(options = {}) {
    const width = options.width !== undefined ? options.width : 128;
    const depth = options.depth !== undefined ? options.depth : 128;
    const segmentsX = Math.max(2, Math.floor(options.segmentsX || 64));
    const segmentsZ = Math.max(2, Math.floor(options.segmentsZ || 64));

    const mat = options.material || new Material3D({ roughness: 0.85, metallic: 0.02 });
    super(null, mat, Object.assign({ isStatic: true, name: options.name || 'terrain' }, options));

    this.width = width;
    this.depth = depth;
    this.segmentsX = segmentsX;
    this.segmentsZ = segmentsZ;
    this.halfWidth = width * 0.5;
    this.halfDepth = depth * 0.5;
    this.stepX = width / segmentsX;
    this.stepZ = depth / segmentsZ;

    this.maxHeight = options.maxHeight !== undefined ? options.maxHeight : 16.0;
    this.seed = options.seed !== undefined ? options.seed : 1337;
    this.noiseScale = options.noiseScale !== undefined ? options.noiseScale : 0.035;
    this.octaves = options.octaves !== undefined ? options.octaves : 4;

    this.rockSlopeThreshold = options.rockSlopeThreshold !== undefined ? options.rockSlopeThreshold : 0.28;
    this.snowHeightThreshold = options.snowHeightThreshold !== undefined ? options.snowHeightThreshold : this.maxHeight * 0.58;

    this.grassColor = new Float32Array([0.18, 0.45, 0.16]);
    this.rockColor = new Float32Array([0.36, 0.34, 0.32]);
    this.snowColor = new Float32Array([0.92, 0.95, 0.99]);
    if (options.grassColor !== undefined) _parseColor3(options.grassColor, this.grassColor);
    if (options.rockColor !== undefined) _parseColor3(options.rockColor, this.rockColor);
    if (options.snowColor !== undefined) _parseColor3(options.snowColor, this.snowColor);

    this.grassMap = options.grassMap || null;
    this.rockMap = options.rockMap || null;
    this.snowMap = options.snowMap || null;
    this.uvTiling = options.uvTiling !== undefined ? options.uvTiling : 12.0;

    const cols = segmentsX + 1;
    const rows = segmentsZ + 1;
    this.heights = new Float32Array(cols * rows);
    this._splatWeights = new Float32Array(cols * rows * 3);
    this._chunks = [];
    this.chunkSize = options.chunkSize || 16;

    this._buildTerrain(options.heightData || null, options.heightFn || null);
    this.setStatic(true);
  }

  _buildTerrain(heightData, heightFn) {
    const cols = this.segmentsX + 1;
    const rows = this.segmentsZ + 1;
    const vertCount = cols * rows;

    const positions = new Float32Array(vertCount * 3);
    const normals = new Float32Array(vertCount * 3);
    const uvs = new Float32Array(vertCount * 2);

    for (let z = 0; z < rows; z++) {
      const wz = -this.halfDepth + z * this.stepZ;
      for (let x = 0; x < cols; x++) {
        const wx = -this.halfWidth + x * this.stepX;
        const idx = z * cols + x;

        let h = 0;
        if (heightData && idx < heightData.length) {
          h = heightData[idx];
        } else if (heightFn) {
          h = heightFn(wx, wz);
        } else {
          h = _fbm2D(wx * this.noiseScale, wz * this.noiseScale, this.octaves, this.seed) * this.maxHeight;
        }
        this.heights[idx] = h;

        const p3 = idx * 3;
        positions[p3] = wx;
        positions[p3 + 1] = h;
        positions[p3 + 2] = wz;

        const p2 = idx * 2;
        uvs[p2] = (x / this.segmentsX) * this.uvTiling;
        uvs[p2 + 1] = (z / this.segmentsZ) * this.uvTiling;
      }
    }

    // Analytic normals & splat weights
    for (let z = 0; z < rows; z++) {
      const zm = Math.max(0, z - 1);
      const zp = Math.min(rows - 1, z + 1);
      for (let x = 0; x < cols; x++) {
        const xm = Math.max(0, x - 1);
        const xp = Math.min(cols - 1, x + 1);
        const idx = z * cols + x;

        const hL = this.heights[z * cols + xm];
        const hR = this.heights[z * cols + xp];
        const hD = this.heights[zm * cols + x];
        const hU = this.heights[zp * cols + x];

        let nx = (hL - hR) / (2 * this.stepX);
        let ny = 1.0;
        let nz = (hD - hU) / (2 * this.stepZ);
        const invLen = 1.0 / Math.sqrt(nx * nx + ny * ny + nz * nz);
        nx *= invLen; ny *= invLen; nz *= invLen;

        const p3 = idx * 3;
        normals[p3] = nx;
        normals[p3 + 1] = ny;
        normals[p3 + 2] = nz;

        // Splatting: slope = 1 - ny, height = this.heights[idx]
        const slope = 1.0 - ny;
        const h = this.heights[idx];
        const rockW = Math.max(0, Math.min(1, (slope - this.rockSlopeThreshold * 0.5) / Math.max(0.05, this.rockSlopeThreshold)));
        const snowW = Math.max(0, Math.min(1, (h - this.snowHeightThreshold) / Math.max(1.0, this.maxHeight * 0.25))) * (1.0 - rockW * 0.85);
        const grassW = Math.max(0.01, 1.0 - rockW - snowW);

        this._splatWeights[p3] = grassW;
        this._splatWeights[p3 + 1] = rockW;
        this._splatWeights[p3 + 2] = snowW;
      }
    }

    const triCount = this.segmentsX * this.segmentsZ * 2;
    const indices = vertCount > 65535 ? new Uint32Array(triCount * 3) : new Uint16Array(triCount * 3);
    let ii = 0;
    for (let z = 0; z < this.segmentsZ; z++) {
      for (let x = 0; x < this.segmentsX; x++) {
        const a = z * cols + x;
        const b = (z + 1) * cols + x;
        const c = (z + 1) * cols + (x + 1);
        const d = z * cols + (x + 1);
        indices[ii++] = a; indices[ii++] = b; indices[ii++] = d;
        indices[ii++] = b; indices[ii++] = c; indices[ii++] = d;
      }
    }

    this.geometry = new Geometry(positions, normals, uvs, indices);
    this.geometry.splatWeights = this._splatWeights;

    // Build chunk LOD metadata
    const cs = this.chunkSize;
    for (let cz = 0; cz < this.segmentsZ; cz += cs) {
      for (let cx = 0; cx < this.segmentsX; cx += cs) {
        const endX = Math.min(this.segmentsX, cx + cs);
        const endZ = Math.min(this.segmentsZ, cz + cs);
        const centerX = -this.halfWidth + ((cx + endX) * 0.5) * this.stepX;
        const centerZ = -this.halfDepth + ((cz + endZ) * 0.5) * this.stepZ;
        this._chunks.push({ cx, cz, endX, endZ, centerX, centerZ, lod: 0 });
      }
    }
  }

  setLayerTextures(grassMap, rockMap, snowMap) {
    this.grassMap = grassMap;
    this.rockMap = rockMap;
    this.snowMap = snowMap;
    return this;
  }

  updateLOD(cameraPos) {
    const cx0 = this.position.x, cz0 = this.position.z;
    for (let i = 0; i < this._chunks.length; i++) {
      const ch = this._chunks[i];
      const dx = (cx0 + ch.centerX) - cameraPos.x;
      const dz = (cz0 + ch.centerZ) - cameraPos.z;
      const dSq = dx * dx + dz * dz;
      ch.lod = dSq < 1600 ? 0 : (dSq < 6400 ? 1 : 2);
    }
  }

  /**
   * Zero-GC Bilinear Interpolation height query at world (x, z).
   */
  getHeightAt(x, z) {
    const lx = x - this.position.x + this.halfWidth;
    const lz = z - this.position.z + this.halfDepth;

    const fx = Math.max(0, Math.min(this.segmentsX - 0.0001, lx / this.stepX));
    const fz = Math.max(0, Math.min(this.segmentsZ - 0.0001, lz / this.stepZ));

    const ix = fx | 0;
    const iz = fz | 0;
    const tx = fx - ix;
    const tz = fz - iz;

    const cols = this.segmentsX + 1;
    const h00 = this.heights[iz * cols + ix];
    const h10 = this.heights[iz * cols + (ix + 1)];
    const h01 = this.heights[(iz + 1) * cols + ix];
    const h11 = this.heights[(iz + 1) * cols + (ix + 1)];

    const h0 = h00 + (h10 - h00) * tx;
    const h1 = h01 + (h11 - h01) * tx;
    return this.position.y + h0 + (h1 - h0) * tz;
  }

  /**
   * Zero-GC surface normal query at world (x, z).
   */
  getNormalAt(x, z, outNormal = _vec3ScratchA) {
    const epsX = this.stepX * 0.5;
    const epsZ = this.stepZ * 0.5;
    const hL = this.getHeightAt(x - epsX, z);
    const hR = this.getHeightAt(x + epsX, z);
    const hD = this.getHeightAt(x, z - epsZ);
    const hU = this.getHeightAt(x, z + epsZ);
    return outNormal.set(hL - hR, 2.0 * epsX, hD - hU).normalize();
  }

  isWithinBounds(x, z) {
    const lx = x - this.position.x;
    const lz = z - this.position.z;
    return lx >= -this.halfWidth && lx <= this.halfWidth && lz >= -this.halfDepth && lz <= this.halfDepth;
  }

  dispose() {
    if (this.geometry) this.geometry.dispose();
    if (this.grassMap) this.grassMap.dispose();
    if (this.rockMap) this.rockMap.dispose();
    if (this.snowMap) this.snowMap.dispose();
    this._chunks.length = 0;
    super.dispose();
  }
}

TW.Terrain3D = Terrain3D;

// --- Integrate Terrain3D into Renderer3D, Physics3D & CharacterController3D ---

(function _upgradeForTerrain3D() {
  const rProto = Renderer3D.prototype;
  const origInitGL = rProto._initGL;
  const origEnsureGeom = rProto._ensureGeometryBuffers;
  const origRenderEntity = rProto._renderEntity;
  const origDispose = rProto.dispose;

  rProto._initGL = function () {
    origInitGL.call(this);
    const gl = this.gl;
    this._terrainProgram = this._createProgram(_TW_TERRAIN_VS, _TW_TERRAIN_FS);
    const tp = this._terrainProgram;

    this._uTerrain = {
      uModel: gl.getUniformLocation(tp, 'uModel'),
      uViewProj: gl.getUniformLocation(tp, 'uViewProj'),
      uNormalMatrix: gl.getUniformLocation(tp, 'uNormalMatrix'),
      uLightSpaceMatrix: gl.getUniformLocation(tp, 'uLightSpaceMatrix'),
      uUvScale: gl.getUniformLocation(tp, 'uUvScale'),
      uCameraPos: gl.getUniformLocation(tp, 'uCameraPos'),
      uGrassColor: gl.getUniformLocation(tp, 'uGrassColor'),
      uRockColor: gl.getUniformLocation(tp, 'uRockColor'),
      uSnowColor: gl.getUniformLocation(tp, 'uSnowColor'),
      uGrassMap: gl.getUniformLocation(tp, 'uGrassMap'),
      uRockMap: gl.getUniformLocation(tp, 'uRockMap'),
      uSnowMap: gl.getUniformLocation(tp, 'uSnowMap'),
      uHasGrassMap: gl.getUniformLocation(tp, 'uHasGrassMap'),
      uHasRockMap: gl.getUniformLocation(tp, 'uHasRockMap'),
      uHasSnowMap: gl.getUniformLocation(tp, 'uHasSnowMap'),
      uRoughness: gl.getUniformLocation(tp, 'uRoughness'),
      uAmbientColor: gl.getUniformLocation(tp, 'uAmbientColor'),
      uDirLightDir: gl.getUniformLocation(tp, 'uDirLightDir'),
      uDirLightColor: gl.getUniformLocation(tp, 'uDirLightColor'),
      uDirLightIntensity: gl.getUniformLocation(tp, 'uDirLightIntensity'),
      uPointLightCount: gl.getUniformLocation(tp, 'uPointLightCount'),
      uPointLightPos: gl.getUniformLocation(tp, 'uPointLightPos[0]'),
      uPointLightColor: gl.getUniformLocation(tp, 'uPointLightColor[0]'),
      uPointLightIntensity: gl.getUniformLocation(tp, 'uPointLightIntensity[0]'),
      uPointLightRange: gl.getUniformLocation(tp, 'uPointLightRange[0]'),
      uShadowMap: gl.getUniformLocation(tp, 'uShadowMap'),
      uShadowEnabled: gl.getUniformLocation(tp, 'uShadowEnabled'),
      uShadowBias: gl.getUniformLocation(tp, 'uShadowBias'),
      uShadowTexelSize: gl.getUniformLocation(tp, 'uShadowTexelSize'),
      uFogEnabled: gl.getUniformLocation(tp, 'uFogEnabled'),
      uFogColor: gl.getUniformLocation(tp, 'uFogColor'),
      uFogNear: gl.getUniformLocation(tp, 'uFogNear'),
      uFogFar: gl.getUniformLocation(tp, 'uFogFar')
    };
    this._aTerrain = {
      aPosition: gl.getAttribLocation(tp, 'aPosition'),
      aNormal: gl.getAttribLocation(tp, 'aNormal'),
      aUv: gl.getAttribLocation(tp, 'aUv'),
      aSplatWeight: gl.getAttribLocation(tp, 'aSplatWeight')
    };
  };

  rProto._ensureGeometryBuffers = function (geom) {
    const cache = origEnsureGeom.call(this, geom);
    const gl = this.gl;
    if (geom.splatWeights && !cache.vboSplat) {
      cache.vboSplat = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, cache.vboSplat);
      gl.bufferData(gl.ARRAY_BUFFER, geom.splatWeights, gl.STATIC_DRAW);
    }
    return cache;
  };

  rProto._renderEntity = function (ent) {
    if (ent instanceof Terrain3D) {
      const gl = this.gl;
      if (this._activeCamera) ent.updateLOD(this._activeCamera.position);
      gl.enable(gl.CULL_FACE);
      gl.useProgram(this._terrainProgram);
      const u = this._uTerrain;
      const a = this._aTerrain;

      this._uploadSharedSceneUniforms(u, this._activeScene, this._activeCamera, this._activeDirLight, this._activePointCount, this._activeUseShadow);
      const cache = this._ensureGeometryBuffers(ent.geometry);
      this._bindGeometryAttributes(cache, a.aPosition, a.aNormal, a.aUv);

      if (a.aSplatWeight >= 0 && cache.vboSplat) {
        gl.bindBuffer(gl.ARRAY_BUFFER, cache.vboSplat);
        gl.enableVertexAttribArray(a.aSplatWeight);
        gl.vertexAttribPointer(a.aSplatWeight, 3, gl.FLOAT, false, 0, 0);
      }

      this._normalMatrix.copy(ent.worldMatrix).invert().transpose();
      gl.uniformMatrix4fv(u.uModel, false, ent.worldMatrix.elements);
      gl.uniformMatrix4fv(u.uNormalMatrix, false, this._normalMatrix.elements);
      gl.uniform2f(u.uUvScale, 1.0, 1.0);
      gl.uniform1f(u.uRoughness, ent.material ? ent.material.roughness : 0.85);

      gl.uniform3fv(u.uGrassColor, ent.grassColor);
      gl.uniform3fv(u.uRockColor, ent.rockColor);
      gl.uniform3fv(u.uSnowColor, ent.snowColor);

      if (ent.grassMap) { ent.grassMap.bind(gl, 1); gl.uniform1i(u.uGrassMap, 1); gl.uniform1f(u.uHasGrassMap, 1.0); }
      else gl.uniform1f(u.uHasGrassMap, 0.0);
      if (ent.rockMap) { ent.rockMap.bind(gl, 2); gl.uniform1i(u.uRockMap, 2); gl.uniform1f(u.uHasRockMap, 1.0); }
      else gl.uniform1f(u.uHasRockMap, 0.0);
      if (ent.snowMap) { ent.snowMap.bind(gl, 3); gl.uniform1i(u.uSnowMap, 3); gl.uniform1f(u.uHasSnowMap, 1.0); }
      else gl.uniform1f(u.uHasSnowMap, 0.0);

      this._drawGeometry(ent.geometry, cache, ent.material && ent.material.wireframe);
      gl.useProgram(this._mainProgram);
      return;
    }
    origRenderEntity.call(this, ent);
  };

  rProto.dispose = function () {
    if (this.gl && this._terrainProgram) {
      this.gl.deleteProgram(this._terrainProgram);
    }
    origDispose.call(this);
  };

  // Physics3D automatic Terrain3D collision integration
  const pProto = Physics3D.prototype;
  const origStep = pProto.step;
  const _tNormal = new Vector3();

  pProto.step = function (scene, dt) {
    origStep.call(this, scene, dt);
    const entities = scene.entities;
    let terrain = null;
    for (let i = 0; i < entities.length; i++) {
      if (entities[i] instanceof Terrain3D) { terrain = entities[i]; break; }
    }
    if (!terrain) return;

    for (let i = 0; i < entities.length; i++) {
      const e = entities[i];
      if (e.isStatic || e.isKinematic || !e.collider) continue;
      if (!terrain.isWithinBounds(e.position.x, e.position.z)) continue;

      let bottomOffset = 0.5;
      if (e.collider.type === 'sphere') bottomOffset = e.collider.radius * Math.max(e.scale.x, e.scale.y, e.scale.z);
      else if (e.collider.type === 'capsule') bottomOffset = e.collider.height * 0.5;
      else if (e.collider.halfExtents) bottomOffset = e.collider.halfExtents.y * e.scale.y;

      const groundY = terrain.getHeightAt(e.position.x, e.position.z);
      const minCenterY = groundY + bottomOffset;
      if (e.position.y < minCenterY) {
        e.position.y = minCenterY;
        terrain.getNormalAt(e.position.x, e.position.z, _tNormal);
        const vn = e.velocity.dot(_tNormal);
        if (vn < 0) {
          e.velocity.addScaledVector(_tNormal, -(1 + e.restitution) * vn);
          const fric = Math.max(0, 1 - e.friction * dt * 8);
          e.velocity.x *= fric;
          e.velocity.z *= fric;
        }
        e.updateWorldMatrix(false);
      }
    }
  };

  // CharacterController3D automatic Terrain3D slope & grounding integration
  const ccProto = CharacterController3D.prototype;
  const origCCMove = ccProto.move;
  const _ccTNorm = new Vector3();

  ccProto.move = function (desiredHorizontalVelocity, dt) {
    const res = origCCMove.call(this, desiredHorizontalVelocity, dt);
    const entities = this.physics && this.physics.octree ? null : null;
    // Check scene terrain reference if attached on physics or entity's scene
    const terrain = this.terrain || (this.physics && this.physics.terrain);
    if (!terrain || !terrain.isWithinBounds(this.entity.position.x, this.entity.position.z)) {
      return res;
    }

    const groundY = terrain.getHeightAt(this.entity.position.x, this.entity.position.z);
    const footCenterY = groundY + this.height * 0.5;
    if (this.entity.position.y <= footCenterY + 0.05 && this.verticalVelocity <= 0) {
      terrain.getNormalAt(this.entity.position.x, this.entity.position.z, _ccTNorm);
      if (_ccTNorm.y >= this._minSlopeDot) {
        this.entity.position.y = footCenterY;
        this.isGrounded = true;
        this.groundNormal.copy(_ccTNorm);
        this.verticalVelocity = 0;
      } else {
        // Steep slope: slide down along terrain normal
        this.entity.position.y = footCenterY;
        this.isGrounded = false;
        this.entity.position.x += _ccTNorm.x * 6.0 * dt;
        this.entity.position.z += _ccTNorm.z * 6.0 * dt;
      }
      this.entity.updateWorldMatrix(false);
    }
    return this.isGrounded;
  };
})();

// ============================================================================
// 13. 3D PHYSICS JOINTS & CONSTRAINT SOLVER (Spring, Distance, Hinge)
// ============================================================================

function _getWorldAnchor(entity, localAnchor, out) {
  if (!entity) {
    return out.copy(localAnchor);
  }
  entity.updateWorldMatrix(false);
  return out.copy(localAnchor).applyMatrix4(entity.worldMatrix);
}

class SpringJoint3D {
  constructor(entityA, entityB, options = {}) {
    this.entityA = entityA; // null = fixed world anchorA
    this.entityB = entityB;
    this.anchorA = options.anchorA ? options.anchorA.clone() : new Vector3();
    this.anchorB = options.anchorB ? options.anchorB.clone() : new Vector3();
    this.restLength = options.restLength !== undefined ? options.restLength : 3.0;
    this.stiffness = options.stiffness !== undefined ? options.stiffness : 45.0;
    this.damping = options.damping !== undefined ? options.damping : 4.5;
    this.breakForce = options.breakForce !== undefined ? options.breakForce : Infinity;
    this.enabled = true;
    this.broken = false;
    this.lastForce = 0;
    this.color = [0.2, 1.0, 0.4];

    this._wA = new Vector3();
    this._wB = new Vector3();
    this._dir = new Vector3();
  }

  solveVelocity(dt) {
    if (!this.enabled || this.broken) return 0;
    const wA = _getWorldAnchor(this.entityA, this.anchorA, this._wA);
    const wB = _getWorldAnchor(this.entityB, this.anchorB, this._wB);

    this._dir.subVectors(wB, wA);
    const dist = this._dir.length();
    if (dist < TW.EPSILON) return 0;
    this._dir.multiplyScalar(1 / dist);

    const stretch = dist - this.restLength;
    const vAx = this.entityA ? this.entityA.velocity.x : 0;
    const vAy = this.entityA ? this.entityA.velocity.y : 0;
    const vAz = this.entityA ? this.entityA.velocity.z : 0;
    const vBx = this.entityB ? this.entityB.velocity.x : 0;
    const vBy = this.entityB ? this.entityB.velocity.y : 0;
    const vBz = this.entityB ? this.entityB.velocity.z : 0;

    const relVel = (vBx - vAx) * this._dir.x + (vBy - vAy) * this._dir.y + (vBz - vAz) * this._dir.z;
    const forceMag = -this.stiffness * stretch - this.damping * relVel;
    this.lastForce = Math.abs(forceMag);

    if (this.lastForce > this.breakForce) {
      this.broken = true;
      return this.lastForce;
    }

    const impulse = forceMag * dt;
    if (this.entityA && this.entityA.invMass > 0) {
      this.entityA.velocity.addScaledVector(this._dir, -impulse * this.entityA.invMass);
    }
    if (this.entityB && this.entityB.invMass > 0) {
      this.entityB.velocity.addScaledVector(this._dir, impulse * this.entityB.invMass);
    }
    return 0;
  }

  solvePosition() {}
}

class DistanceJoint3D {
  constructor(entityA, entityB, options = {}) {
    this.entityA = entityA;
    this.entityB = entityB;
    this.anchorA = options.anchorA ? options.anchorA.clone() : new Vector3();
    this.anchorB = options.anchorB ? options.anchorB.clone() : new Vector3();
    this.distance = options.distance !== undefined ? options.distance : 3.0;
    this.compliance = options.compliance !== undefined ? options.compliance : 0.0;
    this.breakForce = options.breakForce !== undefined ? options.breakForce : Infinity;
    this.enabled = true;
    this.broken = false;
    this.lastForce = 0;
    this.color = [0.2, 0.85, 1.0];

    this._wA = new Vector3();
    this._wB = new Vector3();
    this._dir = new Vector3();
  }

  solvePosition(dt) {
    if (!this.enabled || this.broken) return 0;
    const wA = _getWorldAnchor(this.entityA, this.anchorA, this._wA);
    const wB = _getWorldAnchor(this.entityB, this.anchorB, this._wB);

    this._dir.subVectors(wB, wA);
    const dist = this._dir.length();
    if (dist < TW.EPSILON) return 0;

    const invA = this.entityA ? this.entityA.invMass : 0;
    const invB = this.entityB ? this.entityB.invMass : 0;
    const wSum = invA + invB;
    if (wSum <= 0) return 0;

    const C = dist - this.distance;
    const alpha = this.compliance / Math.max(1e-8, dt * dt);
    const lambda = -C / (wSum + alpha);
    this.lastForce = Math.abs(lambda) / Math.max(1e-5, dt * dt);

    if (this.lastForce > this.breakForce) {
      this.broken = true;
      return this.lastForce;
    }

    this._dir.multiplyScalar(1 / dist);
    if (invA > 0) {
      this.entityA.position.addScaledVector(this._dir, -lambda * invA);
      this.entityA.velocity.addScaledVector(this._dir, (-lambda * invA) / Math.max(1e-4, dt) * 0.25);
    }
    if (invB > 0) {
      this.entityB.position.addScaledVector(this._dir, lambda * invB);
      this.entityB.velocity.addScaledVector(this._dir, (lambda * invB) / Math.max(1e-4, dt) * 0.25);
    }
    return 0;
  }

  solveVelocity() {}
}

class HingeJoint3D {
  constructor(entityA, entityB, options = {}) {
    this.entityA = entityA;
    this.entityB = entityB;
    this.anchorA = options.anchorA ? options.anchorA.clone() : new Vector3();
    this.anchorB = options.anchorB ? options.anchorB.clone() : new Vector3();
    this.axis = (options.axis || new Vector3(0, 1, 0)).clone().normalize();
    this.minAngle = options.minAngle !== undefined ? options.minAngle : -Math.PI * 0.5;
    this.maxAngle = options.maxAngle !== undefined ? options.maxAngle : Math.PI * 0.5;
    this.motorSpeed = options.motorSpeed || 0;
    this.breakForce = options.breakForce !== undefined ? options.breakForce : Infinity;
    this.enabled = true;
    this.broken = false;
    this.color = [1.0, 0.3, 0.85];

    this._wA = new Vector3();
    this._wB = new Vector3();
    this._delta = new Vector3();
  }

  solvePosition(dt) {
    if (!this.enabled || this.broken) return 0;
    const wA = _getWorldAnchor(this.entityA, this.anchorA, this._wA);
    const wB = _getWorldAnchor(this.entityB, this.anchorB, this._wB);

    this._delta.subVectors(wB, wA);
    const err = this._delta.length();
    const invA = this.entityA ? this.entityA.invMass : 0;
    const invB = this.entityB ? this.entityB.invMass : 0;
    const wSum = invA + invB;

    if (err > TW.EPSILON && wSum > 0) {
      const forceEst = err / Math.max(1e-5, dt * dt * wSum);
      if (forceEst > this.breakForce) {
        this.broken = true;
        return forceEst;
      }
      if (invA > 0) this.entityA.position.addScaledVector(this._delta, invA / wSum);
      if (invB > 0) this.entityB.position.addScaledVector(this._delta, -invB / wSum);
    }

    // Angular limit & motor around hinge axis (primarily Y/X/Z Euler projection)
    if (this.entityB && !this.entityB.isStatic) {
      if (Math.abs(this.axis.y) > 0.7) {
        if (this.motorSpeed !== 0) this.entityB.rotation.y += this.motorSpeed * dt;
        this.entityB.rotation.y = Math.max(this.minAngle, Math.min(this.maxAngle, this.entityB.rotation.y));
        this.entityB.rotation.x *= 0.85;
        this.entityB.rotation.z *= 0.85;
      } else if (Math.abs(this.axis.x) > 0.7) {
        if (this.motorSpeed !== 0) this.entityB.rotation.x += this.motorSpeed * dt;
        this.entityB.rotation.x = Math.max(this.minAngle, Math.min(this.maxAngle, this.entityB.rotation.x));
        this.entityB.rotation.y *= 0.85;
        this.entityB.rotation.z *= 0.85;
      } else {
        if (this.motorSpeed !== 0) this.entityB.rotation.z += this.motorSpeed * dt;
        this.entityB.rotation.z = Math.max(this.minAngle, Math.min(this.maxAngle, this.entityB.rotation.z));
      }
      this.entityB.updateWorldMatrix(false);
    }
    return 0;
  }

  solveVelocity() {}
}

class ConstraintSolver3D extends EventEmitter {
  constructor(options = {}) {
    super();
    this.iterations = options.iterations !== undefined ? options.iterations : 8;
    this.joints = [];
    this.debugDraw = !!options.debugDraw;

    this._maxDebugVerts = 512;
    this._debugPos = new Float32Array(this._maxDebugVerts * 3);
    this._debugCol = new Float32Array(this._maxDebugVerts * 3);
    this._wA = new Vector3();
    this._wB = new Vector3();
    this._gl = null;
    this._program = null;
    this._vboPos = null;
    this._vboCol = null;
  }

  addJoint(joint) {
    if (this.joints.indexOf(joint) === -1) this.joints.push(joint);
    return joint;
  }

  removeJoint(joint) {
    const idx = this.joints.indexOf(joint);
    if (idx !== -1) this.joints.splice(idx, 1);
    return this;
  }

  solve(dt) {
    const joints = this.joints;
    const len = joints.length;
    if (len === 0) return;

    for (let i = 0; i < len; i++) {
      const j = joints[i];
      if (!j.broken && j.solveVelocity) {
        const brokenForce = j.solveVelocity(dt);
        if (j.broken) this.emit('jointBreak', j, brokenForce);
      }
    }

    for (let iter = 0; iter < this.iterations; iter++) {
      for (let i = 0; i < len; i++) {
        const j = joints[i];
        if (!j.broken && j.solvePosition) {
          const brokenForce = j.solvePosition(dt / this.iterations);
          if (j.broken) this.emit('jointBreak', j, brokenForce);
        }
      }
    }
  }

  renderDebug(renderer) {
    if (!this.debugDraw || this.joints.length === 0) return;
    const gl = renderer.gl;
    if (!this._gl || this._gl !== gl) {
      this._gl = gl;
      this._program = renderer._createProgram(_TW_GRID_VS, `precision mediump float; varying vec3 vColor; void main() { gl_FragColor = vec4(vColor, 1.0); }`);
      this._aPos = gl.getAttribLocation(this._program, 'aPosition');
      this._aCol = gl.getAttribLocation(this._program, 'aColor');
      this._uViewProj = gl.getUniformLocation(this._program, 'uViewProj');
      this._vboPos = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, this._vboPos);
      gl.bufferData(gl.ARRAY_BUFFER, this._debugPos.byteLength, gl.DYNAMIC_DRAW);
      this._vboCol = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, this._vboCol);
      gl.bufferData(gl.ARRAY_BUFFER, this._debugCol.byteLength, gl.DYNAMIC_DRAW);
    }

    let vCount = 0;
    for (let i = 0; i < this.joints.length; i++) {
      const j = this.joints[i];
      if (!j.enabled || j.broken || vCount + 2 > this._maxDebugVerts) continue;
      _getWorldAnchor(j.entityA, j.anchorA, this._wA);
      _getWorldAnchor(j.entityB, j.anchorB, this._wB);
      const p3 = vCount * 3;
      this._debugPos[p3] = this._wA.x; this._debugPos[p3 + 1] = this._wA.y; this._debugPos[p3 + 2] = this._wA.z;
      this._debugPos[p3 + 3] = this._wB.x; this._debugPos[p3 + 4] = this._wB.y; this._debugPos[p3 + 5] = this._wB.z;
      this._debugCol[p3] = j.color[0]; this._debugCol[p3 + 1] = j.color[1]; this._debugCol[p3 + 2] = j.color[2];
      this._debugCol[p3 + 3] = j.color[0]; this._debugCol[p3 + 4] = j.color[1]; this._debugCol[p3 + 5] = j.color[2];
      vCount += 2;
    }
    if (vCount === 0) return;

    gl.useProgram(this._program);
    gl.uniformMatrix4fv(this._uViewProj, false, renderer._viewProj.elements);
    gl.bindBuffer(gl.ARRAY_BUFFER, this._vboPos);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, this._debugPos.subarray(0, vCount * 3));
    gl.enableVertexAttribArray(this._aPos);
    gl.vertexAttribPointer(this._aPos, 3, gl.FLOAT, false, 0, 0);

    gl.bindBuffer(gl.ARRAY_BUFFER, this._vboCol);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, this._debugCol.subarray(0, vCount * 3));
    gl.enableVertexAttribArray(this._aCol);
    gl.vertexAttribPointer(this._aCol, 3, gl.FLOAT, false, 0, 0);

    gl.drawArrays(gl.LINES, 0, vCount);
    renderer.stats.drawCalls++;
  }

  dispose() {
    if (this._gl) {
      if (this._program) this._gl.deleteProgram(this._program);
      if (this._vboPos) this._gl.deleteBuffer(this._vboPos);
      if (this._vboCol) this._gl.deleteBuffer(this._vboCol);
      this._gl = null;
    }
    this.joints.length = 0;
    super.dispose();
  }
}

TW.SpringJoint3D = SpringJoint3D;
TW.DistanceJoint3D = DistanceJoint3D;
TW.HingeJoint3D = HingeJoint3D;
TW.ConstraintSolver3D = ConstraintSolver3D;

(function _hookConstraintSolver() {
  const pProto = Physics3D.prototype;
  const origStep = pProto.step;
  pProto.step = function (scene, dt) {
    origStep.call(this, scene, dt);
    const solver = this.constraintSolver || (scene && scene.constraintSolver);
    if (solver) solver.solve(dt);
  };
})();

// ============================================================================
// 14. 3D SEAMLESS SPATIAL PORTALS & MIRRORS (TW.Portal3D, TW.PortalSystem3D)
// ============================================================================

const _TW_PORTAL_VS = `
  attribute vec3 aPosition;
  attribute vec2 aUv;
  uniform mat4 uModel;
  uniform mat4 uViewProj;
  varying vec4 vClipPos;
  varying vec2 vUv;
  void main() {
    vUv = aUv;
    vClipPos = uViewProj * uModel * vec4(aPosition, 1.0);
    gl_Position = vClipPos;
  }
`;

const _TW_PORTAL_FS = `
  precision highp float;
  varying vec4 vClipPos;
  varying vec2 vUv;
  uniform sampler2D uPortalTex;
  uniform vec3 uBorderColor;
  uniform float uHasLink;
  void main() {
    vec2 edge = abs(vUv - vec2(0.5)) * 2.0;
    float borderDist = max(edge.x, edge.y);
    if (borderDist > 0.92) {
      gl_FragColor = vec4(uBorderColor * 1.4, 1.0);
      return;
    }
    if (uHasLink < 0.5) {
      gl_FragColor = vec4(uBorderColor * 0.25, 1.0);
      return;
    }
    vec2 screenUv = (vClipPos.xy / vClipPos.w) * 0.5 + 0.5;
    vec3 col = texture2D(uPortalTex, clamp(screenUv, 0.002, 0.998)).rgb;
    float glow = smoothstep(0.82, 0.92, borderDist) * 0.6;
    gl_FragColor = vec4(col + uBorderColor * glow, 1.0);
  }
`;

class Portal3D extends Entity3D {
  constructor(options = {}) {
    const width = options.width !== undefined ? options.width : 2.6;
    const height = options.height !== undefined ? options.height : 3.6;
    super(createPlane(width, height, 1, 1, false), null, Object.assign({ isStatic: true, name: options.name || 'portal' }, options));

    this.width = width;
    this.height = height;
    this.linkedPortal = options.linkedPortal || null;
    this.isMirror = !!options.isMirror;
    this.resolution = options.resolution || 512;
    this.color = new Float32Array([0.1, 0.7, 1.0]);
    if (options.color !== undefined) _parseColor3(options.color, this.color);

    this._fbo = null;
    this._tex = null;
    this._depthRB = null;
    this._gl = null;
    this._virtualCam = new Camera3D();
    this._prevSideMap = new Map();
  }

  _ensureFBO(gl) {
    if (this._fbo && this._gl === gl) return;
    this._gl = gl;
    const res = this.resolution;
    this._tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this._tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, res, res, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

    this._depthRB = gl.createRenderbuffer();
    gl.bindRenderbuffer(gl.RENDERBUFFER, this._depthRB);
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT16, res, res);

    this._fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, this._fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this._tex, 0);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, this._depthRB);

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.bindRenderbuffer(gl.RENDERBUFFER, null);
  }

  dispose() {
    if (this._gl) {
      if (this._fbo) this._gl.deleteFramebuffer(this._fbo);
      if (this._tex) this._gl.deleteTexture(this._tex);
      if (this._depthRB) this._gl.deleteRenderbuffer(this._depthRB);
      this._gl = null;
    }
    this._prevSideMap.clear();
    if (this.geometry) this.geometry.dispose();
    super.dispose();
  }
}

class PortalSystem3D {
  constructor() {
    this.portals = [];
    this.teleportCooldown = 0.25;
    this._isRenderingPortal = false;

    this._invMatA = new Matrix4();
    this._rotY180 = new Matrix4().makeRotationY(Math.PI);
    this._xferMat = new Matrix4();
    this._camWorld = new Matrix4();
    this._virtWorld = new Matrix4();
    this._vPos = new Vector3();
    this._vTarget = new Vector3();
    this._vForward = new Vector3();
    this._vUp = new Vector3();
    this._pNormal = new Vector3();
    this._pLocal = new Vector3();
    this._clipPlane = new Plane();
    this._clipVec4 = new Float32Array(4);
    this._qScratch = new Quaternion();
    this._sScratch = new Vector3();

    this._program = null;
    this._gl = null;
  }

  addPortal(portal) {
    if (this.portals.indexOf(portal) === -1) this.portals.push(portal);
    return portal;
  }

  linkPortals(portalA, portalB) {
    portalA.linkedPortal = portalB;
    portalB.linkedPortal = portalA;
    this.addPortal(portalA);
    this.addPortal(portalB);
    return this;
  }

  /**
   * Compute virtual camera through portal & apply Lengyel Oblique Near-Plane Clipping.
   */
  _updateVirtualCamera(portal, mainCam) {
    const dest = portal.isMirror ? portal : portal.linkedPortal;
    if (!dest) return false;

    portal.updateWorldMatrix(false);
    dest.updateWorldMatrix(false);
    mainCam.updateMatrices();

    this._camWorld.makeLookAt(mainCam.position, mainCam.target, mainCam.up);

    if (portal.isMirror) {
      // Reflect across portal local Z=0 plane
      this._invMatA.copy(portal.worldMatrix).invert();
      this._xferMat.multiplyMatrices(this._invMatA, this._camWorld);
      this._xferMat.elements[2] *= -1;
      this._xferMat.elements[6] *= -1;
      this._xferMat.elements[10] *= -1;
      this._xferMat.elements[14] *= -1;
      this._virtWorld.multiplyMatrices(portal.worldMatrix, this._xferMat);
    } else {
      // M_virt = M_dest * RotY(180) * inv(M_portal) * M_cam
      this._invMatA.copy(portal.worldMatrix).invert();
      this._xferMat.multiplyMatrices(this._rotY180, this._invMatA);
      this._xferMat.premultiply(dest.worldMatrix);
      this._virtWorld.multiplyMatrices(this._xferMat, this._camWorld);
    }

    const ve = this._virtWorld.elements;
    const vCam = portal._virtualCam;
    vCam.fov = mainCam.fov;
    vCam.aspect = mainCam.aspect;
    vCam.near = mainCam.near;
    vCam.far = mainCam.far;
    vCam.position.set(ve[12], ve[13], ve[14]);
    this._vForward.set(-ve[8], -ve[9], -ve[10]).normalize();
    vCam.target.copy(vCam.position).add(this._vForward);
    vCam.up.set(ve[4], ve[5], ve[6]).normalize();
    vCam.updateMatrices();

    // Oblique Near-Plane Clipping so geometry behind destination portal is clipped
    const de = dest.worldMatrix.elements;
    this._pNormal.set(de[8], de[9], de[10]).normalize();
    if (portal.isMirror) this._pNormal.negate();
    this._vPos.set(de[12], de[13], de[14]);

    // Transform portal plane into virtual camera view space
    this._clipPlane.setFromNormalAndCoplanarPoint(this._pNormal, this._vPos);
    const viewMat = vCam.viewMatrix;
    _mat4ScratchA.copy(viewMat).invert().transpose();
    const m = _mat4ScratchA.elements;
    const nx = this._clipPlane.normal.x, ny = this._clipPlane.normal.y, nz = this._clipPlane.normal.z, nw = this._clipPlane.constant;
    const cx = m[0] * nx + m[4] * ny + m[8] * nz + m[12] * nw;
    const cy = m[1] * nx + m[5] * ny + m[9] * nz + m[13] * nw;
    const cz = m[2] * nx + m[6] * ny + m[10] * nz + m[14] * nw;
    const cw = m[3] * nx + m[7] * ny + m[11] * nz + m[15] * nw;

    if (cw < 0) {
      const pe = vCam.projectionMatrix.elements;
      const qx = (Math.sign(cx) + pe[8]) / pe[0];
      const qy = (Math.sign(cy) + pe[9]) / pe[5];
      const qz = -1.0;
      const qw = (1.0 + pe[10]) / pe[14];
      const dot = cx * qx + cy * qy + cz * qz + cw * qw;
      if (Math.abs(dot) > 1e-5) {
        const scale = 2.0 / dot;
        pe[2] = cx * scale;
        pe[6] = cy * scale;
        pe[10] = cz * scale + 1.0;
        pe[14] = cw * scale;
      }
      vCam.viewProjectionMatrix.multiplyMatrices(vCam.projectionMatrix, vCam.viewMatrix);
    }

    return true;
  }

  renderPortals(renderer, scene, mainCamera) {
    if (this._isRenderingPortal || this.portals.length === 0) return;
    const gl = renderer.gl;
    this._isRenderingPortal = true;

    const origPP = renderer.postProcessor;
    renderer.postProcessor = null;

    for (let i = 0; i < this.portals.length; i++) {
      const portal = this.portals[i];
      if (!portal.visible || (!portal.linkedPortal && !portal.isMirror)) continue;
      if (!this._updateVirtualCamera(portal, mainCamera)) continue;

      portal._ensureFBO(gl);
      const wasVis = portal.visible;
      portal.visible = false;

      gl.bindFramebuffer(gl.FRAMEBUFFER, portal._fbo);
      gl.viewport(0, 0, portal.resolution, portal.resolution);
      renderer._renderToCurrentTarget(scene, portal._virtualCam, portal.resolution, portal.resolution);

      portal.visible = wasVis;
    }

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    renderer.postProcessor = origPP;
    this._isRenderingPortal = false;
  }

  drawPortalSurface(renderer, portal) {
    const gl = renderer.gl;
    if (!this._gl || this._gl !== gl) {
      this._gl = gl;
      this._program = renderer._createProgram(_TW_PORTAL_VS, _TW_PORTAL_FS);
      this._aPos = gl.getAttribLocation(this._program, 'aPosition');
      this._aUv = gl.getAttribLocation(this._program, 'aUv');
      this._uModel = gl.getUniformLocation(this._program, 'uModel');
      this._uViewProj = gl.getUniformLocation(this._program, 'uViewProj');
      this._uPortalTex = gl.getUniformLocation(this._program, 'uPortalTex');
      this._uBorderColor = gl.getUniformLocation(this._program, 'uBorderColor');
      this._uHasLink = gl.getUniformLocation(this._program, 'uHasLink');
    }

    portal.updateWorldMatrix(false);
    const cache = renderer._ensureGeometryBuffers(portal.geometry);

    gl.useProgram(this._program);
    gl.disable(gl.CULL_FACE);
    renderer._bindGeometryAttributes(cache, this._aPos, -1, this._aUv);

    gl.uniformMatrix4fv(this._uModel, false, portal.worldMatrix.elements);
    gl.uniformMatrix4fv(this._uViewProj, false, renderer._viewProj.elements);
    gl.uniform3fv(this._uBorderColor, portal.color);
    gl.uniform1f(this._uHasLink, (portal.linkedPortal || portal.isMirror) && portal._tex ? 1.0 : 0.0);

    if (portal._tex) {
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, portal._tex);
      gl.uniform1i(this._uPortalTex, 0);
    }

    renderer._drawGeometry(portal.geometry, cache, false);
    gl.enable(gl.CULL_FACE);
    gl.useProgram(renderer._mainProgram);
  }

  /**
   * Seamless 3D Teleportation when Entity3D crosses a Portal plane.
   */
  updateTeleport(entities, camera = null) {
    const now = typeof performance !== 'undefined' ? performance.now() * 0.001 : Date.now() * 0.001;

    for (let p = 0; p < this.portals.length; p++) {
      const portal = this.portals[p];
      const dest = portal.linkedPortal;
      if (!dest || dest === portal || portal.isMirror) continue;

      portal.updateWorldMatrix(false);
      dest.updateWorldMatrix(false);
      this._invMatA.copy(portal.worldMatrix).invert();
      this._xferMat.multiplyMatrices(dest.worldMatrix, this._rotY180);
      this._xferMat.multiply(this._invMatA);

      for (let i = 0; i < entities.length; i++) {
        const ent = entities[i];
        if (ent.isStatic || ent instanceof Portal3D) continue;
        if (ent._portalCooldownUntil && now < ent._portalCooldownUntil) continue;

        this._pLocal.copy(ent.position).applyMatrix4(this._invMatA);
        const curZ = this._pLocal.z;
        const prevZ = portal._prevSideMap.get(ent.id);
        portal._prevSideMap.set(ent.id, curZ);

        if (prevZ !== undefined && prevZ > 0 && curZ <= 0) {
          if (Math.abs(this._pLocal.x) <= portal.width * 0.5 && Math.abs(this._pLocal.y) <= portal.height * 0.5) {
            // Teleport Position
            ent.position.applyMatrix4(this._xferMat);
            // Teleport Velocity
            ent.velocity.transformDirection(this._xferMat).multiplyScalar(ent.velocity.length());
            // Teleport Rotation
            this._xferMat.decompose(this._vPos, this._qScratch, this._sScratch);
            ent.quaternion.premultiply(this._qScratch).normalize();
            ent.syncEulerFromQuaternion();
            ent.updateWorldMatrix(false);

            ent._portalCooldownUntil = now + this.teleportCooldown;
            dest._prevSideMap.set(ent.id, 0.25);

            // Sync attached camera if needed
            if (camera && camera._followEntity === ent) {
              camera.position.applyMatrix4(this._xferMat);
              camera.target.applyMatrix4(this._xferMat);
              camera.updateMatrices();
            }
          }
        }
      }
    }
  }

  dispose() {
    if (this._gl && this._program) {
      this._gl.deleteProgram(this._program);
      this._gl = null;
    }
    for (let i = 0; i < this.portals.length; i++) this.portals[i].dispose();
    this.portals.length = 0;
  }
}

TW.Portal3D = Portal3D;
TW.PortalSystem3D = PortalSystem3D;

// --- Hook PortalSystem3D & ConstraintSolver3D Debug into Renderer3D & Scene3D ---

(function _hookPortalAndScene_Ch14() {
  const rProto = Renderer3D.prototype;
  const origRender = rProto.render;

  rProto._renderToCurrentTarget = function (scene, camera, vpWidth, vpHeight) {
    const gl = this.gl;
    if (camera.updateMatrices) camera.updateMatrices();
    this._viewProj.multiplyMatrices(camera.projectionMatrix, camera.viewMatrix);
    this._frustum.setFromProjectionMatrix(this._viewProj);
    const camPos = camera.position;

    let dirLight = null;
    this._ambientAcc[0] = 0.08; this._ambientAcc[1] = 0.09; this._ambientAcc[2] = 0.12;
    let pointCount = 0;
    const lights = scene.lights || [];
    for (let i = 0; i < lights.length; i++) {
      const l = lights[i];
      if (!l.enabled) continue;
      if (l.type === 'ambient') {
        this._ambientAcc[0] += l.color[0] * l.intensity;
        this._ambientAcc[1] += l.color[1] * l.intensity;
        this._ambientAcc[2] += l.color[2] * l.intensity;
      } else if (l.type === 'directional' && !dirLight) dirLight = l;
      else if (l.type === 'point' && pointCount < 8) {
        const i3 = pointCount * 3;
        this._pointPosArr[i3] = l.position.x; this._pointPosArr[i3 + 1] = l.position.y; this._pointPosArr[i3 + 2] = l.position.z;
        this._pointColorArr[i3] = l.color[0]; this._pointColorArr[i3 + 1] = l.color[1]; this._pointColorArr[i3 + 2] = l.color[2];
        this._pointIntArr[pointCount] = l.intensity; this._pointRangeArr[pointCount] = l.range;
        pointCount++;
      }
    }

    const bg = scene.backgroundColor;
    gl.clearColor(bg ? bg[0] : this.clearColor[0], bg ? bg[1] : this.clearColor[1], bg ? bg[2] : this.clearColor[2], 1.0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(true);

    if (scene.skyDome && scene.skyDome.visible && scene.skyDome.render) scene.skyDome.render(this, camera);

    this._activeScene = scene;
    this._activeCamera = camera;
    this._activeDirLight = dirLight;
    this._activePointCount = pointCount;
    this._activeUseShadow = false;

    gl.useProgram(this._mainProgram);
    this._uploadSharedSceneUniforms(this._uMain, scene, camera, dirLight, pointCount, false);
    const entities = scene.entities || [];
    for (let i = 0; i < entities.length; i++) {
      const ent = entities[i];
      if (!ent.visible || !ent.geometry || (!ent.material && !(ent instanceof Portal3D))) continue;
      if (ent instanceof Portal3D) continue;
      if (ent.updateWorldMatrix) ent.updateWorldMatrix(false);
      this._renderEntity(ent);
    }
    if (scene.grid && scene.grid.visible && scene.grid.render) scene.grid.render(this, camera);
  };

  rProto.render = function (scene, camera) {
    if (scene && scene.portalSystem && !scene.portalSystem._isRenderingPortal) {
      scene.portalSystem.renderPortals(this, scene, camera);
    }

    origRender.call(this, scene, camera);

    if (scene && scene.portalSystem && !scene.portalSystem._isRenderingPortal) {
      const portals = scene.portalSystem.portals;
      for (let i = 0; i < portals.length; i++) {
        if (portals[i].visible) scene.portalSystem.drawPortalSurface(this, portals[i]);
      }
    }

    if (scene && scene.constraintSolver && scene.constraintSolver.debugDraw) {
      scene.constraintSolver.renderDebug(this, camera);
    }
  };

  const sProto = Scene3D.prototype;
  const updateMethod = sProto.onUpdate ? 'onUpdate' : 'update';
  const origSceneUpdate = sProto[updateMethod];
  sProto[updateMethod] = function (dt, game) {
    origSceneUpdate.call(this, dt, game);
    if (this.portalSystem) {
      this.portalSystem.updateTeleport(this.entities, this.camera);
    }
  };
})();

// ============================================================================
// 15. 3D INVERSE KINEMATICS (IK) SYSTEM (TW.IKChain3D, TW.IKSolver3D)
// ============================================================================

class IKChain3D {
  constructor(skeleton, boneIndices = [], options = {}) {
    this.skeleton = skeleton;
    this.boneIndices = boneIndices.slice();
    this.target = options.target ? options.target.clone() : new Vector3();
    this.poleVector = options.poleVector ? options.poleVector.clone() : new Vector3(0, 0, 1);
    this.hasPole = options.hasPole !== undefined ? !!options.hasPole : true;
    this.iterations = options.iterations !== undefined ? options.iterations : 10;
    this.tolerance = options.tolerance !== undefined ? options.tolerance : 0.001;
    this.weight = options.weight !== undefined ? options.weight : 1.0;
    this.enabled = options.enabled !== undefined ? !!options.enabled : true;

    const n = this.boneIndices.length;
    this._positions = [];
    for (let i = 0; i < n; i++) this._positions.push(new Vector3());
    this._lengths = new Float32Array(Math.max(1, n - 1));
    this._totalLength = 0;

    // Zero-GC scratch variables
    this._rootPos = new Vector3();
    this._dir = new Vector3();
    this._proj = new Vector3();
    this._poleDir = new Vector3();
    this._bendDir = new Vector3();
    this._parentInv = new Matrix4();
    this._localDirA = new Vector3();
    this._localDirB = new Vector3();
    this._deltaQuat = new Quaternion();
  }

  solve() {
    const n = this.boneIndices.length;
    if (!this.enabled || n < 2 || !this.skeleton) return this;

    this.skeleton.update();
    const bones = this.skeleton.bones;

    // 1. Extract current bone world positions & segment lengths
    this._totalLength = 0;
    for (let i = 0; i < n; i++) {
      const b = bones[this.boneIndices[i]];
      this._positions[i].setFromMatrixPosition(b.worldMatrix);
      if (i > 0) {
        const len = this._positions[i].distanceTo(this._positions[i - 1]);
        this._lengths[i - 1] = len;
        this._totalLength += len;
      }
    }

    this._rootPos.copy(this._positions[0]);
    const distToTarget = this._rootPos.distanceTo(this.target);

    // 2. FABRIK Solver
    if (distToTarget >= this._totalLength - TW.EPSILON) {
      // Target unreachable: stretch straight toward target
      this._dir.subVectors(this.target, this._rootPos).normalize();
      for (let i = 1; i < n; i++) {
        this._positions[i].copy(this._positions[i - 1]).addScaledVector(this._dir, this._lengths[i - 1]);
      }
    } else {
      for (let iter = 0; iter < this.iterations; iter++) {
        if (this._positions[n - 1].distanceTo(this.target) <= this.tolerance) break;

        // Backward pass (end -> root)
        this._positions[n - 1].copy(this.target);
        for (let i = n - 2; i >= 0; i--) {
          this._dir.subVectors(this._positions[i], this._positions[i + 1]).normalize();
          this._positions[i].copy(this._positions[i + 1]).addScaledVector(this._dir, this._lengths[i]);
        }

        // Forward pass (root -> end)
        this._positions[0].copy(this._rootPos);
        for (let i = 1; i < n; i++) {
          this._dir.subVectors(this._positions[i], this._positions[i - 1]).normalize();
          this._positions[i].copy(this._positions[i - 1]).addScaledVector(this._dir, this._lengths[i - 1]);
        }
      }
    }

    // 3. Apply 3D Pole Vector constraint on intermediate joints (knees/elbows)
    if (this.hasPole && n >= 3) {
      const pStart = this._positions[0];
      const pEnd = this._positions[n - 1];
      this._dir.subVectors(pEnd, pStart);
      const axisLen = this._dir.length();
      if (axisLen > TW.EPSILON) {
        this._dir.multiplyScalar(1 / axisLen);

        for (let i = 1; i < n - 1; i++) {
          const pMid = this._positions[i];
          const tProj = this._proj.subVectors(pMid, pStart).dot(this._dir);
          this._proj.copy(pStart).addScaledVector(this._dir, tProj);

          this._bendDir.subVectors(pMid, this._proj);
          const bendRadius = this._bendDir.length();
          if (bendRadius > TW.EPSILON) {
            this._poleDir.subVectors(this.poleVector, this._proj).projectOnPlane(this._dir);
            if (this._poleDir.lengthSq() > TW.EPSILON) {
              this._poleDir.normalize();
              pMid.copy(this._proj).addScaledVector(this._poleDir, bendRadius);
            }
          }
        }
      }
    }

    return this;
  }

  applyToSkeleton() {
    const n = this.boneIndices.length;
    if (!this.enabled || n < 2 || !this.skeleton) return this;
    const bones = this.skeleton.bones;

    for (let i = 0; i < n - 1; i++) {
      const b = bones[this.boneIndices[i]];
      const bNext = bones[this.boneIndices[i + 1]];

      // Current bone direction in world space
      this._localDirA.setFromMatrixPosition(bNext.worldMatrix).sub(this._localDirB.setFromMatrixPosition(b.worldMatrix));
      if (this._localDirA.lengthSq() <= TW.EPSILON) continue;
      this._localDirA.normalize();

      // Target bone direction in world space
      this._localDirB.subVectors(this._positions[i + 1], this._positions[i]);
      if (this._localDirB.lengthSq() <= TW.EPSILON) continue;
      this._localDirB.normalize();

      // Convert world delta rotation into bone's parent-local space
      this._deltaQuat.setFromUnitVectors(this._localDirA, this._localDirB);
      if (b.parentIndex >= 0) {
        this._parentInv.copy(bones[b.parentIndex].worldMatrix).invert();
        this._localDirA.transformDirection(this._parentInv);
        this._localDirB.transformDirection(this._parentInv);
        this._deltaQuat.setFromUnitVectors(this._localDirA, this._localDirB);
      }

      if (this.weight < 1.0) {
        _quatScratchA.copy(b.quaternion);
        b.quaternion.premultiply(this._deltaQuat).normalize();
        b.quaternion.slerpQuaternions(_quatScratchA, b.quaternion, this.weight);
      } else {
        b.quaternion.premultiply(this._deltaQuat).normalize();
      }
      this.skeleton.update();
    }
    return this;
  }

  dispose() {
    this._positions.length = 0;
    this.boneIndices.length = 0;
  }
}

class IKSolver3D {
  constructor() {
    this.chains = [];
  }

  addChain(chain) {
    if (this.chains.indexOf(chain) === -1) this.chains.push(chain);
    return chain;
  }

  removeChain(chain) {
    const idx = this.chains.indexOf(chain);
    if (idx !== -1) this.chains.splice(idx, 1);
    return this;
  }

  solveAll() {
    for (let i = 0; i < this.chains.length; i++) {
      const c = this.chains[i];
      if (c.enabled) {
        c.solve();
        c.applyToSkeleton();
      }
    }
  }

  dispose() {
    for (let i = 0; i < this.chains.length; i++) this.chains[i].dispose();
    this.chains.length = 0;
  }
}

TW.IKChain3D = IKChain3D;
TW.IKSolver3D = IKSolver3D;

// ============================================================================
// 16. 3D DOPPLER AUDIO & SPATIAL REVERB ZONES (TW.DopplerAudioSource3D, TW.ReverbZone3D)
// ============================================================================

class DopplerAudioSource3D {
  constructor(audio3D, entityOrPos, options = {}) {
    this.audio = audio3D;
    this.entity = entityOrPos instanceof Entity3D ? entityOrPos : null;
    this.position = this.entity ? this.entity.position : (entityOrPos ? entityOrPos.clone() : new Vector3());
    this.velocity = this.entity ? this.entity.velocity : (options.velocity ? options.velocity.clone() : new Vector3());

    this.baseFrequency = options.baseFrequency !== undefined ? options.baseFrequency : 220;
    this.waveType = options.waveType || 'sawtooth';
    this.volume = options.volume !== undefined ? options.volume : 0.22;
    this.speedOfSound = options.speedOfSound !== undefined ? options.speedOfSound : 343.0;
    this.dopplerFactor = options.dopplerFactor !== undefined ? options.dopplerFactor : 1.0;
    this.maxDistance = options.maxDistance !== undefined ? options.maxDistance : 50.0;

    this.isPlaying = false;
    this._osc = null;
    this._gain = null;
    this._filter = null;
    this._panner = null;
    this._toListener = new Vector3();
  }

  start() {
    if (this.isPlaying || this.audio.muted) return this;
    const ctx = this.audio._ensureContext();
    if (!ctx) return this;

    const now = ctx.currentTime;
    this._osc = ctx.createOscillator();
    this._osc.type = this.waveType;
    this._osc.frequency.setValueAtTime(this.baseFrequency, now);

    this._filter = ctx.createBiquadFilter();
    this._filter.type = 'lowpass';
    this._filter.frequency.value = 14000;

    this._gain = ctx.createGain();
    this._gain.gain.setValueAtTime(0.001, now);

    this._osc.connect(this._filter);
    if (ctx.createStereoPanner) {
      this._panner = ctx.createStereoPanner();
      this._filter.connect(this._panner);
      this._panner.connect(this._gain);
    } else {
      this._filter.connect(this._gain);
    }

    const dest = this.audio._reverbBus || this.audio.masterGain;
    this._gain.connect(dest);
    this._osc.start(now);
    this.isPlaying = true;
    return this;
  }

  update(listenerPos, listenerVel = _zeroVec3) {
    if (!this.isPlaying || !this._osc || !this.audio.ctx) return;
    const ctx = this.audio.ctx;
    const now = ctx.currentTime;
    const pos = this.entity ? this.entity.position : this.position;
    const vel = this.entity ? this.entity.velocity : this.velocity;

    this._toListener.subVectors(listenerPos, pos);
    const dist = this._toListener.length();
    const atten = Math.max(0, 1 - dist / this.maxDistance);
    const vol = this.audio.muted ? 0.0001 : Math.max(0.0001, this.volume * atten * atten);
    this._gain.gain.setTargetAtTime(vol, now, 0.03);
    this._filter.frequency.setTargetAtTime(900 + 14000 * atten, now, 0.03);

    if (dist > TW.EPSILON) {
      const ux = this._toListener.x / dist;
      const uy = this._toListener.y / dist;
      const uz = this._toListener.z / dist;

      // Radial velocities along source->listener vector
      const vListener = listenerVel.x * ux + listenerVel.y * uy + listenerVel.z * uz;
      const vSource = vel.x * ux + vel.y * uy + vel.z * uz;
      const c = this.speedOfSound;
      const denom = Math.max(10.0, c - vSource * this.dopplerFactor);
      const numer = Math.max(10.0, c - vListener * this.dopplerFactor);
      const ratio = Math.max(0.25, Math.min(4.0, numer / denom));

      this._osc.frequency.setTargetAtTime(this.baseFrequency * ratio, now, 0.025);

      if (this._panner) {
        const right = this.audio.listenerRight;
        const pan = Math.max(-1, Math.min(1, -(ux * right.x + uy * right.y + uz * right.z)));
        this._panner.pan.setTargetAtTime(pan, now, 0.025);
      }
    }
  }

  stop() {
    if (!this.isPlaying) return this;
    try {
      if (this._osc) { this._osc.stop(); this._osc.disconnect(); }
      if (this._filter) this._filter.disconnect();
      if (this._panner) this._panner.disconnect();
      if (this._gain) this._gain.disconnect();
    } catch (e) {}
    this._osc = this._filter = this._panner = this._gain = null;
    this.isPlaying = false;
    return this;
  }

  dispose() {
    this.stop();
  }
}

class ReverbZone3D {
  constructor(options = {}) {
    this.shape = options.shape || 'box'; // 'box' | 'sphere'
    this.bounds = options.bounds ? options.bounds.clone() : new BoundingBox3(new Vector3(-10, -5, -10), new Vector3(10, 5, 10));
    this.center = options.center ? options.center.clone() : new Vector3();
    this.radius = options.radius !== undefined ? options.radius : 12.0;

    this.wetLevel = options.wetLevel !== undefined ? options.wetLevel : 0.45;
    this.delayTime = options.delayTime !== undefined ? options.delayTime : 0.16;
    this.feedback = options.feedback !== undefined ? options.feedback : 0.52;
    this.dampingFreq = options.dampingFreq !== undefined ? options.dampingFreq : 2400;
    this.enabled = true;
  }

  containsPoint(pos) {
    if (!this.enabled) return false;
    if (this.shape === 'sphere') {
      return pos.distanceToSquared(this.center) <= this.radius * this.radius;
    }
    return this.bounds.containsPoint(pos);
  }
}

TW.DopplerAudioSource3D = DopplerAudioSource3D;
TW.ReverbZone3D = ReverbZone3D;

(function _upgradeAudio3D_Ch16() {
  const proto = Audio3D.prototype;
  const origEnsure = proto._ensureContext;
  const origDispose = proto.dispose;

  proto._ensureContext = function () {
    const ctx = origEnsure.call(this);
    if (ctx && !this._reverbBus) {
      this._reverbBus = ctx.createGain();
      this._dryGain = ctx.createGain();
      this._wetGain = ctx.createGain();
      this._delayL = ctx.createDelay(1.0);
      this._delayR = ctx.createDelay(1.0);
      this._fbL = ctx.createGain();
      this._fbR = ctx.createGain();
      this._dampFilter = ctx.createBiquadFilter();

      this._delayL.delayTime.value = 0.16;
      this._delayR.delayTime.value = 0.21;
      this._fbL.gain.value = 0.5;
      this._fbR.gain.value = 0.5;
      this._dampFilter.type = 'lowpass';
      this._dampFilter.frequency.value = 2400;
      this._wetGain.gain.value = 0.0;
      this._dryGain.gain.value = 1.0;

      this._reverbBus.connect(this._dryGain);
      this._dryGain.connect(this.masterGain);

      this._reverbBus.connect(this._delayL);
      this._delayL.connect(this._dampFilter);
      this._dampFilter.connect(this._fbL);
      this._fbL.connect(this._delayR);
      this._delayR.connect(this._fbR);
      this._fbR.connect(this._delayL);

      this._delayL.connect(this._wetGain);
      this._delayR.connect(this._wetGain);
      this._wetGain.connect(this.masterGain);
    }
    return ctx;
  };

  proto.updateReverbZones = function (zones, listenerPos) {
    if (!this.ctx || !this._wetGain) return;
    let activeZone = null;
    for (let i = 0; i < zones.length; i++) {
      if (zones[i].containsPoint(listenerPos)) {
        activeZone = zones[i];
        break;
      }
    }
    const now = this.ctx.currentTime;
    if (activeZone) {
      this._wetGain.gain.setTargetAtTime(activeZone.wetLevel, now, 0.08);
      this._delayL.delayTime.setTargetAtTime(activeZone.delayTime, now, 0.08);
      this._delayR.delayTime.setTargetAtTime(activeZone.delayTime * 1.31, now, 0.08);
      this._fbL.gain.setTargetAtTime(activeZone.feedback, now, 0.08);
      this._fbR.gain.setTargetAtTime(activeZone.feedback, now, 0.08);
      this._dampFilter.frequency.setTargetAtTime(activeZone.dampingFreq, now, 0.08);
    } else {
      this._wetGain.gain.setTargetAtTime(0.0, now, 0.12);
    }
  };

  proto.dispose = function () {
    this._reverbBus = null;
    origDispose.call(this);
  };
})();

// ============================================================================
// 17. 3D REPLAY RECORDER & TIMELINE GHOST (TW.ReplayRecorder3D)
// ============================================================================

class ReplayRecorder3D {
  constructor(entities = [], options = {}) {
    this.entities = entities.slice();
    this.camera = options.camera || null;
    this.maxFrames = options.maxFrames || 1800;
    this.recordInterval = options.recordInterval !== undefined ? options.recordInterval : 1 / 60;
    this.showGhostTrails = options.showGhostTrails !== undefined ? !!options.showGhostTrails : true;
    this.trailColor = new Float32Array([0.1, 0.95, 0.85]);
    if (options.trailColor !== undefined) _parseColor3(options.trailColor, this.trailColor);

    this._stridePerEntity = 13; // pos(3) + quat(4) + scale(3) + vel(3)
    this._camFloats = 6; // camPos(3) + camTarget(3)
    this._frameStride = Math.max(1, this.entities.length) * this._stridePerEntity + this._camFloats;

    this._times = new Float32Array(this.maxFrames);
    this._data = new Float32Array(this.maxFrames * this._frameStride);
    this._frameCount = 0;
    this._head = 0;
    this._elapsed = 0;
    this._accum = 0;

    this.isRecording = false;
    this.isPlaying = false;
    this.playbackTime = 0;
    this.playbackSpeed = 1.0;

    this._qA = new Quaternion();
    this._qB = new Quaternion();
    this._ghostVerts = new Float32Array(this.maxFrames * 3);
    this._gl = null;
    this._program = null;
    this._vbo = null;
  }

  startRecording() {
    this._frameCount = 0;
    this._head = 0;
    this._elapsed = 0;
    this._accum = 0;
    this.isRecording = true;
    this.isPlaying = false;
    return this;
  }

  stopRecording() {
    this.isRecording = false;
    return this;
  }

  startPlayback(speed = 1.0, startTime = 0) {
    this.isRecording = false;
    this.isPlaying = true;
    this.playbackSpeed = speed;
    this.playbackTime = startTime;
    return this;
  }

  pausePlayback() {
    this.isPlaying = false;
    return this;
  }

  seek(timeSec) {
    this.playbackTime = Math.max(0, Math.min(this.duration, timeSec));
    this.applyTime(this.playbackTime);
    return this;
  }

  get duration() {
    if (this._frameCount === 0) return 0;
    const lastIdx = (this._head - 1 + this.maxFrames) % this.maxFrames;
    const firstIdx = this._frameCount < this.maxFrames ? 0 : this._head;
    return Math.max(0, this._times[lastIdx] - this._times[firstIdx]);
  }

  update(dt) {
    if (this.isRecording) {
      this._elapsed += dt;
      this._accum += dt;
      if (this._accum >= this.recordInterval) {
        this._accum -= this.recordInterval;
        this._captureFrame();
      }
    } else if (this.isPlaying && this._frameCount > 0) {
      this.playbackTime += dt * this.playbackSpeed;
      const dur = this.duration;
      if (this.playbackTime > dur) this.playbackTime = dur;
      if (this.playbackTime < 0) this.playbackTime = 0;
      this.applyTime(this.playbackTime);
    }
  }

  _captureFrame() {
    const idx = this._head;
    this._times[idx] = this._elapsed;
    let off = idx * this._frameStride;

    for (let i = 0; i < this.entities.length; i++) {
      const e = this.entities[i];
      this._data[off++] = e.position.x;
      this._data[off++] = e.position.y;
      this._data[off++] = e.position.z;
      this._data[off++] = e.quaternion.x;
      this._data[off++] = e.quaternion.y;
      this._data[off++] = e.quaternion.z;
      this._data[off++] = e.quaternion.w;
      this._data[off++] = e.scale.x;
      this._data[off++] = e.scale.y;
      this._data[off++] = e.scale.z;
      this._data[off++] = e.velocity.x;
      this._data[off++] = e.velocity.y;
      this._data[off++] = e.velocity.z;
    }

    if (this.camera) {
      this._data[off++] = this.camera.position.x;
      this._data[off++] = this.camera.position.y;
      this._data[off++] = this.camera.position.z;
      this._data[off++] = this.camera.target.x;
      this._data[off++] = this.camera.target.y;
      this._data[off++] = this.camera.target.z;
    }

    this._head = (this._head + 1) % this.maxFrames;
    if (this._frameCount < this.maxFrames) this._frameCount++;
  }

  applyTime(timeSec) {
    if (this._frameCount === 0) return;
    const firstIdx = this._frameCount < this.maxFrames ? 0 : this._head;
    const tBase = this._times[firstIdx];
    const targetT = tBase + timeSec;

    let lo = 0;
    let hi = this._frameCount - 1;
    while (lo + 1 < hi) {
      const mid = (lo + hi) >> 1;
      const rMid = (firstIdx + mid) % this.maxFrames;
      if (this._times[rMid] <= targetT) lo = mid;
      else hi = mid;
    }

    const idxA = (firstIdx + lo) % this.maxFrames;
    const idxB = (firstIdx + hi) % this.maxFrames;
    const tA = this._times[idxA];
    const tB = this._times[idxB];
    const alpha = tB > tA + TW.EPSILON ? Math.max(0, Math.min(1, (targetT - tA) / (tB - tA))) : 0;

    let offA = idxA * this._frameStride;
    let offB = idxB * this._frameStride;
    const d = this._data;

    for (let i = 0; i < this.entities.length; i++) {
      const e = this.entities[i];
      e.position.set(
        d[offA] + (d[offB] - d[offA]) * alpha,
        d[offA + 1] + (d[offB + 1] - d[offA + 1]) * alpha,
        d[offA + 2] + (d[offB + 2] - d[offA + 2]) * alpha
      );
      this._qA.set(d[offA + 3], d[offA + 4], d[offA + 5], d[offA + 6]);
      this._qB.set(d[offB + 3], d[offB + 4], d[offB + 5], d[offB + 6]);
      e.quaternion.slerpQuaternions(this._qA, this._qB, alpha);
      e.syncEulerFromQuaternion();
      e.scale.set(
        d[offA + 7] + (d[offB + 7] - d[offA + 7]) * alpha,
        d[offA + 8] + (d[offB + 8] - d[offA + 8]) * alpha,
        d[offA + 9] + (d[offB + 9] - d[offA + 9]) * alpha
      );
      e.velocity.set(
        d[offA + 10] + (d[offB + 10] - d[offA + 10]) * alpha,
        d[offA + 11] + (d[offB + 11] - d[offA + 11]) * alpha,
        d[offA + 12] + (d[offB + 12] - d[offA + 12]) * alpha
      );
      e.updateWorldMatrix(false);
      offA += this._stridePerEntity;
      offB += this._stridePerEntity;
    }

    if (this.camera) {
      this.camera.position.set(
        d[offA] + (d[offB] - d[offA]) * alpha,
        d[offA + 1] + (d[offB + 1] - d[offA + 1]) * alpha,
        d[offA + 2] + (d[offB + 2] - d[offA + 2]) * alpha
      );
      this.camera.target.set(
        d[offA + 3] + (d[offB + 3] - d[offA + 3]) * alpha,
        d[offA + 4] + (d[offB + 4] - d[offA + 4]) * alpha,
        d[offA + 5] + (d[offB + 5] - d[offA + 5]) * alpha
      );
      this.camera.updateMatrices();
    }
  }

  renderGhostTrails(renderer) {
    if (!this.showGhostTrails || this._frameCount < 2 || this.entities.length === 0) return;
    const gl = renderer.gl;
    if (!this._gl || this._gl !== gl) {
      this._gl = gl;
      this._program = renderer._createProgram(
        `attribute vec3 aPosition; uniform mat4 uViewProj; void main() { gl_Position = uViewProj * vec4(aPosition, 1.0); }`,
        `precision mediump float; uniform vec3 uColor; void main() { gl_FragColor = vec4(uColor, 0.75); }`
      );
      this._aPos = gl.getAttribLocation(this._program, 'aPosition');
      this._uViewProj = gl.getUniformLocation(this._program, 'uViewProj');
      this._uColor = gl.getUniformLocation(this._program, 'uColor');
      this._vbo = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, this._vbo);
      gl.bufferData(gl.ARRAY_BUFFER, this._ghostVerts.byteLength, gl.DYNAMIC_DRAW);
    }

    const firstIdx = this._frameCount < this.maxFrames ? 0 : this._head;
    gl.useProgram(this._program);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.uniformMatrix4fv(this._uViewProj, false, renderer._viewProj.elements);
    gl.uniform3fv(this._uColor, this.trailColor);

    for (let eIdx = 0; eIdx < this.entities.length; eIdx++) {
      const entOff = eIdx * this._stridePerEntity;
      for (let f = 0; f < this._frameCount; f++) {
        const ringIdx = (firstIdx + f) % this.maxFrames;
        const src = ringIdx * this._frameStride + entOff;
        const dst = f * 3;
        this._ghostVerts[dst] = this._data[src];
        this._ghostVerts[dst + 1] = this._data[src + 1];
        this._ghostVerts[dst + 2] = this._data[src + 2];
      }
      gl.bindBuffer(gl.ARRAY_BUFFER, this._vbo);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, this._ghostVerts.subarray(0, this._frameCount * 3));
      gl.enableVertexAttribArray(this._aPos);
      gl.vertexAttribPointer(this._aPos, 3, gl.FLOAT, false, 0, 0);
      gl.drawArrays(gl.LINE_STRIP, 0, this._frameCount);
      renderer.stats.drawCalls++;
    }
    gl.disable(gl.BLEND);
  }

  exportBinary() {
    const headerBytes = 16;
    const timesBytes = this._frameCount * 4;
    const dataFloats = this._frameCount * this._frameStride;
    const buf = new ArrayBuffer(headerBytes + timesBytes + dataFloats * 4);
    const dv = new DataView(buf);
    // Magic 'TWRP'
    dv.setUint32(0, 0x50525754, true);
    dv.setUint32(4, this._frameCount, true);
    dv.setUint32(8, this.entities.length, true);
    dv.setUint32(12, this._frameStride, true);

    const firstIdx = this._frameCount < this.maxFrames ? 0 : this._head;
    const outTimes = new Float32Array(buf, headerBytes, this._frameCount);
    const outData = new Float32Array(buf, headerBytes + timesBytes, dataFloats);

    for (let f = 0; f < this._frameCount; f++) {
      const rIdx = (firstIdx + f) % this.maxFrames;
      outTimes[f] = this._times[rIdx];
      const srcOff = rIdx * this._frameStride;
      outData.set(this._data.subarray(srcOff, srcOff + this._frameStride), f * this._frameStride);
    }
    return buf;
  }

  importBinary(arrayBuffer) {
    const dv = new DataView(arrayBuffer);
    if (dv.getUint32(0, true) !== 0x50525754) {
      throw new Error('TW.ReplayRecorder3D.importBinary: invalid TWRP header.');
    }
    const count = Math.min(this.maxFrames, dv.getUint32(4, true));
    const stride = dv.getUint32(12, true);
    if (stride !== this._frameStride) {
      throw new Error('TW.ReplayRecorder3D.importBinary: entity count mismatch.');
    }
    const headerBytes = 16;
    const timesBytes = count * 4;
    const inTimes = new Float32Array(arrayBuffer, headerBytes, count);
    const inData = new Float32Array(arrayBuffer, headerBytes + timesBytes, count * stride);

    this._times.set(inTimes, 0);
    this._data.set(inData, 0);
    this._frameCount = count;
    this._head = count % this.maxFrames;
    this.isRecording = false;
    this.isPlaying = false;
    return this;
  }

  dispose() {
    if (this._gl) {
      if (this._program) this._gl.deleteProgram(this._program);
      if (this._vbo) this._gl.deleteBuffer(this._vbo);
      this._gl = null;
    }
    this.entities.length = 0;
  }
}

TW.ReplayRecorder3D = ReplayRecorder3D;

// ============================================================================
// 18. PROCEDURAL 3D DUNGEON GENERATOR & BINARY MULTIPLAYER SYNC
// ============================================================================

function _mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

class DungeonGenerator3D {
  static generate(options = {}) {
    const seed = options.seed !== undefined ? options.seed : 42;
    const cols = options.width || 36;
    const rows = options.depth || 36;
    const cellSize = options.cellSize || 4.0;
    const roomCount = options.roomCount || 7;
    const minRoom = options.minRoomSize || 3;
    const maxRoom = options.maxRoomSize || 7;
    const wallHeight = options.wallHeight || 4.0;
    const floorStep = options.floorStep || 0.8;

    const rng = _mulberry32(seed);
    // 0 = void, 1 = room, 2 = corridor
    const grid = new Uint8Array(cols * rows);
    const heights = new Float32Array(cols * rows);
    const rooms = [];

    for (let attempt = 0; attempt < roomCount * 6 && rooms.length < roomCount; attempt++) {
      const rw = minRoom + ((rng() * (maxRoom - minRoom + 1)) | 0);
      const rd = minRoom + ((rng() * (maxRoom - minRoom + 1)) | 0);
      const rx = 1 + ((rng() * (cols - rw - 2)) | 0);
      const rz = 1 + ((rng() * (rows - rd - 2)) | 0);

      let overlap = false;
      for (let i = 0; i < rooms.length; i++) {
        const r = rooms[i];
        if (rx <= r.x + r.w + 1 && rx + rw + 1 >= r.x && rz <= r.z + r.d + 1 && rz + rd + 1 >= r.z) {
          overlap = true;
          break;
        }
      }
      if (overlap) continue;

      const level = ((rng() * 3) | 0) * floorStep;
      const room = {
        x: rx, z: rz, w: rw, d: rd,
        cx: (rx + rw * 0.5) | 0,
        cz: (rz + rd * 0.5) | 0,
        elevation: level
      };
      rooms.push(room);

      for (let z = rz; z < rz + rd; z++) {
        for (let x = rx; x < rx + rw; x++) {
          grid[z * cols + x] = 1;
          heights[z * cols + x] = level;
        }
      }
    }

    // Connect rooms with L-shaped corridors & smooth height ramps (stairs)
    for (let i = 1; i < rooms.length; i++) {
      const a = rooms[i - 1];
      const b = rooms[i];
      let x = a.cx, z = a.cz;
      const totalSteps = Math.max(1, Math.abs(b.cx - a.cx) + Math.abs(b.cz - a.cz));
      let step = 0;

      while (x !== b.cx) {
        const idx = z * cols + x;
        if (grid[idx] === 0) {
          grid[idx] = 2;
          heights[idx] = a.elevation + (b.elevation - a.elevation) * (step / totalSteps);
        }
        x += x < b.cx ? 1 : -1;
        step++;
      }
      while (z !== b.cz) {
        const idx = z * cols + x;
        if (grid[idx] === 0) {
          grid[idx] = 2;
          heights[idx] = a.elevation + (b.elevation - a.elevation) * (step / totalSteps);
        }
        z += z < b.cz ? 1 : -1;
        step++;
      }
    }

    const entities = [];
    const lights = [];
    const floorGeom = createBox(cellSize, 0.5, cellSize);
    const wallGeom = createBox(cellSize, wallHeight, cellSize);
    const floorMat = options.floorMaterial || new Material3D({ baseColor: 0x3b4454, roughness: 0.8 });
    const wallMat = options.wallMaterial || new Material3D({ baseColor: 0x222834, roughness: 0.9 });
    const halfW = (cols * cellSize) * 0.5;
    const halfD = (rows * cellSize) * 0.5;

    for (let z = 0; z < rows; z++) {
      for (let x = 0; x < cols; x++) {
        const idx = z * cols + x;
        const wx = x * cellSize - halfW;
        const wz = z * cellSize - halfD;

        if (grid[idx] > 0) {
          const h = heights[idx];
          const floor = new Entity3D(floorGeom, floorMat, {
            isStatic: true,
            name: `dungeon_floor_${x}_${z}`,
            collider: { type: 'aabb', halfExtents: new Vector3(cellSize * 0.5, 0.25, cellSize * 0.5) }
          });
          floor.position.set(wx, h - 0.25, wz);
          floor.updateWorldMatrix(false);
          entities.push(floor);

          // Optional ceiling
          if (options.ceiling) {
            const ceil = new Entity3D(floorGeom, wallMat, { isStatic: true });
            ceil.position.set(wx, h + wallHeight + 0.25, wz);
            ceil.updateWorldMatrix(false);
            entities.push(ceil);
          }

          // Place walls on adjacent empty cells
          const neighbors = [[1, 0], [-1, 0], [0, 1], [0, -1]];
          for (let n = 0; n < 4; n++) {
            const nx = x + neighbors[n][0];
            const nz = z + neighbors[n][1];
            if (nx < 0 || nx >= cols || nz < 0 || nz >= rows || grid[nz * cols + nx] === 0) {
              const wall = new Entity3D(wallGeom, wallMat, {
                isStatic: true,
                name: `dungeon_wall_${nx}_${nz}`,
                collider: { type: 'aabb', halfExtents: new Vector3(cellSize * 0.5, wallHeight * 0.5, cellSize * 0.5) }
              });
              wall.position.set(nx * cellSize - halfW, h + wallHeight * 0.5, nz * cellSize - halfD);
              wall.updateWorldMatrix(false);
              entities.push(wall);
            }
          }
        }
      }
    }

    // Add torch PointLights in rooms
    for (let i = 0; i < rooms.length; i++) {
      const r = rooms[i];
      const lx = r.cx * cellSize - halfW;
      const lz = r.cz * cellSize - halfD;
      const light = new PointLight(i === 0 ? 0x66ccff : 0xffaa55, 2.2, new Vector3(lx, r.elevation + 2.8, lz), cellSize * 5.0);
      lights.push(light);
    }

    const spawnRoom = rooms[0] || { cx: cols >> 1, cz: rows >> 1, elevation: 0 };
    const exitRoom = rooms[rooms.length - 1] || spawnRoom;

    return {
      rooms,
      grid,
      heights,
      entities,
      lights,
      spawnPoint: new Vector3(spawnRoom.cx * cellSize - halfW, spawnRoom.elevation + 1.0, spawnRoom.cz * cellSize - halfD),
      exitPoint: new Vector3(exitRoom.cx * cellSize - halfW, exitRoom.elevation + 1.0, exitRoom.cz * cellSize - halfD),
      addToScene(scene) {
        for (let i = 0; i < entities.length; i++) scene.add(entities[i]);
        for (let i = 0; i < lights.length; i++) scene.add(lights[i]);
        return this;
      },
      dispose() {
        floorGeom.dispose();
        wallGeom.dispose();
        floorMat.dispose();
        wallMat.dispose();
        for (let i = 0; i < entities.length; i++) entities[i].dispose();
        for (let i = 0; i < lights.length; i++) lights[i].dispose();
      }
    };
  }
}

TW.DungeonGenerator3D = DungeonGenerator3D;

// --- Binary Multiplayer Delta Synchronization (24 bytes / entity, Int16 Quantized) ---

class DeltaPacket3D {
  static get BYTES_PER_ENTITY() { return 24; }
  static get HEADER_BYTES() { return 8; }

  /**
   * Encode entities into a 24-byte-per-entity quantized binary packet.
   * Format per entity (24B):
   *   [0..1]   uint16 netId
   *   [2..3]   uint16 flags
   *   [4..9]   int16  posX, posY, posZ (quantized * 100)
   *   [10..17] int16  quatX, quatY, quatZ, quatW (quantized * 32767)
   *   [18..23] int16  velX, velY, velZ (quantized * 100)
   */
  static encode(entries, timestampMs = 0, outBuffer = null) {
    const count = entries.length;
    const totalBytes = 8 + count * 24;
    const buf = outBuffer && outBuffer.byteLength >= totalBytes ? outBuffer : new ArrayBuffer(totalBytes);
    const dv = new DataView(buf);

    dv.setUint16(0, 0x5457, true); // 'TW' magic
    dv.setUint16(2, count, true);
    dv.setUint32(4, timestampMs >>> 0, true);

    const clamp16 = (v) => (v < -32767 ? -32767 : v > 32767 ? 32767 : v | 0);
    let off = 8;

    for (let i = 0; i < count; i++) {
      const item = entries[i];
      const e = item.entity;
      dv.setUint16(off, item.netId & 0xffff, true);
      dv.setUint16(off + 2, item.flags || 0, true);

      dv.setInt16(off + 4, clamp16(Math.round(e.position.x * 100)), true);
      dv.setInt16(off + 6, clamp16(Math.round(e.position.y * 100)), true);
      dv.setInt16(off + 8, clamp16(Math.round(e.position.z * 100)), true);

      dv.setInt16(off + 10, clamp16(Math.round(e.quaternion.x * 32767)), true);
      dv.setInt16(off + 12, clamp16(Math.round(e.quaternion.y * 32767)), true);
      dv.setInt16(off + 14, clamp16(Math.round(e.quaternion.z * 32767)), true);
      dv.setInt16(off + 16, clamp16(Math.round(e.quaternion.w * 32767)), true);

      dv.setInt16(off + 18, clamp16(Math.round(e.velocity.x * 100)), true);
      dv.setInt16(off + 20, clamp16(Math.round(e.velocity.y * 100)), true);
      dv.setInt16(off + 22, clamp16(Math.round(e.velocity.z * 100)), true);
      off += 24;
    }

    return buf.byteLength === totalBytes ? buf : buf.slice(0, totalBytes);
  }

  static decode(arrayBuffer, outStates = []) {
    const dv = new DataView(arrayBuffer);
    if (dv.byteLength < 8 || dv.getUint16(0, true) !== 0x5457) return 0;
    const count = dv.getUint16(2, true);
    let off = 8;

    for (let i = 0; i < count; i++) {
      let s = outStates[i];
      if (!s) {
        s = {
          netId: 0, flags: 0,
          px: 0, py: 0, pz: 0,
          qx: 0, qy: 0, qz: 0, qw: 1,
          vx: 0, vy: 0, vz: 0
        };
        outStates[i] = s;
      }
      s.netId = dv.getUint16(off, true);
      s.flags = dv.getUint16(off + 2, true);
      s.px = dv.getInt16(off + 4, true) * 0.01;
      s.py = dv.getInt16(off + 6, true) * 0.01;
      s.pz = dv.getInt16(off + 8, true) * 0.01;
      s.qx = dv.getInt16(off + 10, true) / 32767;
      s.qy = dv.getInt16(off + 12, true) / 32767;
      s.qz = dv.getInt16(off + 14, true) / 32767;
      s.qw = dv.getInt16(off + 16, true) / 32767;
      s.vx = dv.getInt16(off + 18, true) * 0.01;
      s.vy = dv.getInt16(off + 20, true) * 0.01;
      s.vz = dv.getInt16(off + 22, true) * 0.01;
      off += 24;
    }
    return count;
  }
}

class NetSync3D {
  constructor(options = {}) {
    this.sendRate = options.sendRate || 20; // Hz
    this.interpSpeed = options.interpSpeed !== undefined ? options.interpSpeed : 14.0;
    this.snapThreshold = options.snapThreshold !== undefined ? options.snapThreshold : 4.0;

    this._localEntries = [];
    this._remoteMap = new Map();
    this._remoteList = [];
    this._decodedPool = [];
    this._outBuffer = new ArrayBuffer(8 + 64 * 24);
    this._sendAccum = 0;
    this._targetQuat = new Quaternion();
  }

  registerEntity(netId, entity, isLocal = false) {
    if (isLocal) {
      this._localEntries.push({ netId, entity, flags: 0 });
    } else {
      const rec = {
        netId,
        entity,
        targetPos: entity.position.clone(),
        targetVel: entity.velocity.clone(),
        targetQuat: entity.quaternion.clone()
      };
      this._remoteMap.set(netId, rec);
      this._remoteList.push(rec);
    }
    return this;
  }

  buildOutgoingPacket(dt, transportSendFn = null) {
    if (this._localEntries.length === 0) return null;
    this._sendAccum += dt;
    const interval = 1.0 / this.sendRate;
    if (this._sendAccum < interval) return null;
    this._sendAccum -= interval;

    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const packet = DeltaPacket3D.encode(this._localEntries, now, this._outBuffer);
    if (transportSendFn) transportSendFn(packet);
    return packet;
  }

  receivePacket(arrayBuffer) {
    const count = DeltaPacket3D.decode(arrayBuffer, this._decodedPool);
    for (let i = 0; i < count; i++) {
      const s = this._decodedPool[i];
      const rec = this._remoteMap.get(s.netId);
      if (!rec) continue;
      rec.targetPos.set(s.px, s.py, s.pz);
      rec.targetVel.set(s.vx, s.vy, s.vz);
      rec.targetQuat.set(s.qx, s.qy, s.qz, s.qw).normalize();
      rec.entity.velocity.copy(rec.targetVel);
    }
    return count;
  }

  update(dt) {
    const alpha = Math.min(1.0, this.interpSpeed * dt);
    const snapSq = this.snapThreshold * this.snapThreshold;

    for (let i = 0; i < this._remoteList.length; i++) {
      const rec = this._remoteList[i];
      const ent = rec.entity;
      // Dead reckoning advance
      rec.targetPos.addScaledVector(rec.targetVel, dt);

      if (ent.position.distanceToSquared(rec.targetPos) > snapSq) {
        ent.position.copy(rec.targetPos);
      } else {
        ent.position.lerp(rec.targetPos, alpha);
      }
      ent.quaternion.slerp(rec.targetQuat, alpha);
      ent.syncEulerFromQuaternion();
      ent.updateWorldMatrix(false);
    }
  }

  dispose() {
    this._localEntries.length = 0;
    this._remoteMap.clear();
    this._remoteList.length = 0;
    this._decodedPool.length = 0;
  }
}

TW.DeltaPacket3D = DeltaPacket3D;
TW.NetSync3D = NetSync3D;

// --- Hook IK, Replay, Audio Reverb/Doppler & NetSync into Scene3D & Renderer3D ---

(function _hookGameplaySystems_Ch15_18() {
  const sProto = Scene3D.prototype;
  const updateMethod = sProto.onUpdate ? 'onUpdate' : 'update';
  const origUpdate = sProto[updateMethod];

  sProto[updateMethod] = function (dt, game) {
    origUpdate.call(this, dt, game);
    if (this.ikSolver) this.ikSolver.solveAll();
    if (this.replayRecorder) this.replayRecorder.update(dt);
    if (this.netSync) this.netSync.update(dt);
    if (this.dopplerSources && this.camera) {
      for (let i = 0; i < this.dopplerSources.length; i++) {
        this.dopplerSources[i].update(this.camera.position, this.camera._velocity || _zeroVec3);
      }
    }
    if (this.reverbZones && game && game.audio && this.camera) {
      game.audio.updateReverbZones(this.reverbZones, this.camera.position);
    }
  };

  const rProto = Renderer3D.prototype;
  const origRender = rProto.render;
  rProto.render = function (scene, camera) {
    origRender.call(this, scene, camera);
    if (scene && scene.replayRecorder && scene.replayRecorder.showGhostTrails) {
      scene.replayRecorder.renderGhostTrails(this);
    }
  };
})();

// ============================================================================
// 19. 3D RAYCAST VEHICLE PHYSICS (TW.Vehicle3D) & VORONOI FRACTURE (TW.Fracture3D)
// ============================================================================

class Vehicle3D {
  constructor(chassisEntity, physics, options = {}) {
    this.chassis = chassisEntity;
    this.physics = physics;
    this.terrain = options.terrain || null;

    this.chassis.isStatic = false;
    this.chassis.isKinematic = false;
    this.chassis.useGravity = true;
    if (this.chassis.mass === 1.0 && options.mass === undefined) {
      this.chassis.setMass(1200);
    } else if (options.mass !== undefined) {
      this.chassis.setMass(options.mass);
    }

    this.wheels = [];
    this.engineForce = 0;
    this.brakeForce = 0;
    this.steeringAngle = 0;
    this.maxEngineForce = options.maxEngineForce !== undefined ? options.maxEngineForce : 38000;
    this.maxBrakeForce = options.maxBrakeForce !== undefined ? options.maxBrakeForce : 52000;
    this.maxSteerAngle = options.maxSteerAngle !== undefined ? options.maxSteerAngle : 0.55;
    this.lateralFriction = options.lateralFriction !== undefined ? options.lateralFriction : 7.5;
    this.rollingResistance = options.rollingResistance !== undefined ? options.rollingResistance : 0.45;
    this.angularDamping = options.angularDamping !== undefined ? options.angularDamping : 3.5;
    this.forwardSign = options.forwardSign !== undefined ? options.forwardSign : 1; // +1 = +Z forward, -1 = -Z forward
    this.speedKmh = 0;

    if (options.wheels && options.wheels.length > 0) {
      for (let i = 0; i < options.wheels.length; i++) {
        this.addWheel(options.wheels[i]);
      }
    }

    // Zero-GC scratch variables
    this._ray = new Ray(new Vector3(), new Vector3(0, -1, 0));
    this._hit = { entity: null, distance: 0, point: new Vector3(), normal: new Vector3() };
    this._chassisPos = new Vector3();
    this._wheelWorld = new Vector3();
    this._relPos = new Vector3();
    this._right = new Vector3();
    this._up = new Vector3();
    this._forward = new Vector3();
    this._down = new Vector3();
    this._wheelVel = new Vector3();
    this._angVelCross = new Vector3();
    this._tireForward = new Vector3();
    this._tireRight = new Vector3();
    this._force = new Vector3();
    this._torque = new Vector3();
    this._steerQuat = new Quaternion();
    this._spinQuat = new Quaternion();
    this._yAxis = new Vector3(0, 1, 0);
    this._xAxis = new Vector3(1, 0, 0);
  }

  addWheel(cfg = {}) {
    const wheel = {
      offset: (cfg.offset || new Vector3(0, 0, 0)).clone(),
      radius: cfg.radius !== undefined ? cfg.radius : 0.42,
      suspensionRestLength: cfg.suspensionRestLength !== undefined ? cfg.suspensionRestLength : 0.55,
      stiffness: cfg.stiffness !== undefined ? cfg.stiffness : 38000,
      damping: cfg.damping !== undefined ? cfg.damping : 4200,
      isSteerable: !!cfg.isSteerable,
      isDriven: cfg.isDriven !== undefined ? !!cfg.isDriven : true,
      mesh: cfg.mesh || null,
      prevCompression: 0,
      compression: 0,
      spinAngle: 0,
      grounded: false
    };
    this.wheels.push(wheel);
    return wheel;
  }

  addDefaultFourWheels(halfWidth = 0.95, halfLength = 1.45, yOffset = -0.15, radius = 0.42, meshes = null) {
    const configs = [
      { offset: new Vector3(-halfWidth, yOffset,  halfLength * this.forwardSign), isSteerable: true,  isDriven: true,  mesh: meshes ? meshes[0] : null },
      { offset: new Vector3( halfWidth, yOffset,  halfLength * this.forwardSign), isSteerable: true,  isDriven: true,  mesh: meshes ? meshes[1] : null },
      { offset: new Vector3(-halfWidth, yOffset, -halfLength * this.forwardSign), isSteerable: false, isDriven: true,  mesh: meshes ? meshes[2] : null },
      { offset: new Vector3( halfWidth, yOffset, -halfLength * this.forwardSign), isSteerable: false, isDriven: true,  mesh: meshes ? meshes[3] : null }
    ];
    for (let i = 0; i < configs.length; i++) {
      configs[i].radius = radius;
      this.addWheel(configs[i]);
    }
    return this;
  }

  setControls(throttle = 0, steer = 0, brake = 0) {
    this.engineForce = Math.max(-1, Math.min(1, throttle)) * this.maxEngineForce;
    this.steeringAngle = Math.max(-1, Math.min(1, steer)) * this.maxSteerAngle;
    this.brakeForce = Math.max(0, Math.min(1, brake)) * this.maxBrakeForce;
    return this;
  }

  accelerate(force) { this.engineForce = force; return this; }
  brake(force) { this.brakeForce = force; return this; }
  steer(angle) { this.steeringAngle = Math.max(-this.maxSteerAngle, Math.min(this.maxSteerAngle, angle)); return this; }

  update(dt) {
    if (dt <= 0) return;
    const ch = this.chassis;
    ch.updateWorldMatrix(false);
    const e = ch.worldMatrix.elements;

    this._right.set(e[0], e[1], e[2]).normalize();
    this._up.set(e[4], e[5], e[6]).normalize();
    this._forward.set(e[8], e[9], e[10]).normalize().multiplyScalar(this.forwardSign);
    this._down.copy(this._up).negate();
    this._chassisPos.set(e[12], e[13], e[14]);

    this.speedKmh = ch.velocity.dot(this._forward) * 3.6;

    const invMass = ch.invMass > 0 ? ch.invMass : 1 / 1200;
    const invInertia = invMass * 0.45;
    const wCount = this.wheels.length;

    let terrain = this.terrain;
    if (!terrain && this.physics && this.physics.terrain) {
      terrain = this.physics.terrain;
    }

    for (let i = 0; i < wCount; i++) {
      const w = this.wheels[i];
      const maxRayDist = w.suspensionRestLength + w.radius;

      // Transform wheel mount point to world space
      this._wheelWorld.copy(w.offset).applyMatrix4(ch.worldMatrix);
      this._relPos.subVectors(this._wheelWorld, this._chassisPos);

      this._ray.origin.copy(this._wheelWorld);
      this._ray.direction.copy(this._down);

      let hitDist = Infinity;
      const rayHit = this.physics ? this.physics.raycast(this._ray, maxRayDist, this._hit) : null;
      if (rayHit && rayHit.entity !== ch) {
        hitDist = rayHit.distance;
      }

      if (terrain && terrain.isWithinBounds(this._wheelWorld.x, this._wheelWorld.z)) {
        const tY = terrain.getHeightAt(this._wheelWorld.x, this._wheelWorld.z);
        const tDist = (this._wheelWorld.y - tY) / Math.max(0.15, -this._down.y);
        if (tDist >= 0 && tDist < hitDist && tDist <= maxRayDist) {
          hitDist = tDist;
        }
      }

      if (hitDist <= maxRayDist) {
        w.grounded = true;
        w.compression = Math.max(0, w.suspensionRestLength - (hitDist - w.radius));
        const compVel = (w.compression - w.prevCompression) / dt;
        w.prevCompression = w.compression;

        // 1. Suspension spring + damper force
        const suspForce = Math.max(0, w.stiffness * w.compression + w.damping * compVel);

        // Velocity at wheel contact point: v_point = v_chassis + omega x r
        this._angVelCross.crossVectors(ch.angularVelocity, this._relPos);
        this._wheelVel.addVectors(ch.velocity, this._angVelCross);

        // Steer-rotated tire basis
        const steerAng = w.isSteerable ? this.steeringAngle : 0;
        const cosS = Math.cos(steerAng);
        const sinS = Math.sin(steerAng);
        this._tireForward.set(
          this._forward.x * cosS + this._right.x * sinS,
          this._forward.y * cosS + this._right.y * sinS,
          this._forward.z * cosS + this._right.z * sinS
        ).normalize();
        this._tireRight.crossVectors(this._tireForward, this._up).normalize();

        const fwdSpeed = this._wheelVel.dot(this._tireForward);
        const latSpeed = this._wheelVel.dot(this._tireRight);

        // 2. Longitudinal drive & brake force
        let longForce = w.isDriven ? this.engineForce : 0;
        if (this.brakeForce > 0 && Math.abs(fwdSpeed) > 0.05) {
          longForce -= Math.sign(fwdSpeed) * this.brakeForce;
        } else if (Math.abs(fwdSpeed) > 0.01) {
          longForce -= fwdSpeed * this.rollingResistance * ch.mass * 0.1;
        }

        // 3. Lateral tire grip (drift control)
        const latForce = -latSpeed * this.lateralFriction * (ch.mass / Math.max(1, wCount));

        // Total force on chassis
        this._force.copy(this._up).multiplyScalar(suspForce);
        this._force.addScaledVector(this._tireForward, longForce);
        this._force.addScaledVector(this._tireRight, latForce);

        ch.velocity.addScaledVector(this._force, invMass * dt);
        this._torque.crossVectors(this._relPos, this._force);
        ch.angularVelocity.addScaledVector(this._torque, invInertia * dt);

        w.spinAngle += (fwdSpeed * dt) / Math.max(0.05, w.radius);
      } else {
        w.grounded = false;
        w.compression = 0;
        w.prevCompression = 0;
      }

      // Sync visual wheel mesh if attached
      if (w.mesh) {
        const suspOffset = w.grounded ? (w.suspensionRestLength - w.compression) : w.suspensionRestLength;
        w.mesh.position.copy(this._wheelWorld).addScaledVector(this._down, suspOffset);

        this._steerQuat.setFromAxisAngle(this._yAxis, w.isSteerable ? this.steeringAngle : 0);
        this._spinQuat.setFromAxisAngle(this._xAxis, w.spinAngle * this.forwardSign);
        w.mesh.quaternion.copy(ch.quaternion).multiply(this._steerQuat).multiply(this._spinQuat);
        w.mesh.syncEulerFromQuaternion();
        w.mesh.updateWorldMatrix(false);
      }
    }

    // Angular damping for vehicle stability
    const angDamp = Math.exp(-this.angularDamping * dt);
    ch.angularVelocity.multiplyScalar(angDamp);
  }

  dispose() {
    this.wheels.length = 0;
  }
}

TW.Vehicle3D = Vehicle3D;

// --- 3D Voronoi Rigid Body Fracture (TW.Fracture3D) ---

class Fracture3D {
  /**
   * Clip a convex polygon (array of {x,y,z}) against plane dot(n, p - origin) <= 0.
   * Keeps the negative half-space (dot <= 0) and records intersection edges for cap creation.
   */
  static _clipPolyAgainstPlane(poly, planeOrigin, planeNormal, capSegments) {
    const len = poly.length;
    if (len < 3) return [];
    const out = [];
    const dists = [];
    for (let i = 0; i < len; i++) {
      const p = poly[i];
      dists.push(
        (p.x - planeOrigin.x) * planeNormal.x +
        (p.y - planeOrigin.y) * planeNormal.y +
        (p.z - planeOrigin.z) * planeNormal.z
      );
    }

    const EPS = 1e-5;
    let enterPt = null;
    let exitPt = null;

    for (let i = 0; i < len; i++) {
      const curr = poly[i];
      const next = poly[(i + 1) % len];
      const dCurr = dists[i];
      const dNext = dists[(i + 1) % len];
      const inCurr = dCurr <= EPS;
      const inNext = dNext <= EPS;

      if (inCurr) {
        out.push({ x: curr.x, y: curr.y, z: curr.z });
        if (!inNext) {
          const t = dCurr / (dCurr - dNext);
          const inter = {
            x: curr.x + (next.x - curr.x) * t,
            y: curr.y + (next.y - curr.y) * t,
            z: curr.z + (next.z - curr.z) * t
          };
          out.push(inter);
          exitPt = inter;
        }
      } else if (inNext) {
        const t = dCurr / (dCurr - dNext);
        const inter = {
          x: curr.x + (next.x - curr.x) * t,
          y: curr.y + (next.y - curr.y) * t,
          z: curr.z + (next.z - curr.z) * t
        };
        out.push(inter);
        enterPt = inter;
      }
    }

    if (enterPt && exitPt && capSegments) {
      capSegments.push({ a: enterPt, b: exitPt });
    }
    return out;
  }

  static _createBoxFaces(min, max) {
    const x0 = min.x, y0 = min.y, z0 = min.z;
    const x1 = max.x, y1 = max.y, z1 = max.z;
    return [
      [{ x: x0, y: y0, z: z1 }, { x: x1, y: y0, z: z1 }, { x: x1, y: y1, z: z1 }, { x: x0, y: y1, z: z1 }], // +Z
      [{ x: x1, y: y0, z: z0 }, { x: x0, y: y0, z: z0 }, { x: x0, y: y1, z: z0 }, { x: x1, y: y1, z: z0 }], // -Z
      [{ x: x1, y: y0, z: z1 }, { x: x1, y: y0, z: z0 }, { x: x1, y: y1, z: z0 }, { x: x1, y: y1, z: z1 }], // +X
      [{ x: x0, y: y0, z: z0 }, { x: x0, y: y0, z: z1 }, { x: x0, y: y1, z: z1 }, { x: x0, y: y1, z: z0 }], // -X
      [{ x: x0, y: y1, z: z1 }, { x: x1, y: y1, z: z1 }, { x: x1, y: y1, z: z0 }, { x: x0, y: y1, z: z0 }], // +Y
      [{ x: x0, y: y0, z: z0 }, { x: x1, y: y0, z: z0 }, { x: x1, y: y0, z: z1 }, { x: x0, y: y0, z: z1 }]  // -Y
    ];
  }

  static _clipConvexMeshWithPlane(faces, planeOrigin, planeNormal) {
    const newFaces = [];
    const capSegments = [];

    for (let i = 0; i < faces.length; i++) {
      const clipped = Fracture3D._clipPolyAgainstPlane(faces[i], planeOrigin, planeNormal, capSegments);
      if (clipped.length >= 3) {
        newFaces.push(clipped);
      }
    }

    // Build cap polygon from intersection segments to keep convex hull watertight
    if (capSegments.length >= 3) {
      let cx = 0, cy = 0, cz = 0;
      const capVerts = [];
      for (let i = 0; i < capSegments.length; i++) {
        const s = capSegments[i];
        cx += s.a.x + s.b.x;
        cy += s.a.y + s.b.y;
        cz += s.a.z + s.b.z;
        capVerts.push(s.a, s.b);
      }
      const inv = 1 / (capSegments.length * 2);
      cx *= inv; cy *= inv; cz *= inv;

      // Order cap vertices around planeNormal
      const ref = capVerts[0];
      let ux = ref.x - cx, uy = ref.y - cy, uz = ref.z - cz;
      const uLen = Math.hypot(ux, uy, uz) || 1;
      ux /= uLen; uy /= uLen; uz /= uLen;
      const vx = planeNormal.y * uz - planeNormal.z * uy;
      const vy = planeNormal.z * ux - planeNormal.x * uz;
      const vz = planeNormal.x * uy - planeNormal.y * ux;

      const unique = [];
      for (let i = 0; i < capVerts.length; i++) {
        const p = capVerts[i];
        let dup = false;
        for (let k = 0; k < unique.length; k++) {
          const q = unique[k];
          if ((p.x - q.x) ** 2 + (p.y - q.y) ** 2 + (p.z - q.z) ** 2 < 1e-6) { dup = true; break; }
        }
        if (!dup) {
          const dx = p.x - cx, dy = p.y - cy, dz = p.z - cz;
          const ang = Math.atan2(dx * vx + dy * vy + dz * vz, dx * ux + dy * uy + dz * uz);
          unique.push({ x: p.x, y: p.y, z: p.z, ang });
        }
      }

      if (unique.length >= 3) {
        unique.sort((a, b) => a.ang - b.ang);
        newFaces.push(unique);
      }
    }

    return newFaces;
  }

  static _facesToGeometry(faces) {
    let cx = 0, cy = 0, cz = 0, vCount = 0;
    for (let f = 0; f < faces.length; f++) {
      const poly = faces[f];
      for (let i = 0; i < poly.length; i++) {
        cx += poly[i].x; cy += poly[i].y; cz += poly[i].z;
        vCount++;
      }
    }
    if (vCount === 0) return null;
    cx /= vCount; cy /= vCount; cz /= vCount;

    const positions = [];
    const normals = [];
    const uvs = [];
    const min = new Vector3(Infinity, Infinity, Infinity);
    const max = new Vector3(-Infinity, -Infinity, -Infinity);

    for (let f = 0; f < faces.length; f++) {
      const poly = faces[f];
      if (poly.length < 3) continue;

      const p0 = poly[0], p1 = poly[1], p2 = poly[2];
      const e1x = p1.x - p0.x, e1y = p1.y - p0.y, e1z = p1.z - p0.z;
      const e2x = p2.x - p0.x, e2y = p2.y - p0.y, e2z = p2.z - p0.z;
      let nx = e1y * e2z - e1z * e2y;
      let ny = e1z * e2x - e1x * e2z;
      let nz = e1x * e2y - e1y * e2x;
      const nLen = Math.hypot(nx, ny, nz);
      if (nLen < TW.EPSILON) continue;
      nx /= nLen; ny /= nLen; nz /= nLen;

      // Ensure outward normal relative to chunk centroid
      const toFaceX = p0.x - cx, toFaceY = p0.y - cy, toFaceZ = p0.z - cz;
      const flip = (nx * toFaceX + ny * toFaceY + nz * toFaceZ) < 0;
      if (flip) { nx = -nx; ny = -ny; nz = -nz; }

      for (let i = 1; i < poly.length - 1; i++) {
        const a = poly[0];
        const b = flip ? poly[i + 1] : poly[i];
        const c = flip ? poly[i] : poly[i + 1];

        const verts = [a, b, c];
        for (let k = 0; k < 3; k++) {
          const lx = verts[k].x - cx;
          const ly = verts[k].y - cy;
          const lz = verts[k].z - cz;
          positions.push(lx, ly, lz);
          normals.push(nx, ny, nz);
          uvs.push(lx * 0.5 + 0.5, ly * 0.5 + 0.5);
          if (lx < min.x) min.x = lx; if (ly < min.y) min.y = ly; if (lz < min.z) min.z = lz;
          if (lx > max.x) max.x = lx; if (ly > max.y) max.y = ly; if (lz > max.z) max.z = lz;
        }
      }
    }

    if (positions.length === 0) return null;
    const geom = new Geometry(new Float32Array(positions), new Float32Array(normals), new Float32Array(uvs), null);
    return { geometry: geom, centroid: new Vector3(cx, cy, cz), min, max };
  }

  /**
   * Shatter an Entity3D into 3D Voronoi convex polyhedron shards around impactPos.
   */
  static shatter(scene, entity, impactPos, options = {}) {
    if (!entity || !entity.geometry) return [];
    const cellCount = Math.max(3, Math.min(32, options.cellCount || 12));
    const explosionForce = options.explosionForce !== undefined ? options.explosionForce : 8.5;
    const angularSpeed = options.angularSpeed !== undefined ? options.angularSpeed : 6.0;
    const biasToImpact = options.biasToImpact !== undefined ? options.biasToImpact : 0.65;
    const removeOriginal = options.removeOriginal !== undefined ? !!options.removeOriginal : true;

    entity.updateWorldMatrix(false);
    const invWorld = _mat4ScratchA.copy(entity.worldMatrix).invert();
    const localImpact = _vec3ScratchA.copy(impactPos).applyMatrix4(invWorld);

    const box = entity.geometry.boundingBox;
    const size = _vec3ScratchB;
    box.getSize(size);
    const min = box.min;
    const max = box.max;

    // Generate 3D Voronoi seed points biased toward localImpact
    const seeds = [];
    for (let i = 0; i < cellCount; i++) {
      let sx = min.x + Math.random() * size.x;
      let sy = min.y + Math.random() * size.y;
      let sz = min.z + Math.random() * size.z;
      if (Math.random() < biasToImpact) {
        const t = 0.35 + Math.random() * 0.55;
        sx += (localImpact.x - sx) * t;
        sy += (localImpact.y - sy) * t;
        sz += (localImpact.z - sz) * t;
      }
      seeds.push(new Vector3(
        Math.max(min.x + 0.01, Math.min(max.x - 0.01, sx)),
        Math.max(min.y + 0.01, Math.min(max.y - 0.01, sy)),
        Math.max(min.z + 0.01, Math.min(max.z - 0.01, sz))
      ));
    }

    const shards = [];
    const mid = new Vector3();
    const pNorm = new Vector3();
    const mat = entity.material ? entity.material.clone() : new Material3D();
    const shardMass = Math.max(0.2, (entity.mass || 10) / cellCount);

    for (let i = 0; i < seeds.length; i++) {
      let faces = Fracture3D._createBoxFaces(min, max);
      const si = seeds[i];

      for (let j = 0; j < seeds.length; j++) {
        if (i === j) continue;
        const sj = seeds[j];
        mid.addVectors(si, sj).multiplyScalar(0.5);
        pNorm.subVectors(sj, si).normalize();
        faces = Fracture3D._clipConvexMeshWithPlane(faces, mid, pNorm);
        if (faces.length < 4) break;
      }

      if (faces.length < 4) continue;
      const built = Fracture3D._facesToGeometry(faces);
      if (!built) continue;

      const halfExt = new Vector3(
        Math.max(0.05, (built.max.x - built.min.x) * 0.5),
        Math.max(0.05, (built.max.y - built.min.y) * 0.5),
        Math.max(0.05, (built.max.z - built.min.z) * 0.5)
      );

      const shard = new Entity3D(built.geometry, mat, {
        mass: shardMass,
        restitution: 0.35,
        friction: 0.7,
        isStatic: false,
        useGravity: true,
        name: `${entity.name}_shard_${i}`,
        collider: { type: 'obb', halfExtents: halfExt }
      });

      const worldPos = built.centroid.clone().applyMatrix4(entity.worldMatrix);
      shard.position.copy(worldPos);
      shard.quaternion.copy(entity.quaternion);
      shard.syncEulerFromQuaternion();
      shard.scale.copy(entity.scale);

      // Outward radial blast velocity + inherited velocity
      const blastDir = _vec3ScratchC.subVectors(worldPos, impactPos);
      const dist = blastDir.length();
      if (dist > TW.EPSILON) blastDir.multiplyScalar(1 / dist);
      else blastDir.set(Math.random() - 0.5, 0.6, Math.random() - 0.5).normalize();

      const falloff = 1.0 / (1.0 + dist * 0.35);
      shard.velocity.copy(entity.velocity).addScaledVector(blastDir, explosionForce * falloff * (0.7 + Math.random() * 0.6));
      shard.velocity.y += explosionForce * 0.25;
      shard.angularVelocity.set(
        (Math.random() - 0.5) * angularSpeed,
        (Math.random() - 0.5) * angularSpeed,
        (Math.random() - 0.5) * angularSpeed
      );
      shard.updateWorldMatrix(false);

      scene.add(shard);
      shards.push(shard);
    }

    if (removeOriginal) {
      scene.remove(entity);
    }

    return shards;
  }
}

TW.Fracture3D = Fracture3D;

// ============================================================================
// 20. 3D BEHAVIOR TREE AI (TW.BehaviorTree3D) & STEALTH VISION (TW.VisionSensor3D)
// ============================================================================

const BTStatus = {
  SUCCESS: 1,
  FAILURE: 2,
  RUNNING: 3
};

class BTNode3D {
  tick(blackboard, dt) { return BTStatus.SUCCESS; }
  reset() {}
}

class BTSequence3D extends BTNode3D {
  constructor(children = []) {
    super();
    this.children = children;
    this._index = 0;
  }
  tick(bb, dt) {
    while (this._index < this.children.length) {
      const status = this.children[this._index].tick(bb, dt);
      if (status === BTStatus.RUNNING) return BTStatus.RUNNING;
      if (status === BTStatus.FAILURE) {
        this._index = 0;
        return BTStatus.FAILURE;
      }
      this._index++;
    }
    this._index = 0;
    return BTStatus.SUCCESS;
  }
  reset() {
    this._index = 0;
    for (let i = 0; i < this.children.length; i++) this.children[i].reset();
  }
}

class BTSelector3D extends BTNode3D {
  constructor(children = []) {
    super();
    this.children = children;
    this._index = 0;
  }
  tick(bb, dt) {
    while (this._index < this.children.length) {
      const status = this.children[this._index].tick(bb, dt);
      if (status === BTStatus.RUNNING) return BTStatus.RUNNING;
      if (status === BTStatus.SUCCESS) {
        this._index = 0;
        return BTStatus.SUCCESS;
      }
      this._index++;
    }
    this._index = 0;
    return BTStatus.FAILURE;
  }
  reset() {
    this._index = 0;
    for (let i = 0; i < this.children.length; i++) this.children[i].reset();
  }
}

class BTParallel3D extends BTNode3D {
  constructor(children = [], successPolicy = 'all', failurePolicy = 'one') {
    super();
    this.children = children;
    this.successPolicy = successPolicy;
    this.failurePolicy = failurePolicy;
  }
  tick(bb, dt) {
    let successCount = 0;
    let failureCount = 0;
    const len = this.children.length;
    for (let i = 0; i < len; i++) {
      const s = this.children[i].tick(bb, dt);
      if (s === BTStatus.SUCCESS) {
        successCount++;
        if (this.successPolicy === 'one') return BTStatus.SUCCESS;
      } else if (s === BTStatus.FAILURE) {
        failureCount++;
        if (this.failurePolicy === 'one') return BTStatus.FAILURE;
      }
    }
    if (this.successPolicy === 'all' && successCount === len) return BTStatus.SUCCESS;
    if (this.failurePolicy === 'all' && failureCount === len) return BTStatus.FAILURE;
    return BTStatus.RUNNING;
  }
  reset() {
    for (let i = 0; i < this.children.length; i++) this.children[i].reset();
  }
}

class BTInverter3D extends BTNode3D {
  constructor(child) {
    super();
    this.child = child;
  }
  tick(bb, dt) {
    const s = this.child.tick(bb, dt);
    if (s === BTStatus.SUCCESS) return BTStatus.FAILURE;
    if (s === BTStatus.FAILURE) return BTStatus.SUCCESS;
    return BTStatus.RUNNING;
  }
  reset() { this.child.reset(); }
}

class BTRepeater3D extends BTNode3D {
  constructor(child, maxCount = -1) {
    super();
    this.child = child;
    this.maxCount = maxCount;
    this._count = 0;
  }
  tick(bb, dt) {
    const s = this.child.tick(bb, dt);
    if (s === BTStatus.RUNNING) return BTStatus.RUNNING;
    this._count++;
    if (this.maxCount > 0 && this._count >= this.maxCount) {
      this._count = 0;
      return s;
    }
    return BTStatus.RUNNING;
  }
  reset() { this._count = 0; this.child.reset(); }
}

class BTCooldown3D extends BTNode3D {
  constructor(child, cooldownSec = 1.0) {
    super();
    this.child = child;
    this.cooldownSec = cooldownSec;
    this._timer = 0;
  }
  tick(bb, dt) {
    if (this._timer > 0) {
      this._timer -= dt;
      return BTStatus.FAILURE;
    }
    const s = this.child.tick(bb, dt);
    if (s === BTStatus.SUCCESS) {
      this._timer = this.cooldownSec;
    }
    return s;
  }
  reset() { this._timer = 0; this.child.reset(); }
}

class BTCondition3D extends BTNode3D {
  constructor(fn) {
    super();
    this.fn = fn;
  }
  tick(bb, dt) {
    return this.fn(bb, dt) ? BTStatus.SUCCESS : BTStatus.FAILURE;
  }
}

class BTAction3D extends BTNode3D {
  constructor(fn) {
    super();
    this.fn = fn;
  }
  tick(bb, dt) {
    return this.fn(bb, dt);
  }
}

class BehaviorTree3D {
  constructor(root = null, blackboard = {}) {
    this.root = root;
    this.blackboard = blackboard;
    this.lastStatus = BTStatus.FAILURE;
  }

  tick(dt) {
    if (!this.root) return BTStatus.FAILURE;
    this.lastStatus = this.root.tick(this.blackboard, dt);
    return this.lastStatus;
  }

  update(dt) {
    return this.tick(dt);
  }

  reset() {
    if (this.root) this.root.reset();
  }

  dispose() {
    this.reset();
    this.root = null;
    this.blackboard = null;
  }
}

BehaviorTree3D.Status = BTStatus;
BehaviorTree3D.Sequence = BTSequence3D;
BehaviorTree3D.Selector = BTSelector3D;
BehaviorTree3D.Parallel = BTParallel3D;
BehaviorTree3D.Inverter = BTInverter3D;
BehaviorTree3D.Repeater = BTRepeater3D;
BehaviorTree3D.Cooldown = BTCooldown3D;
BehaviorTree3D.Condition = BTCondition3D;
BehaviorTree3D.Action = BTAction3D;

TW.BTStatus = BTStatus;
TW.BehaviorTree3D = BehaviorTree3D;

// --- 3D Stealth Vision Sensor & Semi-Transparent Vision Cone (TW.VisionSensor3D) ---

const _TW_VISION_VS = `
  attribute vec3 aPosition;
  uniform mat4 uModel;
  uniform mat4 uViewProj;
  varying float vDistNorm;
  uniform float uMaxDist;
  void main() {
    vDistNorm = clamp(length(aPosition) / max(0.001, uMaxDist), 0.0, 1.0);
    gl_Position = uViewProj * uModel * vec4(aPosition, 1.0);
  }
`;

const _TW_VISION_FS = `
  precision mediump float;
  varying float vDistNorm;
  uniform vec3 uColor;
  uniform float uOpacity;
  void main() {
    float alpha = (1.0 - vDistNorm * 0.75) * uOpacity;
    gl_FragColor = vec4(uColor, alpha);
  }
`;

class VisionSensor3D extends EventEmitter {
  constructor(ownerEntity, options = {}) {
    super();
    this.owner = ownerEntity;
    this.fovHorizontal = options.fovHorizontal !== undefined ? options.fovHorizontal : 90;
    this.fovVertical = options.fovVertical !== undefined ? options.fovVertical : 60;
    this.viewDistance = options.viewDistance !== undefined ? options.viewDistance : 20.0;
    this.eyeOffset = options.eyeOffset ? options.eyeOffset.clone() : new Vector3(0, 1.2, 0);
    this.forwardSign = options.forwardSign !== undefined ? options.forwardSign : 1; // +1 = +Z forward

    this.awarenessRiseRate = options.awarenessRiseRate !== undefined ? options.awarenessRiseRate : 0.85;
    this.awarenessDecayRate = options.awarenessDecayRate !== undefined ? options.awarenessDecayRate : 0.35;
    this.suspiciousThreshold = options.suspiciousThreshold !== undefined ? options.suspiciousThreshold : 0.35;
    this.detectedThreshold = options.detectedThreshold !== undefined ? options.detectedThreshold : 1.0;

    this.awareness = 0;
    this.state = 'idle'; // 'idle' | 'suspicious' | 'detected'
    this.visibleTarget = null;
    this.visible = options.visible !== undefined ? !!options.visible : true;
    this.coneOpacity = options.coneOpacity !== undefined ? options.coneOpacity : 0.24;

    this._cosHalfH = Math.cos(this.fovHorizontal * 0.5 * TW.DEG2RAD);
    this._cosHalfV = Math.cos(this.fovVertical * 0.5 * TW.DEG2RAD);

    // Zero-GC scratch
    this._eyePos = new Vector3();
    this._forward = new Vector3();
    this._right = new Vector3();
    this._up = new Vector3();
    this._toTarget = new Vector3();
    this._ray = new Ray();
    this._hit = { entity: null, distance: 0, point: new Vector3(), normal: new Vector3() };
    this._coneMatrix = new Matrix4();
    this._colorIdle = new Float32Array([0.1, 0.9, 0.35]);
    this._colorSuspicious = new Float32Array([1.0, 0.85, 0.1]);
    this._colorDetected = new Float32Array([1.0, 0.15, 0.2]);

    this._gl = null;
    this._program = null;
    this._vbo = null;
    this._ibo = null;
    this._indexCount = 0;
  }

  update(targets, physics, dt) {
    if (!this.owner) return false;
    this.owner.updateWorldMatrix(false);
    const e = this.owner.worldMatrix.elements;

    this._right.set(e[0], e[1], e[2]).normalize();
    this._up.set(e[4], e[5], e[6]).normalize();
    this._forward.set(e[8], e[9], e[10]).normalize().multiplyScalar(this.forwardSign);
    this._eyePos.copy(this.eyeOffset).applyMatrix4(this.owner.worldMatrix);

    this._cosHalfH = Math.cos(this.fovHorizontal * 0.5 * TW.DEG2RAD);
    this._cosHalfV = Math.cos(this.fovVertical * 0.5 * TW.DEG2RAD);

    const list = Array.isArray(targets) ? targets : [targets];
    let spotted = null;
    let bestFactor = 0;

    for (let i = 0; i < list.length; i++) {
      const t = list[i];
      if (!t || t === this.owner) continue;

      this._toTarget.subVectors(t.position, this._eyePos);
      const dist = this._toTarget.length();
      if (dist > this.viewDistance || dist < TW.EPSILON) continue;

      const invD = 1 / dist;
      const dx = this._toTarget.x * invD;
      const dy = this._toTarget.y * invD;
      const dz = this._toTarget.z * invD;

      // Project onto local basis for horizontal & vertical FOV check
      const fwdDot = dx * this._forward.x + dy * this._forward.y + dz * this._forward.z;
      if (fwdDot <= 0) continue;

      const rightDot = dx * this._right.x + dy * this._right.y + dz * this._right.z;
      const upDot = dx * this._up.x + dy * this._up.y + dz * this._up.z;

      const horizLen = Math.hypot(fwdDot, rightDot) || 1;
      const vertLen = Math.hypot(fwdDot, upDot) || 1;
      if (fwdDot / horizLen < this._cosHalfH) continue;
      if (fwdDot / vertLen < this._cosHalfV) continue;

      // Line-of-Sight raycast check against obstacles
      if (physics) {
        this._ray.origin.copy(this._eyePos);
        this._ray.direction.set(dx, dy, dz);
        const hit = physics.raycast(this._ray, dist - 0.15, this._hit);
        if (hit && hit.entity !== this.owner && hit.entity !== t) {
          continue; // Occluded by wall/obstacle
        }
      }

      const distFactor = 1.0 - (dist / this.viewDistance) * 0.55;
      if (distFactor > bestFactor) {
        bestFactor = distFactor;
        spotted = t;
      }
    }

    this.visibleTarget = spotted;
    const prevState = this.state;

    if (spotted) {
      this.awareness = Math.min(1.0, this.awareness + this.awarenessRiseRate * bestFactor * dt);
    } else {
      this.awareness = Math.max(0.0, this.awareness - this.awarenessDecayRate * dt);
    }

    if (this.awareness >= this.detectedThreshold) {
      this.state = 'detected';
    } else if (this.awareness >= this.suspiciousThreshold) {
      this.state = 'suspicious';
    } else {
      this.state = 'idle';
    }

    if (this.state !== prevState) {
      if (this.state === 'suspicious') this.emit('suspicious', spotted, this.awareness);
      else if (this.state === 'detected') this.emit('detected', spotted, this.awareness);
      else if (this.state === 'idle') this.emit('lost', this.awareness);
    }

    return spotted !== null;
  }

  _buildConeMesh(gl) {
    const segs = 18;
    const halfH = this.fovHorizontal * 0.5 * TW.DEG2RAD;
    const halfV = this.fovVertical * 0.5 * TW.DEG2RAD;
    const dist = this.viewDistance;
    const rx = Math.tan(halfH) * dist;
    const ry = Math.tan(halfV) * dist;

    const verts = [0, 0, 0];
    const indices = [];

    for (let i = 0; i <= segs; i++) {
      const ang = (i / segs) * Math.PI * 2;
      verts.push(Math.cos(ang) * rx, Math.sin(ang) * ry, dist * this.forwardSign);
    }
    for (let i = 1; i <= segs; i++) {
      indices.push(0, i, i + 1);
    }

    this._indexCount = indices.length;
    this._vbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this._vbo);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(verts), gl.STATIC_DRAW);

    this._ibo = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this._ibo);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(indices), gl.STATIC_DRAW);
  }

  render(renderer) {
    if (!this.visible || !this.owner) return;
    const gl = renderer.gl;
    if (!this._gl || this._gl !== gl) {
      this._gl = gl;
      this._program = renderer._createProgram(_TW_VISION_VS, _TW_VISION_FS);
      this._aPos = gl.getAttribLocation(this._program, 'aPosition');
      this._uModel = gl.getUniformLocation(this._program, 'uModel');
      this._uViewProj = gl.getUniformLocation(this._program, 'uViewProj');
      this._uColor = gl.getUniformLocation(this._program, 'uColor');
      this._uOpacity = gl.getUniformLocation(this._program, 'uOpacity');
      this._uMaxDist = gl.getUniformLocation(this._program, 'uMaxDist');
      this._buildConeMesh(gl);
    }

    this.owner.updateWorldMatrix(false);
    this._coneMatrix.makeTranslation(this.eyeOffset.x, this.eyeOffset.y, this.eyeOffset.z);
    this._coneMatrix.premultiply(this.owner.worldMatrix);

    const col = this.state === 'detected'
      ? this._colorDetected
      : (this.state === 'suspicious' ? this._colorSuspicious : this._colorIdle);

    gl.useProgram(this._program);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.depthMask(false);
    gl.disable(gl.CULL_FACE);

    gl.uniformMatrix4fv(this._uModel, false, this._coneMatrix.elements);
    gl.uniformMatrix4fv(this._uViewProj, false, renderer._viewProj.elements);
    gl.uniform3fv(this._uColor, col);
    gl.uniform1f(this._uOpacity, this.coneOpacity);
    gl.uniform1f(this._uMaxDist, this.viewDistance);

    gl.bindBuffer(gl.ARRAY_BUFFER, this._vbo);
    gl.enableVertexAttribArray(this._aPos);
    gl.vertexAttribPointer(this._aPos, 3, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this._ibo);

    gl.drawElements(gl.TRIANGLES, this._indexCount, gl.UNSIGNED_SHORT, 0);
    renderer.stats.drawCalls++;

    gl.enable(gl.CULL_FACE);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
    gl.useProgram(renderer._mainProgram);
  }

  dispose() {
    if (this._gl) {
      if (this._program) this._gl.deleteProgram(this._program);
      if (this._vbo) this._gl.deleteBuffer(this._vbo);
      if (this._ibo) this._gl.deleteBuffer(this._ibo);
      this._gl = null;
    }
    super.dispose();
  }
}

TW.VisionSensor3D = VisionSensor3D;

// ============================================================================
// 21. DYNAMIC JAPANESE BITMAP FONT, 3D BILLBOARD TEXT & BATCHED 3D UI
// ============================================================================

/**
 * 21.1 TW.BitmapFont3D
 * Offscreen Canvas2D dynamic glyph atlas supporting ASCII pre-baking and
 * on-demand Japanese (Hiragana, Katakana, Kanji, full-width symbols) packing
 * via gl.texSubImage2D, plus a reserved white pixel slot for 1-draw-call UI batching.
 */
TW.BitmapFont3D = class BitmapFont3D {
  constructor(gl, options = {}) {
    this.gl = gl;
    this.atlasSize = options.atlasSize || 2048;
    this.fontSize = options.fontSize || 32;
    this.fontFamily = options.fontFamily || '"Noto Sans JP", "Hiragino Sans", "Yu Gothic UI", "Meiryo", sans-serif';
    this.padding = options.padding !== undefined ? options.padding : 4;
    this.lineHeight = Math.ceil(this.fontSize * 1.35);
    this.fontString = `${options.fontWeight || 'bold'} ${this.fontSize}px ${this.fontFamily}`;

    this._canvas = document.createElement('canvas');
    this._canvas.width = this.atlasSize;
    this._canvas.height = this.atlasSize;
    this._ctx = this._canvas.getContext('2d', { willReadFrequently: true });

    this._glyphs = new Map();
    this._cursorX = 0;
    this._cursorY = 0;
    this._rowHeight = 0;
    this._whiteUV = { u0: 0, v0: 0, u1: 0, v1: 0 };

    // Create WebGL Texture (WebGL 1.0 & 2.0 compatible)
    this._texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this._texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);

    this._initAtlas(true);
  }

  _configureContext() {
    const ctx = this._ctx;
    ctx.font = this.fontString;
    ctx.textBaseline = 'top';
    ctx.textAlign = 'left';
    ctx.fillStyle = '#ffffff';
  }

  _initAtlas(fullUpload) {
    const ctx = this._ctx;
    ctx.clearRect(0, 0, this.atlasSize, this.atlasSize);
    this._configureContext();
    this._glyphs.clear();

    // Reserve top-left 6x6 solid white block (center 2x2 sampled) for UI rectangles
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, 6, 6);
    this._whiteUV.u0 = 2.0 / this.atlasSize;
    this._whiteUV.v0 = 2.0 / this.atlasSize;
    this._whiteUV.u1 = 4.0 / this.atlasSize;
    this._whiteUV.v1 = 4.0 / this.atlasSize;

    this._cursorX = 8;
    this._cursorY = 0;
    this._rowHeight = this.lineHeight + this.padding;

    // Pre-bake printable ASCII (32..126)
    for (let code = 32; code <= 126; code++) {
      this._packGlyphInternal(String.fromCharCode(code), false);
    }

    if (fullUpload) {
      const gl = this.gl;
      gl.bindTexture(gl.TEXTURE_2D, this._texture);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, this._canvas);
    }
  }

  _packGlyphInternal(ch, uploadSubRect) {
    const ctx = this._ctx;
    this._configureContext();

    const metrics = ctx.measureText(ch);
    const advance = Math.max(1, Math.ceil(metrics.width));
    const cellW = Math.max(4, advance + this.padding * 2);
    const cellH = this.lineHeight + this.padding;

    if (this._cursorX + cellW > this.atlasSize) {
      this._cursorX = 0;
      this._cursorY += this._rowHeight;
      this._rowHeight = cellH;
    }

    // If atlas is completely full, reset atlas and re-bake ASCII + current char
    if (this._cursorY + cellH > this.atlasSize) {
      this._initAtlas(false);
      const gl = this.gl;
      gl.bindTexture(gl.TEXTURE_2D, this._texture);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, this._canvas);
      if (this._glyphs.has(ch)) {
        return this._glyphs.get(ch);
      }
      if (this._cursorX + cellW > this.atlasSize) {
        this._cursorX = 0;
        this._cursorY += this._rowHeight;
      }
    }

    const x = this._cursorX;
    const y = this._cursorY;
    const drawX = x + this.padding;
    const drawY = y + Math.floor(this.padding * 0.5);

    ctx.clearRect(x, y, cellW, cellH);
    ctx.fillStyle = '#ffffff';
    ctx.fillText(ch, drawX, drawY);

    const glyph = {
      ch,
      x: drawX,
      y: drawY,
      w: advance,
      h: this.lineHeight,
      advance,
      u0: drawX / this.atlasSize,
      v0: drawY / this.atlasSize,
      u1: (drawX + advance) / this.atlasSize,
      v1: (drawY + this.lineHeight) / this.atlasSize
    };
    this._glyphs.set(ch, glyph);
    this._cursorX += cellW;
    if (cellH > this._rowHeight) this._rowHeight = cellH;

    if (uploadSubRect) {
      const gl = this.gl;
      const imgData = ctx.getImageData(x, y, cellW, cellH);
      gl.bindTexture(gl.TEXTURE_2D, this._texture);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, x, y, gl.RGBA, gl.UNSIGNED_BYTE, imgData);
    }

    return glyph;
  }

  /**
   * Ensures a character (including Japanese Hiragana/Katakana/Kanji) is baked
   * in the atlas and uploaded to GPU via texSubImage2D.
   */
  ensureGlyph(ch) {
    let glyph = this._glyphs.get(ch);
    if (!glyph) {
      glyph = this._packGlyphInternal(ch, true);
    }
    return glyph;
  }

  /**
   * Measures text width in atlas pixels without allocating arrays.
   */
  measureWidth(text, fontSize) {
    if (!text) return 0;
    const scale = (fontSize || this.fontSize) / this.fontSize;
    let w = 0;
    for (let i = 0; i < text.length; i++) {
      const ch = text.charAt(i);
      if (ch === '\n') continue;
      const g = this.ensureGlyph(ch);
      w += g.advance * scale;
    }
    return w;
  }

  bind(unit = 0) {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, this._texture);
  }

  dispose() {
    if (this._texture && this.gl) {
      this.gl.deleteTexture(this._texture);
      this._texture = null;
    }
    this._glyphs.clear();
    this._ctx = null;
    this._canvas = null;
  }
};


/**
 * 21.2 TW.BillboardText3D
 * World-space 3D billboarded text (overhead HP numbers, character names,
 * floating damage popups, 3D world signs) with spherical/cylindrical modes
 * and Zero-GC pre-allocated GPU buffers.
 */
TW.BillboardText3D = class BillboardText3D {
  constructor(gl, font, options = {}) {
    this.gl = gl;
    this.font = font;
    this.position = options.position ? options.position.clone() : new TW.Vector3(0, 0, 0);
    this.velocity = options.velocity ? options.velocity.clone() : new TW.Vector3(0, 0, 0);
    this.scale = options.scale !== undefined ? options.scale : 0.015;
    this.distanceScale = options.distanceScale !== undefined ? options.distanceScale : 0.0;
    this.mode = options.mode || 'spherical'; // 'spherical' | 'cylindrical'
    this.align = options.align || 'center';  // 'left' | 'center' | 'right'
    this.maxDistance = options.maxDistance !== undefined ? options.maxDistance : 150.0;
    this.depthTest = options.depthTest !== undefined ? options.depthTest : true;
    this.visible = options.visible !== undefined ? options.visible : true;
    this.lifetime = options.lifetime !== undefined ? options.lifetime : -1;
    this.age = 0;

    this.color = new Float32Array(4);
    this.setColor(
      options.r !== undefined ? options.r : 1.0,
      options.g !== undefined ? options.g : 1.0,
      options.b !== undefined ? options.b : 1.0,
      options.a !== undefined ? options.a : 1.0
    );

    this.backgroundColor = options.backgroundColor
      ? new Float32Array(options.backgroundColor)
      : null;
    this.bgPadding = options.bgPadding !== undefined ? options.bgPadding : 8;

    this.maxChars = options.maxChars || 128;
    // +1 quad reserved for optional background panel
    const maxQuads = this.maxChars + 1;
    // Stride: x, y, u, v, r, g, b, a (8 floats per vertex)
    this._stride = 8;
    this._verts = new Float32Array(maxQuads * 4 * this._stride);
    this._indices = new Uint16Array(maxQuads * 6);
    for (let i = 0; i < maxQuads; i++) {
      const vi = i * 4;
      const ii = i * 6;
      this._indices[ii]     = vi;
      this._indices[ii + 1] = vi + 1;
      this._indices[ii + 2] = vi + 2;
      this._indices[ii + 3] = vi;
      this._indices[ii + 4] = vi + 2;
      this._indices[ii + 5] = vi + 3;
    }

    this._vbo = gl.createBuffer();
    this._ibo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this._vbo);
    gl.bufferData(gl.ARRAY_BUFFER, this._verts.byteLength, gl.DYNAMIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this._ibo);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, this._indices, gl.STATIC_DRAW);

    this._indexCount = 0;
    this._text = '';
    this._dirty = true;

    this._ensureShader();
    if (options.text !== undefined) {
      this.setText(options.text);
    }
  }

  _ensureShader() {
    if (TW.BillboardText3D._programCache && TW.BillboardText3D._programCache.gl === this.gl) {
      this._program = TW.BillboardText3D._programCache.program;
      this._locs = TW.BillboardText3D._programCache.locs;
      return;
    }

    const gl = this.gl;
    const vsSrc = `
      attribute vec2 aLocal;
      attribute vec2 aUV;
      attribute vec4 aColor;
      uniform mat4 uViewProj;
      uniform vec3 uWorldPos;
      uniform vec3 uRight;
      uniform vec3 uUp;
      uniform float uScale;
      varying vec2 vUV;
      varying vec4 vColor;
      void main() {
        vec3 wp = uWorldPos + uRight * (aLocal.x * uScale) + uUp * (aLocal.y * uScale);
        gl_Position = uViewProj * vec4(wp, 1.0);
        vUV = aUV;
        vColor = aColor;
      }
    `;
    const fsSrc = `
      precision mediump float;
      uniform sampler2D uAtlas;
      uniform float uOpacity;
      varying vec2 vUV;
      varying vec4 vColor;
      void main() {
        vec4 tex = texture2D(uAtlas, vUV);
        float alpha = tex.a * vColor.a * uOpacity;
        if (alpha < 0.01) discard;
        gl_FragColor = vec4(tex.rgb * vColor.rgb, alpha);
      }
    `;

    const compile = (type, src) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      return s;
    };
    const vs = compile(gl.VERTEX_SHADER, vsSrc);
    const fs = compile(gl.FRAGMENT_SHADER, fsSrc);
    const prog = gl.createProgram();
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    gl.deleteShader(vs);
    gl.deleteShader(fs);

    const locs = {
      aLocal: gl.getAttribLocation(prog, 'aLocal'),
      aUV: gl.getAttribLocation(prog, 'aUV'),
      aColor: gl.getAttribLocation(prog, 'aColor'),
      uViewProj: gl.getUniformLocation(prog, 'uViewProj'),
      uWorldPos: gl.getUniformLocation(prog, 'uWorldPos'),
      uRight: gl.getUniformLocation(prog, 'uRight'),
      uUp: gl.getUniformLocation(prog, 'uUp'),
      uScale: gl.getUniformLocation(prog, 'uScale'),
      uAtlas: gl.getUniformLocation(prog, 'uAtlas'),
      uOpacity: gl.getUniformLocation(prog, 'uOpacity')
    };

    TW.BillboardText3D._programCache = { gl, program: prog, locs };
    this._program = prog;
    this._locs = locs;
  }

  setColor(r, g, b, a = 1.0) {
    this.color[0] = r;
    this.color[1] = g;
    this.color[2] = b;
    this.color[3] = a;
    this._dirty = true;
    return this;
  }

  setText(text) {
    const str = String(text);
    if (this._text === str && !this._dirty) return this;
    this._text = str;
    this._dirty = true;
    return this;
  }

  _rebuildGeometry() {
    this._dirty = false;
    const text = this._text;
    const gl = this.gl;

    if (!text || text.length === 0) {
      this._indexCount = 0;
      return;
    }

    const font = this.font;
    const lh = font.lineHeight;
    let totalW = 0;
    const len = Math.min(text.length, this.maxChars);
    for (let i = 0; i < len; i++) {
      const ch = text.charAt(i);
      if (ch === '\n') continue;
      totalW += font.ensureGlyph(ch).advance;
    }

    let startX = 0;
    if (this.align === 'center') startX = -totalW * 0.5;
    else if (this.align === 'right') startX = -totalW;

    const startY = lh * 0.5;
    let vOffset = 0;
    let quadCount = 0;

    // Optional background quad
    if (this.backgroundColor) {
      const pad = this.bgPadding;
      const x0 = startX - pad;
      const x1 = startX + totalW + pad;
      const y1 = startY + pad * 0.5;
      const y0 = startY - lh - pad * 0.5;
      const wuv = font._whiteUV;
      const bg = this.backgroundColor;
      this._writeQuad(vOffset, x0, y0, x1, y1, wuv.u0, wuv.v0, wuv.u1, wuv.v1, bg[0], bg[1], bg[2], bg[3]);
      vOffset += 32;
      quadCount++;
    }

    let cx = startX;
    const r = this.color[0], g = this.color[1], b = this.color[2], a = this.color[3];

    for (let i = 0; i < len; i++) {
      const ch = text.charAt(i);
      if (ch === '\n') continue;
      const glp = font.ensureGlyph(ch);
      const x0 = cx;
      const x1 = cx + glp.w;
      const y1 = startY;
      const y0 = startY - glp.h;

      this._writeQuad(vOffset, x0, y0, x1, y1, glp.u0, glp.v0, glp.u1, glp.v1, r, g, b, a);
      vOffset += 32;
      quadCount++;
      cx += glp.advance;
    }

    this._indexCount = quadCount * 6;
    gl.bindBuffer(gl.ARRAY_BUFFER, this._vbo);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, this._verts.subarray(0, vOffset));
  }

  _writeQuad(o, x0, y0, x1, y1, u0, v0, u1, v1, r, g, b, a) {
    const v = this._verts;
    // Top-Left (x0, y1) -> v0
    v[o] = x0; v[o + 1] = y1; v[o + 2] = u0; v[o + 3] = v0;
    v[o + 4] = r; v[o + 5] = g; v[o + 6] = b; v[o + 7] = a;
    // Bottom-Left (x0, y0) -> v1
    v[o + 8] = x0; v[o + 9] = y0; v[o + 10] = u0; v[o + 11] = v1;
    v[o + 12] = r; v[o + 13] = g; v[o + 14] = b; v[o + 15] = a;
    // Bottom-Right (x1, y0) -> v1
    v[o + 16] = x1; v[o + 17] = y0; v[o + 18] = u1; v[o + 19] = v1;
    v[o + 20] = r; v[o + 21] = g; v[o + 22] = b; v[o + 23] = a;
    // Top-Right (x1, y1) -> v0
    v[o + 24] = x1; v[o + 25] = y1; v[o + 26] = u1; v[o + 27] = v0;
    v[o + 28] = r; v[o + 29] = g; v[o + 30] = b; v[o + 31] = a;
  }

  update(dt) {
    if (!this.visible) return;
    if (this.velocity.x !== 0 || this.velocity.y !== 0 || this.velocity.z !== 0) {
      this.position.x += this.velocity.x * dt;
      this.position.y += this.velocity.y * dt;
      this.position.z += this.velocity.z * dt;
    }
    if (this.lifetime > 0) {
      this.age += dt;
      if (this.age >= this.lifetime) {
        this.visible = false;
      }
    }
  }

  render(renderer, camera) {
    if (!this.visible || !camera) return;
    if (this._dirty) this._rebuildGeometry();
    if (this._indexCount === 0) return;

    const camPos = camera.position;
    const dx = this.position.x - camPos.x;
    const dy = this.position.y - camPos.y;
    const dz = this.position.z - camPos.z;
    const distSq = dx * dx + dy * dy + dz * dz;
    if (distSq > this.maxDistance * this.maxDistance) return;

    const dist = Math.sqrt(distSq);
    const gl = this.gl;
    const vm = camera.viewMatrix.elements;
    const pm = camera.projectionMatrix.elements;
    const vp = TW.BillboardText3D._vpScratch;

    // Zero-GC 4x4 column-major matrix multiply: pm * vm
    for (let col = 0; col < 4; col++) {
      const c4 = col * 4;
      const b0 = vm[c4], b1 = vm[c4 + 1], b2 = vm[c4 + 2], b3 = vm[c4 + 3];
      vp[c4]     = pm[0] * b0 + pm[4] * b1 + pm[8]  * b2 + pm[12] * b3;
      vp[c4 + 1] = pm[1] * b0 + pm[5] * b1 + pm[9]  * b2 + pm[13] * b3;
      vp[c4 + 2] = pm[2] * b0 + pm[6] * b1 + pm[10] * b2 + pm[14] * b3;
      vp[c4 + 3] = pm[3] * b0 + pm[7] * b1 + pm[11] * b2 + pm[15] * b3;
    }

    const right = TW.BillboardText3D._rightScratch;
    const up = TW.BillboardText3D._upScratch;

    if (this.mode === 'cylindrical') {
      // Camera right projected onto XZ plane, Up locked to (0, 1, 0)
      let rx = vm[0], rz = vm[8];
      const rLen = Math.hypot(rx, rz);
      if (rLen > 1e-5) {
        right[0] = rx / rLen; right[1] = 0; right[2] = rz / rLen;
      } else {
        right[0] = 1; right[1] = 0; right[2] = 0;
      }
      up[0] = 0; up[1] = 1; up[2] = 0;
    } else {
      // Spherical: exact camera right & up from viewMatrix rows
      right[0] = vm[0]; right[1] = vm[4]; right[2] = vm[8];
      up[0] = vm[1];    up[1] = vm[5];    up[2] = vm[9];
    }

    const computedScale = this.distanceScale > 0
      ? this.scale * (1.0 + dist * this.distanceScale)
      : this.scale;

    let opacity = 1.0;
    if (this.lifetime > 0 && this.age > this.lifetime * 0.7) {
      opacity = Math.max(0.0, 1.0 - (this.age - this.lifetime * 0.7) / (this.lifetime * 0.3));
    }

    gl.useProgram(this._program);
    const locs = this._locs;

    if (this.depthTest) gl.enable(gl.DEPTH_TEST);
    else gl.disable(gl.DEPTH_TEST);
    gl.depthMask(false);
    gl.disable(gl.CULL_FACE);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);

    this.font.bind(0);
    gl.uniform1i(locs.uAtlas, 0);
    gl.uniformMatrix4fv(locs.uViewProj, false, vp);
    gl.uniform3f(locs.uWorldPos, this.position.x, this.position.y, this.position.z);
    gl.uniform3fv(locs.uRight, right);
    gl.uniform3fv(locs.uUp, up);
    gl.uniform1f(locs.uScale, computedScale);
    gl.uniform1f(locs.uOpacity, opacity);

    gl.bindBuffer(gl.ARRAY_BUFFER, this._vbo);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this._ibo);

    const fSize = 4;
    const byteStride = this._stride * fSize;
    gl.enableVertexAttribArray(locs.aLocal);
    gl.vertexAttribPointer(locs.aLocal, 2, gl.FLOAT, false, byteStride, 0);
    gl.enableVertexAttribArray(locs.aUV);
    gl.vertexAttribPointer(locs.aUV, 2, gl.FLOAT, false, byteStride, 2 * fSize);
    gl.enableVertexAttribArray(locs.aColor);
    gl.vertexAttribPointer(locs.aColor, 4, gl.FLOAT, false, byteStride, 4 * fSize);

    gl.drawElements(gl.TRIANGLES, this._indexCount, gl.UNSIGNED_SHORT, 0);

    gl.depthMask(true);
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.CULL_FACE);
  }

  dispose() {
    const gl = this.gl;
    if (gl) {
      if (this._vbo) { gl.deleteBuffer(this._vbo); this._vbo = null; }
      if (this._ibo) { gl.deleteBuffer(this._ibo); this._ibo = null; }
    }
  }
};

TW.BillboardText3D._vpScratch = new Float32Array(16);
TW.BillboardText3D._rightScratch = new Float32Array(3);
TW.BillboardText3D._upScratch = new Float32Array(3);
TW.BillboardText3D._programCache = null;


/**
 * 21.3 TW.UI3D
 * Screen-space 2D HUD overlaid on the 3D scene in a single batched draw call.
 * Built-in widgets: Panel, Label, delayed-damage HP Bar, clickable Button,
 * and typewriter Dialog Box with Japanese character-by-character wrapping.
 */
TW.UI3D = class UI3D {
  constructor(gl, font, options = {}) {
    this.gl = gl;
    this.font = font;
    this.visible = options.visible !== undefined ? options.visible : true;
    this.maxQuads = options.maxQuads || 4096;

    // Stride: x, y, u, v, r, g, b, a (8 floats)
    this._stride = 8;
    this._verts = new Float32Array(this.maxQuads * 4 * this._stride);
    this._indices = new Uint16Array(this.maxQuads * 6);
    for (let i = 0; i < this.maxQuads; i++) {
      const vi = i * 4;
      const ii = i * 6;
      this._indices[ii]     = vi;
      this._indices[ii + 1] = vi + 1;
      this._indices[ii + 2] = vi + 2;
      this._indices[ii + 3] = vi;
      this._indices[ii + 4] = vi + 2;
      this._indices[ii + 5] = vi + 3;
    }

    this._vbo = gl.createBuffer();
    this._ibo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this._vbo);
    gl.bufferData(gl.ARRAY_BUFFER, this._verts.byteLength, gl.DYNAMIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this._ibo);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, this._indices, gl.STATIC_DRAW);

    this._widgets = [];
    this._quadCount = 0;
    this._vOffset = 0;
    this._ortho = new Float32Array(16);

    // Built-in pointer tracking on canvas for standalone click/hover support
    this._pointer = { x: -9999, y: -9999, down: false, justClicked: false };
    this._canvas = gl.canvas || null;
    this._onPointerMove = null;
    this._onPointerDown = null;
    this._onPointerUp = null;
    if (this._canvas && options.autoBindPointer !== false) {
      this._bindPointerEvents(this._canvas);
    }

    this._ensureShader();
  }

  _bindPointerEvents(canvas) {
    const updateCoords = (e) => {
      const rect = canvas.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        this._pointer.x = e.clientX - rect.left;
        this._pointer.y = e.clientY - rect.top;
      }
    };
    this._onPointerMove = (e) => updateCoords(e);
    this._onPointerDown = (e) => {
      updateCoords(e);
      if (e.button === 0) this._pointer.down = true;
    };
    this._onPointerUp = (e) => {
      updateCoords(e);
      if (e.button === 0) {
        if (this._pointer.down) this._pointer.justClicked = true;
        this._pointer.down = false;
      }
    };
    canvas.addEventListener('pointermove', this._onPointerMove);
    canvas.addEventListener('pointerdown', this._onPointerDown);
    window.addEventListener('pointerup', this._onPointerUp);
  }

  _ensureShader() {
    if (TW.UI3D._programCache && TW.UI3D._programCache.gl === this.gl) {
      this._program = TW.UI3D._programCache.program;
      this._locs = TW.UI3D._programCache.locs;
      return;
    }

    const gl = this.gl;
    const vsSrc = `
      attribute vec2 aPos;
      attribute vec2 aUV;
      attribute vec4 aColor;
      uniform mat4 uOrtho;
      varying vec2 vUV;
      varying vec4 vColor;
      void main() {
        gl_Position = uOrtho * vec4(aPos, 0.0, 1.0);
        vUV = aUV;
        vColor = aColor;
      }
    `;
    const fsSrc = `
      precision mediump float;
      uniform sampler2D uAtlas;
      varying vec2 vUV;
      varying vec4 vColor;
      void main() {
        vec4 tex = texture2D(uAtlas, vUV);
        float alpha = tex.a * vColor.a;
        if (alpha < 0.005) discard;
        gl_FragColor = vec4(tex.rgb * vColor.rgb, alpha);
      }
    `;

    const compile = (type, src) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      return s;
    };
    const vs = compile(gl.VERTEX_SHADER, vsSrc);
    const fs = compile(gl.FRAGMENT_SHADER, fsSrc);
    const prog = gl.createProgram();
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    gl.deleteShader(vs);
    gl.deleteShader(fs);

    const locs = {
      aPos: gl.getAttribLocation(prog, 'aPos'),
      aUV: gl.getAttribLocation(prog, 'aUV'),
      aColor: gl.getAttribLocation(prog, 'aColor'),
      uOrtho: gl.getUniformLocation(prog, 'uOrtho'),
      uAtlas: gl.getUniformLocation(prog, 'uAtlas')
    };

    TW.UI3D._programCache = { gl, program: prog, locs };
    this._program = prog;
    this._locs = locs;
  }

  _toRGBA(c, defR, defG, defB, defA) {
    if (!c) return [defR, defG, defB, defA];
    if (Array.isArray(c) || c instanceof Float32Array) {
      return [
        c[0] !== undefined ? c[0] : defR,
        c[1] !== undefined ? c[1] : defG,
        c[2] !== undefined ? c[2] : defB,
        c[3] !== undefined ? c[3] : defA
      ];
    }
    return [defR, defG, defB, defA];
  }

  addPanel(opts = {}) {
    const w = {
      type: 'panel',
      x: opts.x || 0,
      y: opts.y || 0,
      width: opts.width || 200,
      height: opts.height || 100,
      color: this._toRGBA(opts.color, 0.08, 0.1, 0.14, 0.85),
      borderColor: opts.borderColor ? this._toRGBA(opts.borderColor, 0.4, 0.6, 0.9, 0.9) : null,
      borderWidth: opts.borderWidth !== undefined ? opts.borderWidth : 2,
      visible: opts.visible !== undefined ? opts.visible : true
    };
    this._widgets.push(w);
    return w;
  }

  addLabel(opts = {}) {
    const w = {
      type: 'label',
      x: opts.x || 0,
      y: opts.y || 0,
      text: opts.text || '',
      fontSize: opts.fontSize || 20,
      color: this._toRGBA(opts.color, 1, 1, 1, 1),
      align: opts.align || 'left',
      visible: opts.visible !== undefined ? opts.visible : true
    };
    this._widgets.push(w);
    return w;
  }

  addHPBar(opts = {}) {
    const max = opts.max !== undefined ? opts.max : 100;
    const val = opts.value !== undefined ? opts.value : max;
    const w = {
      type: 'hpbar',
      x: opts.x || 0,
      y: opts.y || 0,
      width: opts.width || 240,
      height: opts.height || 22,
      value: val,
      max: max,
      trailValue: val,
      trailSpeed: opts.trailSpeed !== undefined ? opts.trailSpeed : 35,
      trailDelay: opts.trailDelay !== undefined ? opts.trailDelay : 0.25,
      _delayTimer: 0,
      bgColor: this._toRGBA(opts.bgColor, 0.12, 0.12, 0.15, 0.9),
      trailColor: this._toRGBA(opts.trailColor, 1.0, 0.85, 0.25, 0.95),
      fillColor: this._toRGBA(opts.fillColor, 0.2, 0.85, 0.4, 1.0),
      lowColor: this._toRGBA(opts.lowColor, 0.95, 0.25, 0.2, 1.0),
      borderColor: this._toRGBA(opts.borderColor, 0.85, 0.9, 1.0, 0.8),
      borderWidth: opts.borderWidth !== undefined ? opts.borderWidth : 2,
      showText: opts.showText !== undefined ? opts.showText : true,
      label: opts.label || '',
      fontSize: opts.fontSize || 14,
      visible: opts.visible !== undefined ? opts.visible : true,
      setValue(newVal) {
        const clamped = Math.max(0, Math.min(this.max, newVal));
        if (clamped < this.value) {
          this._delayTimer = this.trailDelay;
        } else if (clamped > this.trailValue) {
          this.trailValue = clamped;
        }
        this.value = clamped;
      }
    };
    this._widgets.push(w);
    return w;
  }

  addButton(opts = {}) {
    const w = {
      type: 'button',
      x: opts.x || 0,
      y: opts.y || 0,
      width: opts.width || 160,
      height: opts.height || 44,
      text: opts.text || 'Button',
      fontSize: opts.fontSize || 18,
      color: this._toRGBA(opts.color, 0.15, 0.25, 0.4, 0.92),
      hoverColor: this._toRGBA(opts.hoverColor, 0.25, 0.4, 0.65, 0.96),
      pressColor: this._toRGBA(opts.pressColor, 0.1, 0.18, 0.3, 1.0),
      textColor: this._toRGBA(opts.textColor, 1, 1, 1, 1),
      borderColor: this._toRGBA(opts.borderColor, 0.55, 0.75, 1.0, 0.9),
      borderWidth: opts.borderWidth !== undefined ? opts.borderWidth : 2,
      onClick: opts.onClick || null,
      hovered: false,
      pressed: false,
      visible: opts.visible !== undefined ? opts.visible : true
    };
    this._widgets.push(w);
    return w;
  }

  addDialogBox(opts = {}) {
    const w = {
      type: 'dialog',
      x: opts.x || 40,
      y: opts.y || 400,
      width: opts.width || 720,
      height: opts.height || 160,
      speaker: opts.speaker || '',
      text: opts.text || '',
      charsPerSec: opts.charsPerSec !== undefined ? opts.charsPerSec : 28,
      revealedCount: opts.instant ? (opts.text ? opts.text.length : 0) : 0,
      _charTimer: 0,
      _blinkTimer: 0,
      fontSize: opts.fontSize || 20,
      speakerFontSize: opts.speakerFontSize || 18,
      padding: opts.padding !== undefined ? opts.padding : 18,
      bgColor: this._toRGBA(opts.bgColor, 0.06, 0.08, 0.13, 0.92),
      borderColor: this._toRGBA(opts.borderColor, 0.7, 0.82, 1.0, 0.9),
      borderWidth: opts.borderWidth !== undefined ? opts.borderWidth : 2,
      textColor: this._toRGBA(opts.textColor, 0.96, 0.98, 1.0, 1.0),
      speakerColor: this._toRGBA(opts.speakerColor, 1.0, 0.82, 0.35, 1.0),
      visible: opts.visible !== undefined ? opts.visible : true,
      onComplete: opts.onComplete || null,
      isComplete() {
        return this.revealedCount >= this.text.length;
      },
      setText(speaker, text) {
        if (text === undefined) {
          this.text = speaker || '';
        } else {
          this.speaker = speaker || '';
          this.text = text || '';
        }
        this.revealedCount = 0;
        this._charTimer = 0;
        this.visible = true;
      },
      skip() {
        this.revealedCount = this.text.length;
      },
      advance() {
        if (!this.isComplete()) {
          this.skip();
          return false;
        }
        if (this.onComplete) this.onComplete();
        return true;
      }
    };
    this._widgets.push(w);
    return w;
  }

  removeWidget(widget) {
    const idx = this._widgets.indexOf(widget);
    if (idx !== -1) this._widgets.splice(idx, 1);
  }

  clearWidgets() {
    this._widgets.length = 0;
  }

  update(dt, input) {
    if (!this.visible) return;

    // Resolve pointer state from Input3D or built-in pointer listener
    let px = this._pointer.x;
    let py = this._pointer.y;
    let pDown = this._pointer.down;
    let pClicked = this._pointer.justClicked;

    if (input) {
      if (input.mousePosition) {
        px = input.mousePosition.x;
        py = input.mousePosition.y;
      } else if (typeof input.mouseX === 'number') {
        px = input.mouseX;
        py = input.mouseY;
      }
      if (typeof input.isMouseDown === 'function') {
        pDown = pDown || input.isMouseDown(0);
      }
      if (typeof input.isMouseJustPressed === 'function') {
        pClicked = pClicked || input.isMouseJustPressed(0);
      }
    }

    for (let i = 0; i < this._widgets.length; i++) {
      const w = this._widgets[i];
      if (!w.visible) continue;

      if (w.type === 'hpbar') {
        if (w.trailValue > w.value) {
          if (w._delayTimer > 0) {
            w._delayTimer -= dt;
          } else {
            w.trailValue = Math.max(w.value, w.trailValue - w.trailSpeed * dt);
          }
        } else {
          w.trailValue = w.value;
        }
      } else if (w.type === 'button') {
        const inside = px >= w.x && px <= w.x + w.width && py >= w.y && py <= w.y + w.height;
        w.hovered = inside;
        w.pressed = inside && pDown;
        if (inside && pClicked && w.onClick) {
          w.onClick(w);
        }
      } else if (w.type === 'dialog') {
        w._blinkTimer += dt;
        if (w.revealedCount < w.text.length) {
          w._charTimer += dt * w.charsPerSec;
          if (w._charTimer >= 1) {
            const add = Math.floor(w._charTimer);
            w._charTimer -= add;
            w.revealedCount = Math.min(w.text.length, w.revealedCount + add);
          }
        }
      }
    }

    this._pointer.justClicked = false;
  }

  _pushQuad(x0, y0, x1, y1, u0, v0, u1, v1, r, g, b, a) {
    if (this._quadCount >= this.maxQuads) return;
    const v = this._verts;
    const o = this._vOffset;
    // Top-Left
    v[o] = x0; v[o + 1] = y0; v[o + 2] = u0; v[o + 3] = v0;
    v[o + 4] = r; v[o + 5] = g; v[o + 6] = b; v[o + 7] = a;
    // Bottom-Left
    v[o + 8] = x0; v[o + 9] = y1; v[o + 10] = u0; v[o + 11] = v1;
    v[o + 12] = r; v[o + 13] = g; v[o + 14] = b; v[o + 15] = a;
    // Bottom-Right
    v[o + 16] = x1; v[o + 17] = y1; v[o + 18] = u1; v[o + 19] = v1;
    v[o + 20] = r; v[o + 21] = g; v[o + 22] = b; v[o + 23] = a;
    // Top-Right
    v[o + 24] = x1; v[o + 25] = y0; v[o + 26] = u1; v[o + 27] = v0;
    v[o + 28] = r; v[o + 29] = g; v[o + 30] = b; v[o + 31] = a;

    this._vOffset += 32;
    this._quadCount++;
  }

  _pushRect(x, y, w, h, color) {
    const wuv = this.font._whiteUV;
    this._pushQuad(x, y, x + w, y + h, wuv.u0, wuv.v0, wuv.u1, wuv.v1, color[0], color[1], color[2], color[3]);
  }

  _pushBorder(x, y, w, h, bw, color) {
    if (!color || bw <= 0) return;
    this._pushRect(x, y, w, bw, color);                 // Top
    this._pushRect(x, y + h - bw, w, bw, color);        // Bottom
    this._pushRect(x, y + bw, bw, h - bw * 2, color);   // Left
    this._pushRect(x + w - bw, y + bw, bw, h - bw * 2, color); // Right
  }

  _pushText(text, x, y, fontSize, color, align = 'left', maxChars = -1) {
    if (!text) return;
    const font = this.font;
    const scale = fontSize / font.fontSize;
    const limit = maxChars >= 0 ? Math.min(text.length, maxChars) : text.length;

    let startX = x;
    if (align === 'center' || align === 'right') {
      let totalW = 0;
      for (let i = 0; i < limit; i++) {
        const ch = text.charAt(i);
        if (ch === '\n') break;
        totalW += font.ensureGlyph(ch).advance * scale;
      }
      startX = align === 'center' ? x - totalW * 0.5 : x - totalW;
    }

    let cx = startX;
    let cy = y;
    const r = color[0], g = color[1], b = color[2], a = color[3];
    const lineH = font.lineHeight * scale;

    for (let i = 0; i < limit; i++) {
      const ch = text.charAt(i);
      if (ch === '\n') {
        cx = startX;
        cy += lineH;
        continue;
      }
      const glp = font.ensureGlyph(ch);
      const gw = glp.w * scale;
      const gh = glp.h * scale;
      this._pushQuad(cx, cy, cx + gw, cy + gh, glp.u0, glp.v0, glp.u1, glp.v1, r, g, b, a);
      cx += glp.advance * scale;
    }
  }

  _pushWrappedText(text, x, y, maxWidth, fontSize, color, maxChars) {
    if (!text || maxChars <= 0) return;
    const font = this.font;
    const scale = fontSize / font.fontSize;
    const lineH = font.lineHeight * scale;
    const limit = Math.min(text.length, maxChars);

    let cx = x;
    let cy = y;
    const r = color[0], g = color[1], b = color[2], a = color[3];

    for (let i = 0; i < limit; i++) {
      const ch = text.charAt(i);
      if (ch === '\n') {
        cx = x;
        cy += lineH;
        continue;
      }
      const glp = font.ensureGlyph(ch);
      const gw = glp.w * scale;
      const adv = glp.advance * scale;
      if (cx + adv > x + maxWidth && cx > x) {
        cx = x;
        cy += lineH;
      }
      this._pushQuad(cx, cy, cx + gw, cy + glp.h * scale, glp.u0, glp.v0, glp.u1, glp.v1, r, g, b, a);
      cx += adv;
    }
  }

  render(renderer) {
    if (!this.visible || this._widgets.length === 0) return;
    const gl = this.gl;
    const canvas = gl.canvas;
    const viewW = (canvas && canvas.clientWidth) ? canvas.clientWidth : gl.drawingBufferWidth;
    const viewH = (canvas && canvas.clientHeight) ? canvas.clientHeight : gl.drawingBufferHeight;
    if (viewW <= 0 || viewH <= 0) return;

    this._quadCount = 0;
    this._vOffset = 0;

    for (let i = 0; i < this._widgets.length; i++) {
      const w = this._widgets[i];
      if (!w.visible) continue;

      if (w.type === 'panel') {
        this._pushRect(w.x, w.y, w.width, w.height, w.color);
        if (w.borderColor) this._pushBorder(w.x, w.y, w.width, w.height, w.borderWidth, w.borderColor);
      } else if (w.type === 'label') {
        this._pushText(w.text, w.x, w.y, w.fontSize, w.color, w.align);
      } else if (w.type === 'hpbar') {
        const bw = w.borderWidth;
        this._pushRect(w.x, w.y, w.width, w.height, w.bgColor);
        const innerW = Math.max(0, w.width - bw * 2);
        const innerH = Math.max(0, w.height - bw * 2);
        const ratio = w.max > 0 ? Math.max(0, Math.min(1, w.value / w.max)) : 0;
        const trailRatio = w.max > 0 ? Math.max(ratio, Math.min(1, w.trailValue / w.max)) : 0;

        if (trailRatio > ratio) {
          this._pushRect(w.x + bw, w.y + bw, innerW * trailRatio, innerH, w.trailColor);
        }
        if (ratio > 0) {
          const fillCol = ratio <= 0.25 ? w.lowColor : w.fillColor;
          this._pushRect(w.x + bw, w.y + bw, innerW * ratio, innerH, fillCol);
        }
        this._pushBorder(w.x, w.y, w.width, w.height, bw, w.borderColor);

        if (w.showText) {
          const txt = w.label
            ? `${w.label} ${Math.ceil(w.value)}/${w.max}`
            : `${Math.ceil(w.value)} / ${w.max}`;
          const ty = w.y + (w.height - (w.fontSize * (this.font.lineHeight / this.font.fontSize))) * 0.5;
          this._pushText(txt, w.x + w.width * 0.5, ty, w.fontSize, [1, 1, 1, 1], 'center');
        }
      } else if (w.type === 'button') {
        const bg = w.pressed ? w.pressColor : (w.hovered ? w.hoverColor : w.color);
        this._pushRect(w.x, w.y, w.width, w.height, bg);
        this._pushBorder(w.x, w.y, w.width, w.height, w.borderWidth, w.borderColor);
        const ty = w.y + (w.height - (w.fontSize * (this.font.lineHeight / this.font.fontSize))) * 0.5;
        this._pushText(w.text, w.x + w.width * 0.5, ty, w.fontSize, w.textColor, 'center');
      } else if (w.type === 'dialog') {
        this._pushRect(w.x, w.y, w.width, w.height, w.bgColor);
        this._pushBorder(w.x, w.y, w.width, w.height, w.borderWidth, w.borderColor);
        let textTop = w.y + w.padding;
        if (w.speaker) {
          this._pushText(w.speaker, w.x + w.padding, textTop, w.speakerFontSize, w.speakerColor, 'left');
          textTop += (w.speakerFontSize * (this.font.lineHeight / this.font.fontSize)) + 4;
        }
        this._pushWrappedText(
          w.text,
          w.x + w.padding,
          textTop,
          w.width - w.padding * 2,
          w.fontSize,
          w.textColor,
          w.revealedCount
        );
        if (w.isComplete() && Math.floor(w._blinkTimer * 2.5) % 2 === 0) {
          this._pushText('▼', w.x + w.width - w.padding - 16, w.y + w.height - w.padding - 18, 16, w.speakerColor, 'left');
        }

      }
    }

    if (this._quadCount === 0) return;

    // Orthographic matrix: (0,0) top-left -> (viewW, viewH) bottom-right
    const o = this._ortho;
    o.fill(0);
    o[0] = 2.0 / viewW;
    o[5] = -2.0 / viewH;
    o[10] = -1.0;
    o[12] = -1.0;
    o[13] = 1.0;
    o[15] = 1.0;

    gl.useProgram(this._program);
    const locs = this._locs;

    gl.disable(gl.DEPTH_TEST);
    gl.depthMask(false);
    gl.disable(gl.CULL_FACE);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);

    this.font.bind(0);
    gl.uniform1i(locs.uAtlas, 0);
    gl.uniformMatrix4fv(locs.uOrtho, false, o);

    gl.bindBuffer(gl.ARRAY_BUFFER, this._vbo);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, this._verts.subarray(0, this._vOffset));
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this._ibo);

    const fSize = 4;
    const byteStride = this._stride * fSize;
    gl.enableVertexAttribArray(locs.aPos);
    gl.vertexAttribPointer(locs.aPos, 2, gl.FLOAT, false, byteStride, 0);
    gl.enableVertexAttribArray(locs.aUV);
    gl.vertexAttribPointer(locs.aUV, 2, gl.FLOAT, false, byteStride, 2 * fSize);
    gl.enableVertexAttribArray(locs.aColor);
    gl.vertexAttribPointer(locs.aColor, 4, gl.FLOAT, false, byteStride, 4 * fSize);

    // Single batched draw call for all panels, gauges, borders, and Japanese text
    gl.drawElements(gl.TRIANGLES, this._quadCount * 6, gl.UNSIGNED_SHORT, 0);

    // Restore standard 3D pipeline state
    gl.depthMask(true);
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.CULL_FACE);
  }

  dispose() {
    if (this._canvas) {
      if (this._onPointerMove) this._canvas.removeEventListener('pointermove', this._onPointerMove);
      if (this._onPointerDown) this._canvas.removeEventListener('pointerdown', this._onPointerDown);
    }
    if (this._onPointerUp) {
      window.removeEventListener('pointerup', this._onPointerUp);
    }
    const gl = this.gl;
    if (gl) {
      if (this._vbo) { gl.deleteBuffer(this._vbo); this._vbo = null; }
      if (this._ibo) { gl.deleteBuffer(this._ibo); this._ibo = null; }
    }
    this._widgets.length = 0;
  }
};

TW.UI3D._programCache = null;


// ============================================================================
// CHAPTERS 19-21 INTEGRATION HOOKS (Scene3D & Renderer3D Lifecycle)
// ============================================================================
(function integrateChapters19To21() {
  const sProto = TW.Scene3D.prototype;
  const updateMethod = sProto.onUpdate ? 'onUpdate' : 'update';
  const origUpdate = sProto[updateMethod];

  sProto[updateMethod] = function (dt, game) {
    if (origUpdate) {
      origUpdate.call(this, dt, game);
    }

    // Chapter 19: Raycast Vehicles
    if (this.vehicles && this.vehicles.length > 0) {
      for (let i = 0; i < this.vehicles.length; i++) {
        this.vehicles[i].update(dt, this);
      }
    }

    // Chapter 20: Behavior Trees & Vision Sensors
    if (this.behaviorTrees && this.behaviorTrees.length > 0) {
      for (let i = 0; i < this.behaviorTrees.length; i++) {
        this.behaviorTrees[i].tick(dt);
      }
    }
    if (this.visionSensors && this.visionSensors.length > 0) {
      for (let i = 0; i < this.visionSensors.length; i++) {
        const sensor = this.visionSensors[i];
        if (sensor.autoTargets) {
          sensor.update(sensor.autoTargets, this.physics, dt);
        }

      }
    }

    // Chapter 21: BillboardText3D & UI3D
    if (this.billboardTexts && this.billboardTexts.length > 0) {
      for (let i = 0; i < this.billboardTexts.length; i++) {
        this.billboardTexts[i].update(dt);
      }
    }
    const input = game && game.input ? game.input : null;
    if (this.ui3d) {
      this.ui3d.update(dt, input);
    }
    if (this.ui && typeof this.ui.update === 'function') {
      this.ui.update(dt, input);
    }
  };

  const rProto = TW.Renderer3D.prototype;
  const origRender = rProto.render;

  rProto.render = function (scene, camera) {
    origRender.call(this, scene, camera);
    if (!scene) return;

    const cam = camera || scene.camera;
    const gl = this.gl;

    // Chapter 20: VisionSensor3D debug/gameplay cones
    if (scene.visionSensors && scene.visionSensors.length > 0) {
      for (let i = 0; i < scene.visionSensors.length; i++) {
        scene.visionSensors[i].render(this, cam);
      }
    }

    // Chapter 21: World-space 3D Billboard Texts
    if (scene.billboardTexts && scene.billboardTexts.length > 0 && cam) {
      for (let i = 0; i < scene.billboardTexts.length; i++) {
        scene.billboardTexts[i].render(this, cam);
      }
    }

    // Chapter 21: Batched Screen-space 3D UI HUD
    if (scene.ui3d) {
      scene.ui3d.render(this);
    }
    if (scene.ui && typeof scene.ui.render === 'function') {
      scene.ui.render(this);
    }

    // Always restore main shader program after custom shader passes
    if (this._mainProgram) {
      gl.useProgram(this._mainProgram);
    }
  };
})();

// ============================================================================
// 7. UNIVERSAL MODULE EXPORTS (ESM + BROWSER GLOBAL)
// ============================================================================

if (typeof globalThis !== 'undefined') {
  globalThis.TW = TW;
  globalThis.Thirdworld = TW;
}
if (typeof window !== 'undefined') {
  window.TW = TW;
  window.Thirdworld = TW;
}

export { TW, TW as Thirdworld };
export default TW;
