'use strict';

(() => {
  const Atlas = (window.ResearchAtlas = window.ResearchAtlas || {});

  function parseRgb01(csv) {
    const parts = csv.split(',').map(Number);
    return parts.length === 3 ? [parts[0] / 255, parts[1] / 255, parts[2] / 255] : [0.55, 0.79, 0.86];
  }

  function hexToBoostedRgbCsv(hex) {
    const rgb = hex?.match(/[a-f\d]{2}/gi);
    return rgb?.length === 3
      ? rgb.map(v => Math.min(255, Math.round(parseInt(v, 16) * 1.1 + 46))).join(',')
      : '140,201,220';
  }

  function hashSeed(str) {
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 16777619) >>> 0;
    return (h % 10000) / 10000;
  }

  function clamp01(v) {
    return v <= 0 ? 0 : v >= 1 ? 1 : v;
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  function smoothstep(a, b, x) {
    if (b === a) return x >= b ? 1 : 0;
    const t = clamp01((x - a) / (b - a));
    return t * t * (3 - 2 * t);
  }

  function easeInOutCubic(t) {
    t = clamp01(t);
    return t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
  }

  function easeOutCubic(t) {
    t = clamp01(t);
    return 1 - (1 - t) ** 3;
  }

  function easeOutBack(t, s = 1.45) {
    t = clamp01(t);
    const u = t - 1;
    return 1 + (s + 1) * u * u * u + s * u * u;
  }

  function quatNormalize(q) {
    const len = Math.hypot(q[0], q[1], q[2], q[3]) || 1;
    return [q[0] / len, q[1] / len, q[2] / len, q[3] / len];
  }

  function quatMul(a, b) {
    const [ax, ay, az, aw] = a;
    const [bx, by, bz, bw] = b;
    return [
      aw * bx + ax * bw + ay * bz - az * by,
      aw * by - ax * bz + ay * bw + az * bx,
      aw * bz + ax * by - ay * bx + az * bw,
      aw * bw - ax * bx - ay * by - az * bz
    ];
  }

  function quatFromAxisAngle(ax, ay, az, angle) {
    const half = angle * 0.5;
    const s = Math.sin(half);
    return [ax * s, ay * s, az * s, Math.cos(half)];
  }

  // Matches exact view rotation R = Rx(pitch) * Ry(yaw)
  function quatFromYawPitch(yaw, pitch) {
    return quatMul(quatFromAxisAngle(1, 0, 0, pitch), quatFromAxisAngle(0, 1, 0, yaw));
  }

  function quatStep(q, dYaw, dPitch) {
    const angle = Math.hypot(dYaw, dPitch);
    if (angle < 1e-8) return q;
    return quatNormalize(quatMul(quatFromAxisAngle(dPitch / angle, dYaw / angle, 0, angle), q));
  }

  function quatSlerp(a, b, t) {
    let [ax, ay, az, aw] = a;
    let [bx, by, bz, bw] = b;
    let dot = ax * bx + ay * by + az * bz + aw * bw;
    if (dot < 0) {
      dot = -dot;
      bx = -bx;
      by = -by;
      bz = -bz;
      bw = -bw;
    }
    if (dot > 0.9995) {
      return quatNormalize([
        ax + (bx - ax) * t,
        ay + (by - ay) * t,
        az + (bz - az) * t,
        aw + (bw - aw) * t
      ]);
    }
    const theta0 = Math.acos(Math.min(1, dot));
    const theta = theta0 * t;
    const sin0 = Math.sin(theta0);
    const s0 = Math.cos(theta) - (dot * Math.sin(theta)) / sin0;
    const s1 = Math.sin(theta) / sin0;
    return [ax * s0 + bx * s1, ay * s0 + by * s1, az * s0 + bz * s1, aw * s0 + bw * s1];
  }

  function quatAngle(a, b) {
    const dot = Math.min(1, Math.abs(a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3]));
    return 2 * Math.acos(dot);
  }

  // Row-major 3x3 view rotation matrix: row0 = camRight, row1 = camUp, row2 = camFront
  function quatToMatrix(q) {
    const [x, y, z, w] = q;
    const xx = x * x, yy = y * y, zz = z * z;
    const xy = x * y, xz = x * z, yz = y * z;
    const wx = w * x, wy = w * y, wz = w * z;
    return [
      1 - 2 * (yy + zz), 2 * (xy - wz),     2 * (xz + wy),
      2 * (xy + wz),     1 - 2 * (xx + zz), 2 * (yz - wx),
      2 * (xz - wy),     2 * (yz + wx),     1 - 2 * (xx + yy)
    ];
  }

  function sampleQuadBezier(a, c, b, steps) {
    const pts = [];
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const u = 1 - t;
      pts.push({
        x: u * u * a.x + 2 * u * t * c.x + t * t * b.x,
        y: u * u * a.y + 2 * u * t * c.y + t * t * b.y
      });
    }
    return pts;
  }

  // Unified 3D arch control point for cross-paper arcs (shared by live overview and ghostGalaxy flyby).
  // Arches cleanly upward along +Y on horizontal disks and bows radially outward on vertical towers.
  function paperArcControlPoint(a, b) {
    const mx = (a.x + b.x) * 0.5;
    const my = (a.y + b.y) * 0.5;
    const mz = (a.z + b.z) * 0.5;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const dz = b.z - a.z;
    const dist = Math.hypot(dx, dy, dz);
    const horiz = Math.hypot(dx, dz);
    let ox = mx;
    let oz = mz;
    const olen = Math.hypot(ox, oz);
    if (olen < 0.08) {
      if (horiz > 1e-4) {
        const sgn = dx > 0 || (dx === 0 && dz >= 0) ? 1 : -1;
        ox = (-dz / horiz) * sgn;
        oz = (dx / horiz) * sgn;
      } else {
        ox = 1;
        oz = 0;
      }
    } else {
      ox /= olen;
      oz /= olen;
    }
    const verticality = dist > 1e-4 ? Math.abs(dy) / dist : 0;
    const archY = Math.min(0.36, 0.07 + horiz * 0.24) * (1 - 0.55 * verticality);
    const archOut = Math.min(0.34, 0.04 + dist * (0.14 + 0.16 * verticality));
    return {
      x: mx + ox * archOut,
      y: my + archY,
      z: mz + oz * archOut
    };
  }

  const IDLE_FX = {
    active: false,
    mode: null,
    warp: 0,
    warpChroma: 0,
    warpFlash: 0,
    warpCenter: null,
    warpLateral: { x: 0, y: 0 },
    fovStretch: 0,
    focalBlend: null,
    skyScale: 1,
    skyBoost: 0,
    ghostGalaxyAlpha: 0,
    ghostArcAlpha: 0,
    ghostTargetAlpha: 0,
    ghostTargetScale: 1,
    ghostFlybyStrength: 0,
    lockReticleT: -1,
    ghostSystemFold: 0,
    ghostSystemAlpha: 0,
    galaxyNodesAlpha: 1,
    galaxyArcsAlpha: 1,
    galaxyLabelAlpha: 1,
    originPaperAlpha: 1,
    leadReveal: 1,
    leadPop: 1,
    leadLabelReveal: 1,
    trackState: () => ({ sweep: 1, radiusScale: 1, alpha: 1, tipGlow: 0 }),
    planetState: () => ({ reveal: 1, scale: 1, labelReveal: 1 })
  };

  // Points and the camera live in world space. Only the stars and their readable
  // labels are billboards; picking uses the same perspective projection as drawing.
  class GalaxyAtlas {
    constructor(root, activate, compare, showRole, coauthorNames) {
      this.root = root;
      this.stage = root.querySelector('.galaxy-stage');
      this.layer = root.querySelector('.galaxy-nodes');
      this.linkLayer = root.querySelector('.galaxy-links');
      this.guideLayer = root.querySelector('.galaxy-guides');
      this.guideLabels = [];
      this.layoutGroup = root.querySelector('.sky-layouts');
      this.systemModeGroup = root.querySelector('.sky-system-modes');
      this.edgeLayer = root.querySelector('.galaxy-edge-targets');
      this.edgeTargets = new Map();
      this.card = root.querySelector('.coauthor-card');
      this.coauthorNames = coauthorNames;
      this.legend = root.querySelector('#galaxy-legend');
      this.readout = root.querySelector('#galaxy-inspect');
      this.gravityLegend = root.querySelector('.gravity-legend');
      this.gravityGridToggle = root.querySelector('#gravity-grid-toggle');
      this.paperGravityLinks = [];
      this.canvas = root.querySelector('canvas');
      this.ctx = this.canvas.getContext('2d');
      this.activate = activate;
      this.compare = compare;
      this.showRole = showRole;
      this.edgeLimit = 14;
      this.motion = matchMedia('(prefers-reduced-motion: reduce)');
      this.layoutMode = 'rings';
      try {
        const savedLayout = localStorage.getItem('research-atlas.layout');
        if (savedLayout && Atlas.normalizeLayoutMode) this.layoutMode = Atlas.normalizeLayoutMode(savedLayout);
      } catch {}
      this.gravityGridEnabled = true;
      try {
        const savedGrid = localStorage.getItem('research-atlas.gravityGrid');
        if (savedGrid === '0' || savedGrid === 'false') this.gravityGridEnabled = false;
      } catch {}
      this.gravityGridFade = this.gravityGridEnabled ? 1 : 0;
      this.gravityGridLines = null;
      this.windSeeds = null;
      this.systemMode = 'helical';
      try {
        const savedMotion = localStorage.getItem('research-atlas.systemMotion');
        if (savedMotion === 'classic' || savedMotion === 'helical') this.systemMode = savedMotion;
      } catch {}
      this.layoutMeta = {
        mode: this.layoutMode,
        guides: [],
        towerMeta: null,
        yearRange: null,
        defaultPitch: this.layoutMode === 'rings' ? 0.56 : this.layoutMode === 'cluster' ? 0.20 : 0.24,
        defaultDistance: this.layoutMode === 'rings' ? 3.32 : this.layoutMode === 'tower' ? 3.35 : 3.20
      };
      this.layoutMorph = null;
      this.cruiseTime = 0;
      this.helixTimeScale = 1;
      this.coreHover = false;
      this.coreHoverGlow = 0;
      this.coreButton = null;
      this.hoverYear = null;
      this.pinnedYear = null;
      this.byId = null;
      this.eye = this.defaultOverviewGoal();
      this.goal = { ...this.eye };
      this.rot = this.defaultOverviewRot();
      this.arrivalRot = null;
      this.velYaw = 0;
      this.velPitch = 0;
      this.skyDriftX = 0;
      this.skyDriftY = 0;
      this.auto = !this.motion.matches;
      this.active = false;
      this.nodes = [];
      this.frame = 0;
      this.last = 0;
      this.lastMoveTime = 0;
      this.shaderTime = 0;
      this.transition = null;
      this.warpPhase = 0;
      this.ripples = [];
      this.pointers = new Map();
      this.labelRevision = 0;
      this.glows = new Map();
      this.skyTransform = '';
      this.skyOpacity = '';
      this.gl = null;
      this.glCanvas = null;
      this.glMaxDpr = 1.5;
      this.slowFrames = 0;
      this.dialogs = [...document.querySelectorAll('dialog')];

      if (!this.ctx) return;
      this.initWebGL();

      this.sky = new Atlas.GalaxySky(root, this.motion);
      this.card.onpointerenter = () => clearTimeout(this.cardTimer);
      this.card.onpointerleave = () => this.leaveCoauthorCard();
      this.card.onclick = () => {
        if (!this.cardPair) return;
        this.cardPath.focus({ preventScroll: true });
        this.openEdgeComparison(this.cardPair);
      };
      document.addEventListener(
        'pointerdown',
        e => {
          if (this.cardPair && !e.target.closest('.coauthor-card,.paper-edge')) this.clearCoauthorCard();
        },
        true
      );
      document.addEventListener(
        'keydown',
        e => {
          if (e.key === 'Escape' && !document.querySelector('dialog[open]')) {
            if (this.cardPair) {
              e.preventDefault();
              e.stopPropagation();
              this.clearCoauthorCard();
            } else if (!this.paper && this.pinnedYear != null) {
              this.pinnedYear = null;
              this.invalidate();
            }
          }
        },
        true
      );
      this.path = new Atlas.PaperPath(root, pair => this.framePair(pair), compare);
      this.preset = 'nebula';
      try {
        const savedSky = localStorage.getItem('research-atlas.sky');
        if (savedSky === 'field' || savedSky === 'photo') this.preset = savedSky;
      } catch {}
      for (const button of root.querySelectorAll('[data-sky]')) {
        button.onclick = () => {
          this.preset = button.dataset.sky;
          try {
            localStorage.setItem('research-atlas.sky', this.preset);
          } catch {}
          this.applyPreset();
        };
      }
      for (const button of root.querySelectorAll('button[data-layout]')) {
        button.onclick = () => this.setLayout(button.dataset.layout);
      }
      for (const button of root.querySelectorAll('button[data-system-mode]')) {
        button.onclick = () => this.setSystemMode(button.dataset.systemMode);
      }
      if (this.gravityGridToggle) {
        this.gravityGridToggle.onclick = () => this.toggleGravityGrid();
      }
      this.syncLayoutButtons();
      this.syncGravityGridButton();
      this.syncSystemModeButtons();
      this.applyPreset();
      this.bindControls();
      this.motion.addEventListener('change', () => {
        this.auto = !this.motion.matches;
        if (this.motion.matches) {
          this.velYaw = 0;
          this.velPitch = 0;
          this.gravityGridFade = this.gravityGridEnabled ? 1 : 0;
          this.finishTransitionImmediately();
          this.finishLayoutMorphImmediately();
          this.ripples.length = 0;
        }
        this.controls();
        this.invalidate();
      });
      new ResizeObserver(() => {
        if (this.active) this.resize();
      }).observe(this.stage);
      new IntersectionObserver(([entry]) => {
        this.inView = entry.isIntersecting;
        this.invalidate();
      }).observe(this.stage);
      document.addEventListener('visibilitychange', () => this.invalidate());
      for (const dialog of document.querySelectorAll('dialog')) {
        dialog.addEventListener('close', () => this.invalidate());
      }
      this.controls();
    }

    initWebGL() {
      if (!Atlas.GalaxyGL) return;
      const glCanvas = document.createElement('canvas');
      glCanvas.className = 'galaxy-gl-canvas';
      glCanvas.setAttribute('aria-hidden', 'true');
      this.canvas.before(glCanvas);
      try {
        this.gl = new Atlas.GalaxyGL(glCanvas);
        this.glCanvas = glCanvas;
        this.canvas.hidden = true;
        this.root.dataset.renderer = 'webgl2';
        glCanvas.addEventListener('webglcontextlost', e => {
          e.preventDefault();
          this.fallbackTo2D();
        });
      } catch {
        glCanvas.remove();
        this.gl = null;
        this.glCanvas = null;
        this.canvas.hidden = false;
        this.root.dataset.renderer = 'canvas2d';
      }
    }

    fallbackTo2D() {
      if (this.gl) {
        this.gl.dispose();
        this.gl = null;
      }
      if (this.glCanvas) {
        this.glCanvas.remove();
        this.glCanvas = null;
      }
      this.canvas.hidden = false;
      this.root.dataset.renderer = 'canvas2d';
      if (!this.stars) this.makeSky();
      this.resize();
      if (this.collection) this.syncSkyBackdrop(this.paper, null);
      this.invalidate();
    }

    skyDomeParams(paper) {
      if (!paper) {
        return {
          key: 'galaxy',
          isGalaxy: 1,
          seed: 0.17,
          colorA: [0.34, 0.56, 0.78],
          colorB: [0.58, 0.38, 0.52]
        };
      }
      const primary = parseRgb01(hexToBoostedRgbCsv(paper.color));
      const seed = hashSeed(paper.id);
      const secondary = [
        Math.min(1, primary[2] * 0.62 + 0.18),
        Math.min(1, primary[0] * 0.42 + 0.28),
        Math.min(1, primary[1] * 0.52 + 0.34)
      ];
      return {
        key: paper.id,
        isGalaxy: 0,
        seed,
        colorA: primary,
        colorB: secondary
      };
    }

    syncSkyBackdrop(paper, mode = null) {
      if (this.gl?.ok && this.preset !== 'photo') {
        this.sky.showDomeInfo(paper, this.preset);
      } else {
        this.sky.show(paper, this.preset, mode);
      }
    }

    spawnRipple(node, strong = false) {
      if (this.motion.matches || !node) return;
      const rgb = parseRgb01(node.lead ? '255,212,138' : node.color);
      this.ripples.push({
        x: node.x,
        y: node.y,
        z: node.z,
        color: rgb,
        born: this.shaderTime,
        duration: strong ? 1.25 : 0.95,
        maxRadius: this.paper ? (strong ? 0.14 : 0.095) : strong ? 0.34 : 0.24,
        alpha: strong ? 0.82 : 0.56
      });
      if (this.ripples.length > 8) this.ripples.shift();
      this.invalidate();
    }

    spawnWorldRipple(pos, colorRgb, maxRadius, duration = 0.85, alpha = 0.85) {
      if (this.motion.matches || !pos) return;
      this.ripples.push({
        x: pos.x,
        y: pos.y,
        z: pos.z,
        color: colorRgb,
        born: this.shaderTime,
        duration,
        maxRadius,
        alpha
      });
      if (this.ripples.length > 10) this.ripples.shift();
      this.invalidate();
    }

    finishTransitionImmediately() {
      const tr = this.transition;
      if (tr) {
        if (!tr.cameraReleased) {
          this.rot = [...tr.endRot];
          Object.assign(this.eye, this.goal);
        }
        this.transition = null;
      }
      this.arrivalRot = null;
      this.sky?.settle(true);
      if (this.skyOpacity !== '') {
        this.skyOpacity = '';
        this.sky.layer.style.opacity = '';
      }
      this.invalidate();
    }

    interruptTransition(syncGoal = true) {
      const tr = this.transition;
      if (!tr) return;
      if (!tr.cameraReleased) {
        tr.cameraReleased = true;
        tr.exitElapsed = 0;
        tr.exitDuration = 0.18;
        tr.exitStartWarp = tr.lastWarp || 0;
        tr.exitStartChroma = tr.lastChroma || 0;
        tr.exitStartFlash = tr.lastFlash || 0;
        tr.exitStartFov = tr.lastFovStretch || 0;
        tr.exitStartSkyScale = tr.lastSkyScale || 1;
        tr.exitStartSkyBoost = tr.lastSkyBoost || 0;
        tr.exitStartGhostGalaxy = tr.lastGhostGalaxyAlpha || 0;
        tr.exitStartGhostSystem = tr.lastGhostSystemAlpha || 0;
        tr.exitStartReveal = tr.lastSystemReveal ?? 1;
        this.arrivalRot = null;
        if (syncGoal) {
          this.goal = { ...this.eye };
        }
        this.sky?.settle(false);
        this.invalidate();
      }
    }

    defaultOverviewPitch() {
      return this.layoutMeta?.defaultPitch ?? (this.layoutMode === 'rings' ? 0.56 : this.layoutMode === 'cluster' ? 0.20 : 0.25);
    }

    defaultOverviewDistance() {
      return this.layoutMeta?.defaultDistance ?? (this.layoutMode === 'rings' ? 3.32 : this.layoutMode === 'tower' ? 3.62 : 3.20);
    }

    defaultOverviewRot() {
      return quatFromYawPitch(0, this.defaultOverviewPitch());
    }

    defaultOverviewGoal() {
      return { x: 0, y: 0, z: 0, d: this.defaultOverviewDistance() };
    }

    isHelicalSystem() {
      return Boolean(this.paper && this.systemMode === 'helical');
    }

    defaultPaperRot() {
      return this.isHelicalSystem() ? quatFromYawPitch(-0.14, 0.18) : quatFromYawPitch(0, -0.15);
    }

    defaultPaperDistance() {
      if (!this.isHelicalSystem()) return 1.18;
      const n = this.paper?.members?.length || 0;
      return n > 22 ? 1.66 : n > 14 ? 1.56 : 1.48;
    }

    helicalTrailSpec() {
      const n = this.paper?.members?.length || 0;
      return { length: n > 22 ? 1.18 : 1.08, duration: 56 };
    }

    paperOrbitPosition(center, track, angle, backDist = 0, mode = this.systemMode, isEccentric = false) {
      if (mode === 'helical' && Atlas.helicalOrbitalPosition) {
        return Atlas.helicalOrbitalPosition(center, track, angle, backDist, isEccentric);
      }
      return Atlas.orbitalPosition(center, track, angle, isEccentric);
    }

    syncSystemModeButtons() {
      this.root.dataset.systemMode = this.systemMode;
      for (const button of this.root.querySelectorAll('button[data-system-mode]')) {
        button.setAttribute('aria-pressed', String(button.dataset.systemMode === this.systemMode));
      }
    }

    setSystemMode(nextMode) {
      const mode = nextMode === 'classic' ? 'classic' : 'helical';
      if (mode === this.systemMode) return;
      this.systemMode = mode;
      try {
        localStorage.setItem('research-atlas.systemMotion', mode);
      } catch {}
      this.syncSystemModeButtons();
      this.controls();
      if (!this.paper) return;
      this.velYaw = 0;
      this.velPitch = 0;
      this.helixTimeScale = 1;
      const targetRot = this.defaultPaperRot();
      this.aim();
      if (this.motion.matches) {
        this.rot = targetRot;
        this.arrivalRot = null;
        Object.assign(this.eye, this.goal);
      } else {
        this.arrivalRot = targetRot;
      }
      this.invalidate();
    }

    verticalSpread() {
      const ratio = this.w > 0 ? this.h / this.w : 1;
      if (!this.paper && this.layoutMode === 'tower') {
        return Math.max(1.0, Math.min(1.18, ratio * 1.12));
      }
      return Math.max(1, Math.min(1.5, ratio * 1.22));
    }

    syncLayoutButtons() {
      this.root.dataset.layout = this.layoutMode;
      for (const button of this.root.querySelectorAll('button[data-layout]')) {
        button.setAttribute('aria-pressed', String(button.dataset.layout === this.layoutMode));
      }
    }

    syncGravityGridButton() {
      if (!this.gravityGridToggle) return;
      const inOverview = !this.paper;
      this.gravityGridToggle.hidden = !inOverview;
      const isRings = this.layoutMode === 'rings';
      this.gravityGridToggle.disabled = !isRings;
      const active = isRings && this.gravityGridEnabled;
      this.gravityGridToggle.setAttribute('aria-pressed', String(active));
      this.gravityGridToggle.title = !isRings
        ? '仅在「年轮」布局下显示时空引力网格'
        : active
          ? '隐藏时空引力势阱网格'
          : '显示时空引力势阱网格';
    }

    toggleGravityGrid() {
      if (this.paper || this.layoutMode !== 'rings') return;
      this.gravityGridEnabled = !this.gravityGridEnabled;
      try {
        localStorage.setItem('research-atlas.gravityGrid', this.gravityGridEnabled ? '1' : '0');
      } catch {}
      this.syncGravityGridButton();
      if (this.motion.matches) {
        this.gravityGridFade = this.gravityGridEnabled ? 1 : 0;
      }
      this.invalidate();
    }

    finishLayoutMorphImmediately() {
      if (!this.layoutMorph) return;
      if (!this.paper) {
        for (const n of this.nodes) {
          const target = this.positions?.get(n.id);
          if (target) {
            n.x = target.x;
            n.y = target.y;
            n.z = target.z;
          }
        }
      }
      this.layoutMorph = null;
    }

    setLayout(nextMode) {
      const mode = Atlas.normalizeLayoutMode ? Atlas.normalizeLayoutMode(nextMode) : nextMode;
      if (mode === this.layoutMode && !this.layoutMorph) return;
      const prevMode = this.layoutMode;
      const prevGuides = this.layoutMeta?.guides || [];
      this.layoutMode = mode;
      try {
        localStorage.setItem('research-atlas.layout', mode);
      } catch {}
      this.syncLayoutButtons();
      this.syncGravityGridButton();
      if (!this.collection || this.paper) return;

      this.clearCoauthorCard();
      this.hoverYear = null;
      this.pinnedYear = null;
      this.velYaw = 0;
      this.velPitch = 0;

      const fromPos = new Map(this.nodes.map(n => [n.id, { x: n.x, y: n.y, z: n.z }]));
      Object.assign(
        this,
        Atlas.layoutConstellations(this.collection, this.pairs, {
          mode: this.layoutMode,
          byId: this.byId
        })
      );
      if (this.layoutMode === 'rings') {
        this.buildGravityGrid();
      }

      if (this.motion.matches) {
        this.layoutMorph = null;
        for (const n of this.nodes) {
          const p = this.positions.get(n.id);
          if (p) Object.assign(n, p);
        }
      } else {
        this.layoutMorph = {
          elapsed: 0,
          duration: 0.72,
          fromMode: prevMode,
          toMode: this.layoutMode,
          fromPos,
          toPos: this.positions,
          fromGuides: prevGuides,
          toGuides: this.layoutMeta?.guides || []
        };
      }

      if (this.routePair) {
        this.beforePath = { goal: this.defaultOverviewGoal(), rot: this.defaultOverviewRot() };
        this.framePair(this.routePair);
        if (this.motion.matches && this.arrivalRot) {
          this.rot = [...this.arrivalRot];
          this.arrivalRot = null;
          Object.assign(this.eye, this.goal);
        }
      } else {
        this.goal = this.defaultOverviewGoal();
        const targetRot = this.defaultOverviewRot();
        if (this.motion.matches) {
          this.rot = targetRot;
          this.arrivalRot = null;
          Object.assign(this.eye, this.goal);
        } else {
          this.arrivalRot = targetRot;
        }
      }

      this.renderGravityLegend();
      this.measureOverlays();
      this.invalidate();
    }

    applyPreset() {
      this.root.dataset.preset = this.preset;
      for (const button of this.root.querySelectorAll('[data-sky]')) {
        button.setAttribute('aria-pressed', String(button.dataset.sky === this.preset));
      }
      if (this.collection) this.syncSkyBackdrop(this.paper, null);
      this.invalidate();
    }

    framePair(pair) {
      this.interruptTransition(false);
      this.clearCoauthorCard();
      if (pair && !this.routePair) {
        this.beforePath = { goal: { ...this.goal }, rot: [...this.rot] };
      }
      this.routePair = pair;
      this.edgeCollection = null;
      this.hover = null;
      this.hotEdge = null;
      this.velYaw = 0;
      this.velPitch = 0;
      this.root.classList.toggle('framed-scene', Boolean(pair));
      this.controls();
      if (!this.center) return;
      if (pair) {
        const a = this.positions.get(pair.left.id);
        const b = this.positions.get(pair.right.id);
        if (!a || !b) return;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const dz = b.z - a.z;
        const span = Math.hypot(dx, dy, dz);
        const horiz = Math.hypot(dx, dz);
        // Approach broadside when an edge is pointing into the camera. Choose
        // the nearer of its two sides, so a short hop never spins half a turn.
        // Guard against atan2(dz, dx) degeneracy when a pair is nearly vertical (e.g. tower mode).
        const m = quatToMatrix(this.rot);
        const curYaw = Math.atan2(-m[6], m[8]);
        let targetYaw = curYaw;
        if (horiz >= Math.max(0.08, span * 0.18)) {
          const bearing = Math.atan2(dz, dx);
          const delta = bearing - curYaw;
          targetYaw = curYaw + 0.5 * Math.atan2(Math.sin(2 * delta), Math.cos(2 * delta));
        } else {
          const mx = (a.x + b.x) * 0.5;
          const mz = (a.z + b.z) * 0.5;
          if (Math.hypot(mx, mz) > 0.08) {
            const bearing = Math.atan2(mz, mx);
            const delta = bearing - curYaw;
            targetYaw = curYaw + 0.5 * Math.atan2(Math.sin(2 * delta), Math.cos(2 * delta));
          }
        }
        const framePitch = this.layoutMode === 'rings' ? 0.34 : 0.16;
        this.arrivalRot = quatFromYawPitch(targetYaw, framePitch);
        this.routeDistance = Math.max(0.3, Math.min(4.1, 0.14 + span * 2.32));
        this.goal = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, z: (a.z + b.z) / 2, d: this.routeDistance };
      } else if (this.beforePath) {
        this.goal = this.beforePath.goal;
        this.arrivalRot = [...this.beforePath.rot];
        this.beforePath = null;
      }
      this.invalidate();
    }

    makeSky() {
      let seed = 49103;
      const rand = () => {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        return seed / 4294967296;
      };
      this.stars = Array.from({ length: 360 }, () => ({
        x: rand(),
        y: rand(),
        z: 0.15 + rand(),
        r: 0.32 + rand() ** 6 * 1.25,
        tint: rand(),
        phase: rand() * Math.PI * 2
      }));
    }

    setActive(on) {
      this.active = on;
      if (!on) this.clearCoauthorCard();
      if (on) {
        if (!this.stars) this.makeSky();
        this.resize();
      } else {
        this.finishTransitionImmediately();
        this.path?.setOpen(false);
        cancelAnimationFrame(this.frame);
        this.frame = 0;
        this.last = 0;
        this.pointers.clear();
        this.hover = null;
        this.hotEdge = null;
        this.velYaw = 0;
        this.velPitch = 0;
      }
    }

    resize() {
      const { width, height } = this.stage.getBoundingClientRect();
      if (!width || !height) return;
      const dpr = devicePixelRatio || 1;
      const ratio2d = Math.min(dpr, 2);
      const ratioGL = Math.min(dpr, this.glMaxDpr);
      this.w = width;
      this.h = height;
      if (!this.gl?.ok) {
        const pw = Math.round(width * ratio2d);
        const ph = Math.round(height * ratio2d);
        if (this.canvas.width !== pw || this.canvas.height !== ph) {
          this.canvas.width = pw;
          this.canvas.height = ph;
          this.ctx.setTransform(pw / width, 0, 0, ph / height, 0, 0);
        }
      } else {
        this.gl.resize(width, height, ratioGL);
      }
      this.measureOverlays();
      this.labelRevision++;
      this.invalidate();
    }

    measureOverlays() {
      this.overlayBoxes = Array.from(this.stage.querySelectorAll('.galaxy-controls,.galaxy-caption,.gravity-legend'))
        .filter(el => !el.hidden && el.offsetWidth > 0)
        .map(el => ({
          x: el.offsetLeft - 4,
          y: el.offsetTop - 3,
          r: el.offsetLeft + el.offsetWidth + 4,
          b: el.offsetTop + el.offsetHeight + 3
        }));
    }

    buildPaperGravityLinks(paper, leads) {
      if (!paper) return [];
      const hasRole = (m, name) => m.role.split('·').some(part => part.trim() === name);
      const links = [];
      const leadIds = [...leads];
      const pushPairs = (members, type, label) => {
        for (let i = 0; i < members.length; i++) {
          for (let j = i + 1; j < members.length; j++) {
            links.push({
              type,
              label,
              aId: members[i].id,
              bId: members[j].id,
              symmetric: true,
              seed: (i * 0.37 + j * 0.61) % 1
            });
          }
        }
      };
      const coFirst = paper.members.filter(m => hasRole(m, '共同第一作者'));
      const corr = paper.members.filter(m => hasRole(m, '通讯作者'));
      const coAdv = paper.members.filter(m => hasRole(m, '共同指导'));

      pushPairs(coFirst, 'roche', '共同第一作者');
      pushPairs(corr, 'lensing', '共同通讯作者');
      pushPairs(coAdv, 'hohmann', '共同指导');

      // Unidirectional tidal gravity inflow from outer corresponding / co-advisor planets to central star barycenter
      const seniorSeen = new Set();
      let idx = 0;
      for (const m of [...corr, ...coAdv]) {
        if (leads.has(m.id) || seniorSeen.has(m.id)) continue;
        seniorSeen.add(m.id);
        const advisorOnly = hasRole(m, '共同指导') && !hasRole(m, '通讯作者');
        links.push({
          type: 'tidal',
          label: advisorOnly ? '指导牵引' : '通讯牵引',
          aId: m.id,
          bId: leadIds.length === 1 ? leadIds[0] : '__barycenter__',
          leadIds,
          advisorOnly,
          symmetric: false,
          seed: (idx++ * 0.29) % 1
        });
      }
      return links;
    }

    renderGravityLegend() {
      if (!this.gravityLegend) return;
      if (!this.paper) {
        const yr = this.layoutMeta?.yearRange;
        const yearSpan = yr ? (yr[0] === yr[1] ? String(yr[0]) : yr[0] + ' → ' + yr[1]) : '时间轴';
        const keys = {
          rings: ['年轮', '径向为发表时间（' + yearSpan + '）· 扇区为合作谱系与机构邻近 · 高度为团队规模'],
          cluster: ['星云', '三维引力聚类 · 共同作者强聚拢 · 共享机构弱邻近'],
          tower: ['时间塔', '纵轴自下而上为发表时间（' + yearSpan + '）· 内核为枢纽论文 · 外环为独立分支']
        };
        const [title, desc] = keys[this.layoutMode] || keys.rings;
        this.gravityLegend.setAttribute('aria-label', '星图布局说明');
        this.gravityLegend.classList.add('is-overview');
        const wrap = document.createElement('span');
        wrap.className = 'gravity-legend-layout';
        const strong = document.createElement('strong');
        strong.textContent = title;
        const span = document.createElement('span');
        span.textContent = desc;
        wrap.append(strong, span);
        this.gravityLegend.replaceChildren(wrap);
        this.gravityLegend.hidden = false;
        return;
      }
      this.gravityLegend.setAttribute('aria-label', '论文引力关系图例');
      this.gravityLegend.classList.remove('is-overview');
      if (!this.paperGravityLinks.length) {
        this.gravityLegend.hidden = true;
        this.gravityLegend.replaceChildren();
        return;
      }
      const present = new Set(this.paperGravityLinks.map(l => l.type));
      const specs = [
        [
          'roche',
          '共同一作',
          '双星洛希瓣潮汐桥',
          '<svg class="gravity-legend-swatch" viewBox="0 0 24 10" aria-hidden="true"><path d="M1 2.2 Q12 7.2 23 2.2" fill="none" stroke="#ffcf75" stroke-width="1.4" stroke-linecap="round"/><path d="M1 7.8 Q12 2.8 23 7.8" fill="none" stroke="#ffeab8" stroke-width="1.2" stroke-linecap="round"/><circle cx="12" cy="5" r="1.6" fill="#fff3d2"/></svg>'
        ],
        [
          'lensing',
          '共同通讯',
          '绕核引力透镜双轨弧',
          '<svg class="gravity-legend-swatch" viewBox="0 0 24 10" aria-hidden="true"><path d="M1 7.4 Q12 0.8 23 7.4" fill="none" stroke="#6ee7f5" stroke-width="1.25" stroke-linecap="round"/><path d="M2 9.4 Q12 3.4 22 9.4" fill="none" stroke="#45bcd1" stroke-width="1.15" stroke-linecap="round"/></svg>'
        ],
        [
          'hohmann',
          '共同指导',
          '霍曼转移脉冲虚线',
          '<svg class="gravity-legend-swatch" viewBox="0 0 24 10" aria-hidden="true"><path d="M1 6.8 Q12 1.2 23 6.8" fill="none" stroke="#c79bff" stroke-width="1.45" stroke-dasharray="3.2 2.6" stroke-linecap="round"/><circle cx="12" cy="4" r="1.5" fill="#f2e2ff"/></svg>'
        ],
        [
          'tidal',
          '指导/通讯牵引',
          '指向中心恒星质心的单向潮汐引力流',
          '<svg class="gravity-legend-swatch" viewBox="0 0 24 10" aria-hidden="true"><defs><linearGradient id="gl-tidal-sw" x1="0" y1="0" x2="1" y2="0"><stop offset="0%" stop-color="#9cc6e6" stop-opacity="0.28"/><stop offset="100%" stop-color="#ffe7b5" stop-opacity="0.95"/></linearGradient></defs><path d="M1 6.5 Q12 3.2 21.5 5" fill="none" stroke="url(#gl-tidal-sw)" stroke-width="1.4" stroke-linecap="round"/><circle cx="21.5" cy="5" r="1.5" fill="#ffe7b5"/></svg>'
        ]
      ];
      this.gravityLegend.replaceChildren();
      for (const [type, label, title, svgMarkup] of specs) {
        if (!present.has(type)) continue;
        const item = document.createElement('span');
        item.className = 'gravity-legend-item';
        item.title = title;
        item.innerHTML = svgMarkup + '<span>' + label + '</span>';
        this.gravityLegend.append(item);
      }
      this.gravityLegend.hidden = this.gravityLegend.childElementCount === 0;
    }

    inspect(text) {
      if (this.inspection === text) return;
      this.inspection = text;
      this.readout.textContent = text;
      this.readout.hidden = !text;
      this.legend.hidden = Boolean(text);
      this.measureOverlays();
    }

    updateLabelZoom(distance) {
      const home = this.routePair ? this.routeDistance : this.paper ? this.defaultPaperDistance() : this.defaultOverviewDistance();
      this.zoomRatio = home / distance;
      // Small increments keep the type moving with the camera without reflowing
      // the entire catalogue for every intermediate animation frame.
      const scale = Math.round(40 * Math.max(0.75, Math.min(1.6, this.zoomRatio ** 0.42))) / 40;
      const compact = !this.paper && !this.routePair && this.nodes.length > 18 && this.zoomRatio < 1.7;
      if (scale !== this.labelScale || compact !== this.compact) {
        this.labelScale = scale;
        this.compact = compact;
        this.stage.style.setProperty('--label-zoom', String(scale));
        this.root.classList.toggle('dense-scene', compact);
        this.labelRevision++;
      }
    }

    glowSprite(color) {
      if (this.glows.has(color)) return this.glows.get(color);
      const sprite = document.createElement('canvas');
      sprite.width = sprite.height = 96;
      const ctx = sprite.getContext('2d');
      const glow = ctx.createRadialGradient(48, 48, 0, 48, 48, 48);
      for (const [offset, alpha] of [
        [0, 0.94],
        [0.12, 0.62],
        [0.32, 0.17],
        [1, 0]
      ]) {
        glow.addColorStop(offset, 'rgba(' + color + ',' + alpha + ')');
      }
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, 96, 96);
      this.glows.set(color, sprite);
      return sprite;
    }

    setScene(papers, paper, byId, firstAuthors, sharedPairs) {
      if (this.collection === papers && this.paper === paper) return;
      this.byId = byId;
      this.clearCoauthorCard();
      this.finishLayoutMorphImmediately();
      const entering = !this.collection;
      const prevPaper = this.paper;
      const prevTransition = this.transition;
      const divingIntoPaper = !entering && Boolean(paper) && !prevPaper;
      const returningOverview = !entering && !paper && Boolean(prevPaper);
      const crossPaper = !entering && Boolean(paper) && Boolean(prevPaper) && prevPaper !== paper;

      if (divingIntoPaper) {
        if (prevTransition?.mode === 'return' && prevTransition.returnGoal) {
          this.overviewPose = {
            eye: { ...prevTransition.returnGoal },
            goal: { ...prevTransition.returnGoal },
            rot: [...prevTransition.endRot]
          };
        } else {
          this.overviewPose = { eye: { ...this.eye }, goal: { ...this.goal }, rot: [...this.rot] };
        }
      }

      // Snapshot departing star system before replacing nodes (for return & cross-paper hop)
      let ghostSystem = null;
      if ((returningOverview || crossPaper) && this.system && this.nodes.length && !this.motion.matches) {
        ghostSystem = {
          paperId: prevPaper.id,
          systemMode: this.systemMode,
          center: { ...this.center },
          tracks: this.system.tracks.map(t => ({ ...t })),
          orbitTime: this.orbitTime,
          startReveal: prevTransition ? prevTransition.lastSystemReveal ?? 1 : 1,
          nodes: this.nodes.map(n => ({
            id: n.id,
            orbit: n.orbit,
            lead: n.lead,
            rgb01: n.rgb01,
            color: n.color,
            seed: n.seed,
            order: n.order,
            glow: n.glow,
            ringIndex: n.ringIndex ?? 0
          }))
        };
      }

      this.path.setOpen(false);
      const collectionChanged = this.collection !== papers;
      if (collectionChanged) {
        this.pairs = sharedPairs();
        this.backbonePairs = this.computeBackbonePairs(papers, this.pairs);
        Object.assign(
          this,
          Atlas.layoutConstellations(papers, this.pairs, { mode: this.layoutMode, byId })
        );
        this.path.setCollection(papers, this.pairs);
      }

      // Snapshot 3D galaxy stars & constellation arcs for hyperspace flyby (dive & hop)
      let ghostGalaxy = null;
      if ((divingIntoPaper || crossPaper) && !this.motion.matches) {
        const ghostStars = papers.map(p => {
          const pos = this.positions.get(p.id);
          const leadCount = firstAuthors(p).length;
          const cores = Math.max(1, leadCount);
          const color = hexToBoostedRgbCsv(p.color);
          return {
            id: p.id,
            x: pos.x,
            y: pos.y,
            z: pos.z,
            cores,
            radius: leadCount === 0 ? 7.6 : cores === 1 ? 5.2 : Math.min(14.5, 7.0 + Math.sqrt(cores) * 1.75),
            color,
            rgb01: parseRgb01(color),
            seed: hashSeed(p.id),
            glow: this.glowSprite(color),
            isTarget: p.id === paper.id,
            isOrigin: Boolean(prevPaper && p.id === prevPaper.id)
          };
        });
        const bridgePair =
          crossPaper && prevPaper
            ? this.pairs.find(
                pair =>
                  (pair.left.id === prevPaper.id && pair.right.id === paper.id) ||
                  (pair.left.id === paper.id && pair.right.id === prevPaper.id)
              ) || null
            : null;
        const ghostPairs = (this.backbonePairs || this.pairs).slice();
        if (bridgePair && !ghostPairs.includes(bridgePair)) ghostPairs.push(bridgePair);
        ghostGalaxy = {
          stars: ghostStars,
          byId: new Map(ghostStars.map(s => [s.id, s])),
          pairs: ghostPairs,
          bridgePair
        };
      }

      const skyMode = this.motion.matches
        ? null
        : divingIntoPaper
          ? 'dive'
          : returningOverview
            ? 'return'
            : crossPaper
              ? 'hop'
              : null;

      this.collection = papers;
      this.paper = paper;
      if (collectionChanged) {
        if (this.layoutMode === 'rings') this.buildGravityGrid();
        else this.gravityGridLines = null;
      }
      this.syncSkyBackdrop(paper, skyMode);
      this.orbitTime = 0;
      this.cruiseTime = 0;
      this.helixTimeScale = 1;
      this.velYaw = 0;
      this.velPitch = 0;
      this.arrivalRot = null;
      this.ripples.length = 0;
      this.center = paper ? this.positions.get(paper.id) : { x: 0, y: 0, z: 0 };
      this.hover = null;
      this.coreHover = false;
      this.hoverYear = null;
      this.pinnedYear = null;
      this.hotEdge = null;
      this.selected = null;
      this.peers = new Set();
      this.layer.replaceChildren();
      this.coreButton = null;
      this.linkLayer.replaceChildren();
      this.linkButtons = new Map();
      if (paper && this.guideLayer) {
        this.guideLayer.replaceChildren();
        this.guideLabels = [];
      }
      this.edgeLayer.replaceChildren();
      this.edgeTargets.clear();
      this.edgeLayer.toggleAttribute('hidden', Boolean(paper));
      this.root.classList.toggle('author-scene', Boolean(paper));
      if (this.layoutGroup) this.layoutGroup.hidden = Boolean(paper);
      if (this.systemModeGroup) this.systemModeGroup.hidden = !paper;
      this.syncGravityGridButton();
      this.path.toggle.hidden = Boolean(paper);
      this.path.tour.hidden = Boolean(paper);
      const records = paper ? paper.members : papers;
      const leads = new Set(paper ? firstAuthors(paper).map(m => m.id) : []);
      this.paperGravityLinks = this.buildPaperGravityLinks(paper, leads);
      this.renderGravityLegend();
      this.measureOverlays();
      this.system = paper ? Atlas.layoutAuthorOrbits(records, leads) : null;

      // Annotate orbital tracks with inner-to-outer planet ring indices for progressive ignition
      const trackToRing = new Map();
      const ringOccupants = new Map();
      let planetTrackCount = 0;
      if (this.system) {
        const sortedTracks = [...this.system.tracks].sort((a, b) => a.radius - b.radius);
        this.system.tracks = sortedTracks;
        for (const track of sortedTracks) {
          if (track.radius < 0.15) {
            track.planetIndex = -1;
          } else {
            track.planetIndex = planetTrackCount;
            trackToRing.set(track, planetTrackCount);
            ringOccupants.set(planetTrackCount, []);
            planetTrackCount++;
          }
        }
        this.system.planetTrackCount = planetTrackCount;
      }

      this.nodes = records.map((record, i) => {
        const person = paper ? byId.get(record.id) : null;
        const orbit = this.system?.orbits.get(record.id);
        const pos = orbit ? this.paperOrbitPosition(this.center, orbit.track, orbit.phase) : this.positions.get(record.id);
        const name = person ? person.name : record.short;
        const lead = person && leads.has(person.id);
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'galaxy-node ' + (paper ? 'author-star' : 'paper-star') + (lead ? ' lead-star' : '');
        button.dataset[paper ? 'person' : 'paper'] = record.id;
        if (person) {
          const role = lead ? (leads.size > 1 ? '共同第一作者' : '第一作者') : '作者行星';
          button.setAttribute('aria-label', name + '，' + role + '，查看档案');
        }
        const label = document.createElement('span');
        label.className = 'star-label';
        const title = document.createElement('span');
        title.className = 'star-name';
        title.textContent = name;
        label.append(title);
        let detail = '';
        let paperYear = null;
        let ymLabel = '';
        let towerDetail = '';
        if (lead && leads.size === 1) {
          const flag = document.createElement('small');
          flag.className = 'star-role-flag';
          flag.textContent = '第一作者';
          label.append(flag);
        } else if (!paper) {
          const leadsList = firstAuthors(record);
          const byline = leadsList.map(m => byId.get(m.id).name).join('、');
          const dateInfo = Atlas.parsePaperDateInfo
            ? Atlas.parsePaperDateInfo(record)
            : { year: Number(record.year) || 2025, ymLabel: String(record.year || '') };
          paperYear = dateInfo.year;
          ymLabel = dateInfo.ymLabel;
          detail =
            name +
            ' · ' +
            record.members.length +
            ' 位作者 · ' +
            (leadsList.length ? '一作 ' + byline : '团队字母序署名');
          towerDetail = (ymLabel ? ymLabel + ' · ' : '') + detail;
          button.setAttribute('aria-label', detail + '，进入恒星系统');
        }
        button.append(label);
        this.layer.append(button);
        button.onclick = () => this.activate(record.id);
        const color = hexToBoostedRgbCsv((paper || record).color);
        button.style.setProperty('--star-rgb', color);
        const ringIndex = orbit && !lead ? (trackToRing.get(orbit.track) ?? 0) : -1;
        const node = {
          id: record.id,
          name,
          button,
          label,
          color,
          rgb01: parseRgb01(color),
          seed: hashSeed(record.id),
          lead,
          year: paperYear,
          ymLabel,
          detail,
          towerDetail,
          orbit,
          ringIndex,
          ringSlot: 0,
          ringCount: 1,
          order: i,
          lastZ: '',
          lastDim: false,
          lastRoute: false,
          lastLabelOpacity: '',
          lastPointerBlocked: false,
          glow: this.glowSprite(lead ? '255,210,139' : color),
          ...pos
        };
        if (ringIndex >= 0 && ringOccupants.has(ringIndex)) {
          ringOccupants.get(ringIndex).push(node);
        }
        const highlight = () => {
          const fresh = this.hover !== record.id;
          this.hover = record.id;
          if (fresh) this.spawnRipple(node, false);
          this.invalidate();
        };
        const clear = () => {
          if (this.hover === record.id) this.hover = null;
          this.invalidate();
        };
        button.onpointerenter = highlight;
        button.onpointerleave = clear;
        button.onfocus = highlight;
        button.onblur = clear;
        if (!person) {
          const leadCount = firstAuthors(record).length;
          node.cores = Math.max(1, leadCount);
          node.radius = leadCount === 0 ? 7.6 : node.cores === 1 ? 5.2 : Math.min(14.5, 7.0 + Math.sqrt(node.cores) * 1.75);
        }
        return node;
      });

      for (const group of ringOccupants.values()) {
        group.sort((a, b) => a.orbit.phase - b.orbit.phase);
        group.forEach((node, idx) => {
          node.ringSlot = idx;
          node.ringCount = group.length;
        });
      }

      // Mount invisible interactive hotspot for the galactic-center supermassive black hole (rings overview only)
      if (!paper) {
        const coreBtn = document.createElement('button');
        coreBtn.type = 'button';
        coreBtn.className = 'galaxy-core';
        coreBtn.hidden = true;
        const enterCore = () => {
          this.coreHover = true;
          this.invalidate();
        };
        const leaveCore = () => {
          this.coreHover = false;
          this.invalidate();
        };
        coreBtn.onpointerenter = enterCore;
        coreBtn.onpointerleave = leaveCore;
        coreBtn.onfocus = enterCore;
        coreBtn.onblur = leaveCore;
        coreBtn.onclick = () => {
          this.spawnWorldRipple({ x: 0, y: 0, z: 0 }, [1.0, 0.84, 0.52], 0.46, 1.05, 0.9);
          this.home();
        };
        this.layer.prepend(coreBtn);
        this.coreButton = coreBtn;
      }

      if (entering) {
        this.transition = null;
        this.home(true);
        if (!paper && !this.motion.matches) this.eye.d *= 1.24;
      } else if (divingIntoPaper) {
        // 3-stage cinematic hyperspace dive: 0.18s lock & charge -> 0.52s hyperspace flyby -> 0.45s ring-by-ring ignition
        const endRot = this.defaultPaperRot();
        this.aim();
        if (this.motion.matches) {
          this.rot = endRot;
          Object.assign(this.eye, this.goal);
          this.transition = null;
        } else {
          this.transition = {
            mode: 'dive',
            startSkyDome: this.skyDomeParams(prevPaper),
            elapsed: 0,
            duration: 1.15,
            lockDur: 0.18,
            diveDur: 0.52,
            revealStart: 0.66,
            startEye: { ...this.eye },
            startRot: [...this.rot],
            endRot,
            targetPos: { ...this.center },
            targetColor: parseRgb01(hexToBoostedRgbCsv(paper.color)),
            ghostGalaxy,
            ghostSystem: null,
            cameraReleased: false,
            exitElapsed: 0,
            exitDuration: 0.18,
            ignitionRippleFired: false,
            launchRippleFired: false,
            lastSystemReveal: 0,
            lastWarp: 0,
            lastChroma: 0,
            lastFlash: 0,
            lastFovStretch: 0,
            lastSkyScale: 1,
            lastSkyBoost: 0,
            lastGhostGalaxyAlpha: 1,
            lastGhostSystemAlpha: 0
          };
        }
        this.invalidate();
      } else if (returningOverview) {
        // Symmetric 0.75s soft contraction & reverse pullback to galaxy vantage
        const overviewGoal = this.overviewPose ? { ...this.overviewPose.goal } : this.defaultOverviewGoal();
        const endRot = this.overviewPose ? [...this.overviewPose.rot] : this.defaultOverviewRot();
        this.goal = { ...overviewGoal };
        this.overviewPose = null;
        if (this.motion.matches) {
          this.rot = endRot;
          Object.assign(this.eye, this.goal);
          this.transition = null;
        } else {
          this.transition = {
            mode: 'return',
            startSkyDome: this.skyDomeParams(prevPaper),
            elapsed: 0,
            duration: 0.75,
            startEye: { ...this.eye },
            returnGoal: { ...overviewGoal },
            startRot: [...this.rot],
            endRot,
            originPaperId: prevPaper.id,
            originPos: ghostSystem ? { ...ghostSystem.center } : { x: 0, y: 0, z: 0 },
            ghostGalaxy: null,
            ghostSystem,
            cameraReleased: false,
            exitElapsed: 0,
            exitDuration: 0.18,
            lastSystemReveal: 1,
            lastWarp: 0,
            lastChroma: 0,
            lastFlash: 0,
            lastFovStretch: 0,
            lastSkyScale: 1,
            lastSkyBoost: 0,
            lastGhostGalaxyAlpha: 0,
            lastGhostSystemAlpha: ghostSystem ? ghostSystem.startReveal : 0
          };
        }
        this.invalidate();
      } else if (crossPaper) {
        // 0.95s cross-paper lateral hyper-traverse & dive unfold (preserving overviewPose)
        const endRot = this.defaultPaperRot();
        this.aim();
        if (this.motion.matches) {
          this.rot = endRot;
          Object.assign(this.eye, this.goal);
          this.transition = null;
        } else {
          const originPos = ghostSystem ? { ...ghostSystem.center } : { ...this.eye };
          const distAB = Math.hypot(
            this.center.x - originPos.x,
            this.center.y - originPos.y,
            this.center.z - originPos.z
          );
          const hopCruiseD = Math.min(3.35, Math.max(2.1, distAB * 1.15 + 1.2));
          this.transition = {
            mode: 'hop',
            startSkyDome: this.skyDomeParams(prevPaper),
            elapsed: 0,
            duration: 0.95,
            traverseDur: 0.56,
            revealStart: 0.54,
            startEye: { ...this.eye },
            startRot: [...this.rot],
            endRot,
            originPos,
            targetPos: { ...this.center },
            targetColor: parseRgb01(hexToBoostedRgbCsv(paper.color)),
            hopCruiseD,
            ghostGalaxy,
            ghostSystem,
            cameraReleased: false,
            exitElapsed: 0,
            exitDuration: 0.18,
            ignitionRippleFired: false,
            lastSystemReveal: 0,
            lastWarp: 0,
            lastChroma: 0,
            lastFlash: 0,
            lastFovStretch: 0,
            lastSkyScale: 1,
            lastSkyBoost: 0,
            lastGhostGalaxyAlpha: 0,
            lastGhostSystemAlpha: ghostSystem ? ghostSystem.startReveal : 0
          };
        }
        this.invalidate();
      } else {
        this.transition = null;
        const homeRot = this.paper ? this.defaultPaperRot() : this.defaultOverviewRot();
        this.aim();
        if (this.motion.matches) {
          this.rot = homeRot;
          this.arrivalRot = null;
          Object.assign(this.eye, this.goal);
        } else {
          this.arrivalRot = homeRot;
        }
        this.invalidate();
      }
      this.controls();
    }

    select(id, relations) {
      const changed = this.selected !== id;
      this.selected = id;
      this.relations = relations;
      this.peers = new Set(relations.map(link => link.peer));
      for (const n of this.nodes) n.button.setAttribute('aria-pressed', String(n.id === id));
      if (changed) {
        this.hotEdge = null;
        // If user clicked a node mid-transition (not initial same-tick syncGalaxySelection), release transition cleanly
        if (this.transition && this.transition.elapsed > 0.05) {
          this.interruptTransition(false);
        }
        this.aim();
        if (id && (!this.transition || this.transition.cameraReleased)) {
          const target = this.nodes.find(n => n.id === id);
          this.spawnRipple(target, true);
        }
      }
      this.invalidate();
    }

    aim() {
      const n = this.nodes.find(n => n.id === this.selected);
      const c = this.center;
      if (this.isHelicalSystem()) {
        const v = Atlas.HELIX_VEL_DIR || { x: 0.74, y: 0.28, z: 0.61 };
        const aft = n ? 0.08 : 0.24;
        this.goal = {
          x: (n ? (c.x + n.x) * 0.5 : c.x) - v.x * aft,
          y: (n ? (c.y + n.y) * 0.5 : c.y) - v.y * aft,
          z: (n ? (c.z + n.z) * 0.5 : c.z) - v.z * aft,
          d: n ? 1.18 : this.defaultPaperDistance()
        };
        return;
      }
      this.goal = {
        x: n ? (c.x + n.x) * 0.5 : c.x,
        y: n ? (c.y + n.y) * 0.5 : c.y,
        z: n ? (c.z + n.z) * 0.5 : c.z,
        d: this.paper ? (n ? 1.03 : 1.18) : this.defaultOverviewDistance()
      };
    }

    home(snap = false) {
      if (snap || this.motion.matches) this.finishTransitionImmediately();
      else this.interruptTransition(false);
      this.hoverYear = null;
      this.pinnedYear = null;
      this.velYaw = 0;
      this.velPitch = 0;
      const homeRot = this.paper ? this.defaultPaperRot() : this.defaultOverviewRot();
      if (snap || this.motion.matches) {
        this.rot = homeRot;
        this.arrivalRot = null;
      } else {
        this.arrivalRot = homeRot;
      }
      if (this.routePair) this.framePair(this.routePair);
      else this.aim();
      if (snap || this.motion.matches) Object.assign(this.eye, this.goal);
      this.invalidate();
    }

    zoom(factor) {
      this.interruptTransition(true);
      const d = this.routePair ? this.routeDistance : this.paper ? this.defaultPaperDistance() : this.defaultOverviewDistance();
      this.goal.d = Math.min(d * 2.3, Math.max(d * 0.32, this.goal.d * factor));
      this.invalidate();
    }

    controls() {
      const toggle = this.root.querySelector('[data-camera=orbit]');
      toggle.disabled = Boolean(this.routePair);
      toggle.setAttribute('aria-pressed', String(this.auto && !toggle.disabled));
      toggle.textContent = this.paper ? (this.isHelicalSystem() ? '螺旋航行' : '天体公转') : '自动旋转';
      toggle.title = this.routePair ? '寻径时镜头停在当前关系' : (this.auto ? '暂停' : '开启') + toggle.textContent;
    }

    bindControls() {
      this.root.querySelector('.galaxy-controls').addEventListener('click', e => {
        const action = e.target.closest('button')?.dataset.camera;
        if (action === 'orbit') {
          this.auto = !this.auto;
          this.controls();
          this.invalidate();
        }
        if (action === 'reset') this.home();
        if (action === 'in' || action === 'out') this.zoom(action === 'in' ? 1 / 1.2 : 1.2);
      });
      const stage = this.stage;
      stage.addEventListener('pointerenter', e => {
        this.mouseOver = e.pointerType !== 'touch';
        this.invalidate();
      });
      stage.addEventListener('pointerleave', () => {
        this.mouseOver = false;
        this.invalidate();
      });
      stage.addEventListener('focusin', () => this.invalidate());
      stage.addEventListener('focusout', () => this.invalidate());
      stage.addEventListener('contextmenu', e => {
        if (!e.target.closest('button')) e.preventDefault();
      });
      stage.addEventListener(
        'wheel',
        e => {
          e.preventDefault();
          this.clearCoauthorCard();
          this.zoom(Math.exp(Math.sign(e.deltaY) * 0.1));
        },
        { passive: false }
      );
      stage.addEventListener('keydown', e => {
        if (e.target !== stage) return;
        const k = e.key;
        if (!['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', '+', '=', '-'].includes(k)) return;
        e.preventDefault();
        if (k === 'Home') this.home();
        else if (k === '+' || k === '=' || k === '-') this.zoom(k === '-' ? 1.2 : 1 / 1.2);
        else {
          this.rotate(
            k === 'ArrowRight' ? 12 : k === 'ArrowLeft' ? -12 : 0,
            k === 'ArrowDown' ? 12 : k === 'ArrowUp' ? -12 : 0,
            false
          );
        }
      });
      stage.addEventListener('pointerdown', e => {
        if (![0, 2].includes(e.button) || e.target.closest('button')) return;
        (e.target.closest('.paper-edge') || stage).setPointerCapture(e.pointerId);
        this.pointers.set(e.pointerId, [e.clientX, e.clientY]);
        this.velYaw = 0;
        this.velPitch = 0;
        this.lastMoveTime = performance.now();
        if (this.pointers.size === 1) this.panning = e.shiftKey || e.button === 2;
        this.tap = this.pointers.size === 1 && !this.panning ? [e.clientX, e.clientY] : null;
      });
      stage.addEventListener('pointermove', e => {
        const prev = this.pointers.get(e.pointerId);
        if (!prev) return;
        const next = [e.clientX, e.clientY];
        const now = performance.now();
        const dtMs = Math.max(4, Math.min(48, now - (this.lastMoveTime || now - 16)));
        this.lastMoveTime = now;
        if (this.tap && Math.hypot(next[0] - this.tap[0], next[1] - this.tap[1]) > 4) this.tap = null;
        if (!this.tap) this.clearCoauthorCard();
        if (this.pointers.size === 1) {
          if (this.panning) this.pan(next[0] - prev[0], next[1] - prev[1]);
          else this.rotate(next[0] - prev[0], next[1] - prev[1], true, dtMs);
        } else {
          this.pan((next[0] - prev[0]) / 2, (next[1] - prev[1]) / 2);
          const other = [...this.pointers].find(([id]) => id !== e.pointerId)[1];
          const dist = p => Math.max(1, Math.hypot(p[0] - other[0], p[1] - other[1]));
          this.zoom(dist(prev) / dist(next));
        }
        this.pointers.set(e.pointerId, next);
      });
      stage.addEventListener('pointerup', e => {
        if (e.target.closest('.paper-edge')) this.draggedEdge = !this.tap;
        if (this.pointers.has(e.pointerId) && this.tap && this.paper && this.selected) this.activate(null);
        else if (this.pointers.has(e.pointerId) && this.tap && !this.paper && this.pinnedYear != null) {
          this.pinnedYear = null;
          this.invalidate();
        }
        // Zero out stale inertia if the user paused before releasing
        if (performance.now() - this.lastMoveTime > 70) {
          this.velYaw = 0;
          this.velPitch = 0;
        }
        this.tap = null;
      });
      stage.addEventListener('lostpointercapture', e => {
        this.pointers.delete(e.pointerId);
        this.invalidate();
      });
    }

    rotate(dx, dy, trackInertia = false, dtMs = 16) {
      this.interruptTransition(true);
      this.arrivalRot = null;
      const dYaw = dx * 0.007;
      const dPitch = dy * 0.007;
      this.rot = quatStep(this.rot, dYaw, dPitch);
      this.skyDriftX += dYaw;
      this.skyDriftY += dPitch;
      if (trackInertia && !this.motion.matches) {
        const clampedVy = Math.max(-0.0048, Math.min(0.0048, dYaw / dtMs));
        const clampedVp = Math.max(-0.0048, Math.min(0.0048, dPitch / dtMs));
        this.velYaw = this.velYaw * 0.55 + clampedVy * 0.45;
        this.velPitch = this.velPitch * 0.55 + clampedVp * 0.45;
      }
      this.invalidate();
    }

    pan(dx, dy) {
      this.interruptTransition(true);
      const focal = Math.min(this.w * (this.paper ? 0.4 : 0.35), this.h * (this.paper ? 0.49 : 0.535)) * 3.4;
      const unit = this.eye.d / focal;
      const spread = this.verticalSpread();
      const m = quatToMatrix(this.rot);
      const x = (-dx * m[0] + dy * m[3]) * unit;
      const y = ((-dx * m[1] + dy * m[4]) * unit) / spread;
      const z = (-dx * m[2] + dy * m[5]) * unit;
      for (const camera of [this.eye, this.goal]) {
        camera.x += x;
        camera.y += y;
        camera.z += z;
      }
      this.invalidate();
    }

    invalidate() {
      if (this.active && !this.frame && !document.hidden && this.inView !== false) {
        this.frame = requestAnimationFrame(now => this.draw(now));
      }
    }

    makeSystemRevealFx(rt, rDur) {
      const planetTracks = this.system?.planetTrackCount || 0;
      const leadReveal = smoothstep(0.0, rDur * 0.32, rt);
      const leadPop = rt > 0 ? easeOutBack(clamp01(rt / (rDur * 0.36)), 1.35) : 0;
      const leadLabelReveal = smoothstep(rDur * 0.24, rDur * 0.62, rt);

      const trackState = track => {
        if (rt <= 0) return { sweep: 0, radiusScale: 0.78, alpha: 0, tipGlow: 0 };
        const isStellar = track.radius < 0.15;
        if (isStellar) {
          const sweep = easeOutCubic(clamp01((rt - rDur * 0.04) / (rDur * 0.34)));
          return {
            sweep,
            radiusScale: 0.56 + 0.44 * sweep,
            alpha: smoothstep(0.0, 0.24, sweep),
            tipGlow: (1 - smoothstep(0.75, 1.0, sweep)) * smoothstep(0.0, 0.12, sweep)
          };
        }
        const pk = Math.max(0, track.planetIndex || 0);
        const stagger = planetTracks > 1 ? (pk / (planetTracks - 1)) * 0.32 : 0;
        const t0 = rDur * (0.08 + stagger);
        const sweep = easeOutCubic(clamp01((rt - t0) / (rDur * 0.44)));
        return {
          sweep,
          radiusScale: 0.80 + 0.20 * sweep,
          alpha: smoothstep(0.0, 0.22, sweep),
          tipGlow: (1 - smoothstep(0.78, 1.0, sweep)) * smoothstep(0.0, 0.12, sweep)
        };
      };

      const planetState = node => {
        if (rt <= 0) return { reveal: 0, scale: 0, labelReveal: 0 };
        const pk = Math.max(0, node.ringIndex || 0);
        const stagger = planetTracks > 1 ? (pk / (planetTracks - 1)) * 0.32 : 0;
        const t0 = rDur * (0.08 + stagger);
        const slotFrac = (node.ringSlot || 0) / Math.max(1, node.ringCount || 1);
        const p0 = t0 + rDur * (0.08 + slotFrac * 0.14);
        const pDur = rDur * 0.34;
        const prog = clamp01((rt - p0) / pDur);
        const labelEnd = Math.min(rDur, p0 + rDur * 0.48);
        return {
          reveal: easeOutCubic(prog),
          scale: prog > 0 ? easeOutBack(prog, 1.5) : 0,
          labelReveal: smoothstep(p0 + rDur * 0.12, labelEnd, rt)
        };
      };

      return { leadReveal, leadPop, leadLabelReveal, trackState, planetState };
    }

    stepTransition(dtSec) {
      const tr = this.transition;
      if (!tr) return IDLE_FX;
      if (this.motion.matches) {
        this.finishTransitionImmediately();
        return IDLE_FX;
      }

      // Fast, smooth visual settle after user interrupts mid-transition
      if (tr.cameraReleased) {
        tr.exitElapsed += dtSec;
        const u = clamp01(tr.exitElapsed / tr.exitDuration);
        if (u >= 1) {
          this.transition = null;
          return IDLE_FX;
        }
        const rem = 1 - easeOutCubic(u);
        const rev = lerp(tr.exitStartReveal ?? 1, 1, easeOutCubic(u));
        const warp = tr.exitStartWarp * rem;
        this.warpPhase += dtSec * (0.3 + 1.6 * warp) * (tr.mode === 'return' ? -1 : 1);
        const fx = {
          ...IDLE_FX,
          active: true,
          mode: tr.mode,
          warp,
          warpChroma: tr.exitStartChroma * rem,
          warpFlash: tr.exitStartFlash * rem,
          fovStretch: tr.exitStartFov * rem,
          skyScale: 1 + (tr.exitStartSkyScale - 1) * rem,
          skyBoost: tr.exitStartSkyBoost * rem,
          ghostGalaxyAlpha: tr.exitStartGhostGalaxy * rem,
          ghostArcAlpha: tr.exitStartGhostGalaxy * rem * 0.5,
          ghostTargetAlpha: tr.exitStartGhostGalaxy * rem,
          ghostSystemAlpha: tr.exitStartGhostSystem * rem,
          ghostSystemFold: 1 - rem * 0.5,
          galaxyNodesAlpha: rev,
          galaxyArcsAlpha: rev,
          galaxyLabelAlpha: rev,
          leadReveal: rev,
          leadPop: 0.72 + 0.28 * rev,
          leadLabelReveal: rev,
          trackState: () => ({ sweep: 1, radiusScale: 0.85 + 0.15 * rev, alpha: rev, tipGlow: 0 }),
          planetState: () => ({ reveal: rev, scale: 0.65 + 0.35 * rev, labelReveal: rev })
        };
        return fx;
      }

      tr.elapsed += dtSec;
      const t = tr.elapsed;
      if (t >= tr.duration) {
        this.rot = [...tr.endRot];
        Object.assign(this.eye, this.goal);
        this.transition = null;
        return IDLE_FX;
      }

      let fx = { ...IDLE_FX, active: true, mode: tr.mode };

      if (tr.mode === 'dive') {
        const lockT = clamp01(t / tr.lockDur);
        const diveT = clamp01((t - tr.lockDur) / 0.56);
        const lockEase = easeInOutCubic(lockT);
        const move = easeInOutCubic(diveT);
        const posT = 0.08 * lockEase + 0.92 * move;
        const swoop = Math.sin(diveT * Math.PI);
        const recoil = t < tr.lockDur ? Math.sin(lockT * Math.PI) * 0.18 : 0;

        this.eye.x = lerp(tr.startEye.x, this.goal.x, posT);
        this.eye.y = lerp(tr.startEye.y, this.goal.y, posT) + 0.035 * swoop;
        this.eye.z = lerp(tr.startEye.z, this.goal.z, posT);
        this.eye.d = lerp(tr.startEye.d, this.goal.d, move) + recoil;
        const angT = 0.14 * lockEase + 0.86 * move;
        this.rot = quatMul(quatFromAxisAngle(1, 0, 0, -0.075 * swoop), quatSlerp(tr.startRot, tr.endRot, angT));

        const warp = smoothstep(0.14, 0.36, t) * (1 - smoothstep(0.56, 0.84, t));
        this.warpPhase += dtSec * (0.45 + 2.35 * warp);
        const fovPhase = clamp01((t - 0.16) / 0.62);
        const fovStretch = 0.28 * Math.pow(Math.sin(fovPhase * Math.PI), 1.15);
        const warpChroma = 0.92 * smoothstep(0.22, 0.50, t) * (1 - smoothstep(0.62, 0.88, t));
        const warpFlash = 0.96 * smoothstep(0.50, 0.67, t) * (1 - smoothstep(0.67, 0.92, t));
        const skyPhase = clamp01((t - 0.12) / 0.80);
        const skyScale = 1 + 0.26 * Math.pow(Math.sin(skyPhase * Math.PI), 1.1);
        const skyBoost = 0.22 * Math.max(warp * 0.6, warpFlash);

        if (t >= 0.16 && !tr.launchRippleFired) {
          tr.launchRippleFired = true;
          this.spawnWorldRipple(tr.targetPos, [0.58, 0.92, 1.0], 0.42, 0.52, 0.78);
        }
        if (t >= 0.67 && !tr.ignitionRippleFired) {
          tr.ignitionRippleFired = true;
          this.spawnWorldRipple(this.center, [1.0, 0.86, 0.56], 0.38, 0.72, 0.92);
        }

        const rt = t - tr.revealStart;
        const rDur = tr.duration - tr.revealStart;
        const reveal = this.makeSystemRevealFx(rt, rDur);

        fx = {
          ...fx,
          warp,
          warpChroma,
          warpFlash,
          fovStretch,
          focalBlend: move,
          skyScale,
          skyBoost,
          ghostGalaxyAlpha: 1 - smoothstep(0.42, 0.72, t),
          ghostArcAlpha: 1 - smoothstep(0.18, 0.50, t),
          ghostTargetAlpha: 1 - smoothstep(0.64, 0.78, t),
          ghostTargetScale: 1 + 0.26 * easeOutCubic(lockT) + 0.75 * smoothstep(0.28, 0.68, t),
          ghostFlybyStrength: smoothstep(0.20, 0.42, t) * (1 - smoothstep(0.58, 0.76, t)),
          lockReticleT: t < 0.23 ? clamp01(t / 0.20) : -1,
          ...reveal
        };
        tr.lastSystemReveal = clamp01(rt / Math.max(0.01, rDur));
      } else if (tr.mode === 'return') {
        const p = clamp01(t / tr.duration);
        const move = easeInOutCubic(p);

        this.eye.x = lerp(tr.startEye.x, this.goal.x, move);
        this.eye.y = lerp(tr.startEye.y, this.goal.y, move);
        this.eye.z = lerp(tr.startEye.z, this.goal.z, move);
        this.eye.d = lerp(tr.startEye.d, this.goal.d, move);
        this.rot = quatMul(quatFromAxisAngle(1, 0, 0, 0.04 * Math.sin(p * Math.PI)), quatSlerp(tr.startRot, tr.endRot, move));

        const warp = 0.54 * Math.sin(clamp01((t - 0.05) / 0.60) * Math.PI);
        this.warpPhase -= dtSec * (0.25 + 1.45 * warp);
        const fovStretch = 0.13 * Math.sin(p * Math.PI);
        const warpChroma = 0.34 * Math.sin(clamp01((t - 0.07) / 0.54) * Math.PI);
        const warpFlash = 0.26 * smoothstep(0.06, 0.22, t) * (1 - smoothstep(0.22, 0.46, t));
        const skyScale = 1 + 0.14 * (1 - easeOutCubic(p));
        const skyBoost = 0.10 * warp;

        const fold = easeInOutCubic(clamp01(t / 0.26));
        const ghostSystemAlpha = (1 - smoothstep(0.10, 0.30, t)) * (tr.ghostSystem?.startReveal ?? 0);

        fx = {
          ...fx,
          warp,
          warpChroma,
          warpFlash,
          fovStretch,
          focalBlend: 1 - move,
          skyScale,
          skyBoost,
          ghostSystemFold: fold,
          ghostSystemAlpha,
          galaxyNodesAlpha: smoothstep(0.16, 0.52, t),
          galaxyArcsAlpha: smoothstep(0.24, 0.60, t),
          galaxyLabelAlpha: smoothstep(0.46, 0.74, t),
          originPaperAlpha: smoothstep(0.08, 0.28, t)
        };
        tr.lastSystemReveal = fx.galaxyNodesAlpha;
      } else if (tr.mode === 'hop') {
        const travT = clamp01(t / 0.58);
        const move = easeInOutCubic(travT);
        const u = 1 - move;

        this.eye.x = lerp(tr.startEye.x, this.goal.x, move);
        this.eye.y = lerp(tr.startEye.y, this.goal.y, move);
        this.eye.z = lerp(tr.startEye.z, this.goal.z, move);
        this.eye.d = u * u * tr.startEye.d + 2 * u * move * tr.hopCruiseD + move * move * this.goal.d;
        this.rot = quatMul(quatFromAxisAngle(1, 0, 0, -0.06 * Math.sin(travT * Math.PI)), quatSlerp(tr.startRot, tr.endRot, move));

        const warp = 0.88 * Math.sin(clamp01((t - 0.06) / 0.58) * Math.PI);
        this.warpPhase += dtSec * (0.4 + 2.1 * warp);
        const fovStretch = 0.23 * Math.sin(clamp01((t - 0.06) / 0.56) * Math.PI);
        const warpChroma = 0.72 * smoothstep(0.14, 0.38, t) * (1 - smoothstep(0.48, 0.72, t));
        const warpFlash = 0.86 * smoothstep(0.40, 0.55, t) * (1 - smoothstep(0.55, 0.76, t));
        const skyScale = 1 + 0.22 * Math.sin(clamp01((t - 0.06) / 0.64) * Math.PI);
        const skyBoost = 0.18 * Math.max(warp * 0.6, warpFlash);

        // Compute subtle lateral drift vector along A -> B in camera space
        const dx = tr.targetPos.x - tr.originPos.x;
        const dy = tr.targetPos.y - tr.originPos.y;
        const dz = tr.targetPos.z - tr.originPos.z;
        const hm = quatToMatrix(this.rot);
        const lateralX = hm[0] * dx + hm[1] * dy + hm[2] * dz;
        const lateralY = -(hm[3] * dx + hm[4] * dy + hm[5] * dz);
        const latLen = Math.hypot(lateralX, lateralY) || 1;
        const latAmp = Math.sin(travT * Math.PI) * 0.85;

        if (t >= 0.55 && !tr.ignitionRippleFired) {
          tr.ignitionRippleFired = true;
          this.spawnWorldRipple(this.center, [1.0, 0.86, 0.56], 0.36, 0.68, 0.88);
        }

        const rt = t - tr.revealStart;
        const rDur = tr.duration - tr.revealStart;
        const reveal = this.makeSystemRevealFx(rt, rDur);

        fx = {
          ...fx,
          warp,
          warpChroma,
          warpFlash,
          warpLateral: { x: (-lateralX / latLen) * latAmp, y: (-lateralY / latLen) * latAmp },
          fovStretch,
          focalBlend: 1,
          skyScale,
          skyBoost,
          ghostSystemFold: easeInOutCubic(clamp01(t / 0.20)),
          ghostSystemAlpha: (1 - smoothstep(0.08, 0.24, t)) * (tr.ghostSystem?.startReveal ?? 0),
          ghostGalaxyAlpha: smoothstep(0.06, 0.22, t) * (1 - smoothstep(0.40, 0.58, t)),
          ghostArcAlpha: smoothstep(0.08, 0.22, t) * (1 - smoothstep(0.36, 0.54, t)),
          ghostTargetAlpha: smoothstep(0.14, 0.30, t) * (1 - smoothstep(0.52, 0.66, t)),
          ghostTargetScale: 1 + 0.85 * smoothstep(0.28, 0.56, t),
          ghostFlybyStrength: smoothstep(0.12, 0.30, t) * (1 - smoothstep(0.44, 0.60, t)),
          lockReticleT: t >= 0.26 && t <= 0.48 ? clamp01((t - 0.26) / 0.20) : -1,
          ...reveal
        };
        tr.lastSystemReveal = clamp01(rt / Math.max(0.01, rDur));
      }

      tr.lastWarp = fx.warp;
      tr.lastChroma = fx.warpChroma;
      tr.lastFlash = fx.warpFlash;
      tr.lastFovStretch = fx.fovStretch;
      tr.lastSkyScale = fx.skyScale;
      tr.lastSkyBoost = fx.skyBoost;
      tr.lastGhostGalaxyAlpha = fx.ghostGalaxyAlpha;
      tr.lastGhostSystemAlpha = fx.ghostSystemAlpha;
      return fx;
    }

    draw(now) {
      this.frame = 0;
      if (!this.active || !this.w || document.hidden || this.inView === false) {
        this.last = 0;
        return;
      }
      const dt = Math.min(50, now - (this.last || now - 16));
      this.last = now;
      const dtSec = dt / 1000;
      const modalOpen = this.dialogs.some(d => d.open);
      if (!modalOpen && !this.motion.matches) this.shaderTime += dtSec;

      // Adaptive WebGL resolution guard for low-power / high-DPI GPUs
      if (this.gl?.ok && this.glMaxDpr > 1.0 && dt > 32) {
        if (++this.slowFrames >= 24) {
          this.glMaxDpr = 1.0;
          this.slowFrames = 0;
          this.gl.resize(this.w, this.h, 1.0);
        }
      } else if (dt < 24) {
        this.slowFrames = 0;
      }

      const fx = this.stepTransition(dtSec);
      const transitionDrivingCamera = Boolean(this.transition && !this.transition.cameraReleased);

      const reading =
        this.paper &&
        (this.selected ||
          (this.stage.contains(document.activeElement) && document.activeElement.matches(':focus-visible')));
      const orbit =
        this.auto &&
        !this.pointers.size &&
        !this.routePair &&
        !reading &&
        !modalOpen;
      if (orbit) {
        if (this.paper) {
          if (this.isHelicalSystem()) {
            const targetScale = this.hover ? 0.15 : 1.0;
            this.helixTimeScale += (targetScale - this.helixTimeScale) * (1 - Math.exp(-dtSec * 8.5));
            this.orbitTime += dtSec * 1.65 * this.helixTimeScale;
            this.cruiseTime += dtSec * this.helixTimeScale;
          } else {
            this.helixTimeScale = 1;
            this.orbitTime += dtSec;
          }
        } else if (!transitionDrivingCamera && this.arrivalRot == null) {
          const stepYaw = dt * 0.000078;
          // Right-multiply world Y so tilted overview poses (e.g. +30 deg disk) stay strictly level with 0 deg roll
          this.rot = quatNormalize(quatMul(this.rot, quatFromAxisAngle(0, 1, 0, stepYaw)));
          this.skyDriftX += stepYaw;
        }
      } else if (this.isHelicalSystem()) {
        this.helixTimeScale += (0 - this.helixTimeScale) * (1 - Math.exp(-dtSec * 10));
      }

      let moving = fx.active;

      // Smooth 3D position morphing when switching overview layout lens
      if (this.layoutMorph) {
        if (this.motion.matches || this.paper) {
          this.finishLayoutMorphImmediately();
        } else {
          this.layoutMorph.elapsed += dtSec;
          const t = clamp01(this.layoutMorph.elapsed / this.layoutMorph.duration);
          const u = easeInOutCubic(t);
          for (const n of this.nodes) {
            const a = this.layoutMorph.fromPos.get(n.id);
            const b = this.layoutMorph.toPos.get(n.id);
            if (a && b) {
              n.x = lerp(a.x, b.x, u);
              n.y = lerp(a.y, b.y, u);
              n.z = lerp(a.z, b.z, u);
            }
          }
          if (t >= 1) this.layoutMorph = null;
          else moving = true;
        }
      }

      if (!transitionDrivingCamera) {
        // Damped inertia coasting after drag release (full 360° quaternion trackball)
        if (!this.pointers.size && !this.motion.matches && (Math.abs(this.velYaw) > 0.000015 || Math.abs(this.velPitch) > 0.000015)) {
          const dY = this.velYaw * dt;
          const dP = this.velPitch * dt;
          this.rot = quatStep(this.rot, dY, dP);
          this.skyDriftX += dY;
          this.skyDriftY += dP;
          const damp = Math.exp(-dt * 0.0052);
          this.velYaw *= damp;
          this.velPitch *= damp;
          moving = true;
        } else if (!this.pointers.size) {
          this.velYaw = 0;
          this.velPitch = 0;
        }

        // Smooth SLERP arrival rotation (e.g. Home reset & path framing)
        if (this.arrivalRot != null) {
          const remaining = quatAngle(this.rot, this.arrivalRot);
          if (this.motion.matches || remaining < 0.0008) {
            this.rot = [...this.arrivalRot];
            this.arrivalRot = null;
          } else {
            this.rot = quatSlerp(this.rot, this.arrivalRot, 1 - Math.exp(-dt * 0.007));
            moving = true;
          }
        }

        // Camera position & distance interpolation
        for (const k of ['x', 'y', 'z', 'd']) {
          const delta = this.goal[k] - this.eye[k];
          if (this.motion.matches || Math.abs(delta) < 0.0004) this.eye[k] = this.goal[k];
          else {
            this.eye[k] += delta * (1 - Math.exp(-dt * 0.009));
            moving = true;
          }
        }
      }

      // Smoothly ease galactic-center black hole hover highlight
      const targetCoreGlow = !this.paper && this.layoutMode === 'rings' && this.coreHover ? 1 : 0;
      if (this.motion.matches) {
        this.coreHoverGlow = targetCoreGlow;
      } else if (Math.abs(targetCoreGlow - this.coreHoverGlow) > 0.002) {
        this.coreHoverGlow += (targetCoreGlow - this.coreHoverGlow) * (1 - Math.exp(-dtSec * 10));
        moving = true;
      } else {
        this.coreHoverGlow = targetCoreGlow;
      }

      // Smoothly ease user gravity-grid toggle visibility
      const targetGridFade = this.gravityGridEnabled ? 1 : 0;
      if (this.motion.matches) {
        this.gravityGridFade = targetGridFade;
      } else if (Math.abs(targetGridFade - this.gravityGridFade) > 0.002) {
        this.gravityGridFade += (targetGridFade - this.gravityGridFade) * (1 - Math.exp(-dtSec * 9.5));
        moving = true;
      } else {
        this.gravityGridFade = targetGridFade;
      }

      // Prune finished gravity ripples
      if (this.ripples.length) {
        this.ripples = this.ripples.filter(r => this.shaderTime - r.born < r.duration);
        if (this.ripples.length) moving = true;
      }

      const camMat = quatToMatrix(this.rot);
      const galaxyFocal = Math.min(this.w * 0.35, this.h * 0.535) * 3.4;
      const paperFocal = Math.min(this.w * 0.4, this.h * 0.49) * 3.4;
      const baseFocal =
        fx.focalBlend != null ? lerp(galaxyFocal, paperFocal, fx.focalBlend) : this.paper ? paperFocal : galaxyFocal;
      const focal = baseFocal * (1 - fx.fovStretch);
      const eye = this.eye;
      const verticalSpread = this.verticalSpread();
      const project = n => {
        const x = n.x - eye.x;
        const y = (n.y - eye.y) * verticalSpread;
        const z = n.z - eye.z;
        const side = camMat[0] * x + camMat[1] * y + camMat[2] * z;
        const up = camMat[3] * x + camMat[4] * y + camMat[5] * z;
        const front = camMat[6] * x + camMat[7] * y + camMat[8] * z;
        const d = eye.d - front;
        const s = focal / Math.max(0.08, d);
        return { x: this.w / 2 + side * s, y: this.h * 0.49 - up * s, d, s, side, up };
      };

      // Anchor optical warp center smoothly to target star (or viewport center)
      let warpCenter = { x: this.w * 0.5, y: this.h * 0.49 };
      if (fx.active && this.transition?.targetPos) {
        const tp = project(this.transition.targetPos);
        if (tp.d > 0.12 && tp.x > -this.w * 0.25 && tp.x < this.w * 1.25 && tp.y > -this.h * 0.25 && tp.y < this.h * 1.25) {
          warpCenter = {
            x: lerp(this.w * 0.5, tp.x, 0.45),
            y: lerp(this.h * 0.49, tp.y, 0.45)
          };
        }
      }

      const useGL = Boolean(this.gl?.ok);
      const blackHole = this.computeBlackHoleState(project, camMat, fx);
      this.updateSkyParallax(camMat, fx.skyScale, fx.skyBoost);
      if (!useGL) {
        this.drawSky2D(now, fx, warpCenter, blackHole);
      }

      const glTracks = [];
      const activeGuides = this.activeOverviewGuides(fx);
      const gridAlpha = this.gravityGridAlpha(fx);
      if (gridAlpha > 0.004) {
        if (useGL) this.collectGravityGridGL(project, gridAlpha, glTracks);
        else this.drawGravityGrid2D(project, gridAlpha);
      }
      if (this.system) {
        for (const n of this.nodes) {
          const { track, phase } = n.orbit;
          const ts = fx.active ? fx.trackState(track) : null;
          const scaledTrack =
            ts && ts.radiusScale < 0.999 ? { ...track, radius: track.radius * ts.radiusScale } : track;
          Object.assign(n, this.paperOrbitPosition(this.center, scaledTrack, phase + this.orbitTime * track.speed));
        }
        if (useGL) this.collectTracksGL(project, fx, glTracks);
        else this.drawTracks2D(project, fx);
      } else if (activeGuides.length) {
        if (useGL) this.collectOverviewGuidesGL(project, activeGuides, glTracks);
        else this.drawOverviewGuides2D(project, activeGuides);
      }

      const points = this.nodes.map(n => ({ ...project(n), n }));
      this.updateLabelZoom(eye.d);
      this.paintNodes(points, project, {
        useGL,
        camMat,
        focal,
        verticalSpread,
        fx,
        warpCenter,
        blackHole,
        glTracks,
        activeGuides
      });

      const liveShader = useGL && !this.motion.matches && !modalOpen;
      if (orbit || moving || liveShader) this.invalidate();
      else this.last = 0;
    }

    updateSkyParallax(camMat, skyScale = 1, skyBoost = 0) {
      if (this.gl?.ok && this.preset !== 'photo') return;
      const tx = (-camMat[6] * 16 - this.eye.x * 5).toFixed(1);
      const ty = (camMat[7] * 12 + this.eye.y * 5).toFixed(1);
      const skyTransform =
        skyScale > 1.0005
          ? 'translate3d(' + tx + 'px,' + ty + 'px,0) scale(' + skyScale.toFixed(4) + ')'
          : 'translate3d(' + tx + 'px,' + ty + 'px,0)';
      if (skyTransform !== this.skyTransform) {
        this.skyTransform = skyTransform;
        this.sky.layer.style.transform = skyTransform;
      }
      const nextOpacity =
        skyBoost > 0.005
          ? Math.min(0.84, (this.paper ? 0.42 : 0.6) + skyBoost).toFixed(3)
          : '';
      if (nextOpacity !== this.skyOpacity) {
        this.skyOpacity = nextOpacity;
        this.sky.layer.style.opacity = nextOpacity;
      }
    }

    drawSky2D(now, fx = IDLE_FX, warpCenter = null, blackHole = null) {
      const g = this.ctx;
      const w = this.w;
      const h = this.h;
      g.clearRect(0, 0, w, h);
      const wrap = n => n - Math.floor(n);
      const starCount = this.preset === 'field' ? 90 : w < 520 ? 180 : this.stars.length;
      const cx = warpCenter ? warpCenter.x : w * 0.5;
      const cy = warpCenter ? warpCenter.y : h * 0.49;
      const warp = this.motion.matches ? 0 : fx.warp;
      const helixDrift = this.isHelicalSystem() && !this.motion.matches ? this.cruiseTime * 0.055 : 0;
      const lensOn = Boolean(blackHole && blackHole.lensStrength > 0.01 && warp <= 0.03);
      const lensX = lensOn ? blackHole.x : 0;
      const lensY = lensOn ? blackHole.y : 0;
      const lensRDisk = lensOn ? blackHole.radius : 1;
      const lensRE = lensRDisk * 0.56;
      const lensStr = lensOn ? blackHole.lensStrength : 0;

      if (lensOn) {
        // Subtle Einstein caustic ring halo around the black hole in Canvas 2D fallback
        g.save();
        g.strokeStyle = 'rgba(186,226,255,' + (0.095 * lensStr).toFixed(3) + ')';
        g.lineWidth = Math.max(1.2, lensRDisk * 0.065);
        g.beginPath();
        g.arc(lensX, lensY, lensRE, 0, Math.PI * 2);
        g.stroke();
        g.restore();
      }

      for (let i = 0; i < starCount; i++) {
        const s = this.stars[i];
        let x = wrap(s.x + this.skyDriftX * 0.046 * s.z - this.eye.x * 0.024 * s.z - helixDrift * 0.92 * s.z) * w;
        let y = wrap(s.y + this.skyDriftY * 0.07 * s.z + this.eye.y * 0.03 * s.z + helixDrift * 0.34 * s.z) * h;
        const glint = this.motion.matches ? 1 : 0.84 + 0.16 * Math.cos(now * 0.0009 + s.phase);
        let alpha = (0.15 + s.z * 0.45) * glint;
        let tangArc = 0;
        let tx = 0;
        let ty = 1;

        if (lensOn) {
          const bx = x - lensX;
          const by = y - lensY;
          const b = Math.hypot(bx, by);
          const env = 1 - smoothstep(lensRDisk * 1.05, lensRDisk * 2.95, b);
          if (env > 0.004) {
            const eff = lensStr * env;
            const thetaPlus = 0.5 * (b + Math.sqrt(b * b + 4 * lensRE * lensRE));
            const newR = lerp(b, thetaPlus, eff);
            const ux = b > 0.25 ? bx / b : Math.cos(s.phase);
            const uy = b > 0.25 ? by / b : Math.sin(s.phase);
            x = lensX + ux * newR;
            y = lensY + uy * newR;
            const uNorm = b / Math.max(lensRE, 1);
            const uSoft = Math.hypot(uNorm, 0.44);
            const magRaw = 0.5 * ((uSoft * uSoft + 2) / (uSoft * Math.sqrt(uSoft * uSoft + 4)) + 1);
            const magBoost = Math.min(0.8, Math.max(0, (magRaw - 1) * eff));
            alpha = Math.min(1, alpha * (1 + magBoost * 0.72));
            tangArc = Math.min(4.2, Math.max(0, (thetaPlus / Math.max(b, lensRE * 0.38) - 1) * 1.65 * eff));
            tx = -uy;
            ty = ux;
          }
        }

        g.globalAlpha = alpha;
        g.fillStyle = s.tint > 0.74 ? '#a0c7ff' : s.tint < 0.17 ? '#f8dabd' : '#ecf5ff';
        if (warp > 0.03) {
          const dx = x - cx;
          const dy = y - cy;
          const dist = Math.hypot(dx, dy) || 1;
          const len = warp * (12 + 52 * s.z) * Math.min(1.8, dist / (Math.min(w, h) * 0.3));
          g.strokeStyle = s.tint > 0.65 ? '#9ce9ff' : s.tint < 0.22 ? '#ffe0a8' : '#e8f6ff';
          g.lineWidth = Math.max(0.8, s.r * 0.9);
          g.beginPath();
          g.moveTo(x, y);
          g.lineTo(x + (dx / dist) * len, y + (dy / dist) * len);
          g.stroke();
        } else if (tangArc > 0.35) {
          g.strokeStyle = '#e8f6ff';
          g.lineWidth = Math.max(0.9, s.r * 0.92);
          g.beginPath();
          g.moveTo(x - tx * tangArc, y - ty * tangArc);
          g.lineTo(x + tx * tangArc, y + ty * tangArc);
          g.stroke();
        } else {
          g.fillRect(x, y, s.r, s.r);
          if (s.r > 1.4) {
            g.globalAlpha *= 0.52;
            g.fillRect(x - 1.8, y + 0.5, 5, 0.5);
            g.fillRect(x + 0.55, y - 2, 0.5, 5);
          }
        }
      }
      g.globalAlpha = 1;
    }

    buildGravityGrid() {
      if (!this.collection || !this.positions) {
        this.gravityGridLines = null;
        return;
      }
      // Compute per-paper gravitational mass from author scale + cooperation degree
      let maxCoop = 0;
      const coopRaw = new Map();
      for (const p of this.collection) {
        const nbrs = this.neighbors?.get(p.id);
        let wSum = 0;
        if (nbrs) for (const c of nbrs.values()) wSum += c;
        const val = (nbrs ? nbrs.size : 0) + Math.log2(1 + wSum) * 0.6;
        coopRaw.set(p.id, val);
        if (val > maxCoop) maxCoop = val;
      }
      const wells = [];
      for (const p of this.collection) {
        const pos = this.positions.get(p.id);
        if (!pos) continue;
        const scaleNorm = clamp01((Math.log2(Math.max(2, (p.members || []).length)) - 1.5) / 4.3);
        const coopNorm = maxCoop > 1e-4 ? clamp01((coopRaw.get(p.id) || 0) / maxCoop) : 0;
        const mass = 0.30 + 0.70 * (0.55 * scaleNorm + 0.45 * coopNorm);
        wells.push({
          x: pos.x,
          z: pos.z,
          depth: 0.045 + 0.088 * mass,
          sigma: 0.135 + 0.045 * mass
        });
      }

      const R = 1.62;
      const yBase = -0.19;
      const samplePoint = (gx, gz) => {
        const r0 = Math.hypot(gx, gz);
        const edgeFade = 1 - smoothstep(1.24, R, r0);
        // Deep galactic-center black hole funnel (Flamm-paraboloid inspired embedding)
        const bhRaw = Math.max(0, 0.062 / Math.sqrt(r0 * r0 + 0.13 * 0.13) - 0.037);
        const bhDip = bhRaw * (1 - smoothstep(1.26, R + 0.02, r0));
        const pullBH = (bhDip * 0.055) / (r0 + 0.24);
        let dx = -gx * pullBH;
        let dz = -gz * pullBH;

        // Shallow per-paper local potential wells
        let paperDip = 0;
        for (let k = 0; k < wells.length; k++) {
          const w = wells[k];
          const ddx = gx - w.x;
          const ddz = gz - w.z;
          const d2 = ddx * ddx + ddz * ddz;
          if (d2 > 0.72) continue;
          const s2 = w.sigma * w.sigma;
          const dip = (w.depth / (1 + d2 / s2)) * Math.exp((-0.36 * d2) / (s2 * 4.4));
          paperDip += dip;
          const pullP = (dip * 0.034) / (Math.sqrt(d2) + 0.16);
          dx -= ddx * pullP;
          dz -= ddz * pullP;
        }
        const y = yBase - bhDip - paperDip;
        const boost = clamp01(bhDip * 1.45 + paperDip * 2.4);
        const a = edgeFade * (1 + 0.85 * boost);
        return { x: gx + dx, y, z: gz + dz, a, boost };
      };

      const lines = [];
      const spacing = 0.16;
      const halfCount = 10;
      const sampleStep = 0.058;

      // Orthogonal X and Z spacetime geodesics clipped smoothly to circular disk radius R
      for (let idx = -halfCount; idx <= halfCount; idx++) {
        const coord = idx * spacing;
        const span = Math.sqrt(Math.max(0, R * R - coord * coord));
        if (span < 0.12) continue;
        const segs = Math.max(12, Math.ceil((span * 2) / sampleStep));
        const xLine = [];
        const zLine = [];
        for (let j = 0; j <= segs; j++) {
          const t = -span + (2 * span * j) / segs;
          xLine.push(samplePoint(t, coord));
          zLine.push(samplePoint(coord, t));
        }
        lines.push({ pts: xLine, closed: false, throat: false });
        lines.push({ pts: zLine, closed: false, throat: false });
      }

      // Delicate concentric contour rings inside the central black hole funnel throat
      for (const tr of [0.078, 0.148, 0.228]) {
        const ring = [];
        const ringSteps = 40;
        for (let j = 0; j < ringSteps; j++) {
          const ang = (j * Math.PI * 2) / ringSteps;
          ring.push(samplePoint(tr * Math.cos(ang), tr * Math.sin(ang)));
        }
        lines.push({ pts: ring, closed: true, throat: true });
      }

      this.gravityGridLines = lines;
    }

    gravityGridAlpha(fx) {
      if (this.paper || !this.gravityGridLines || this.gravityGridFade <= 0.004) return 0;
      let modeAlpha = this.layoutMode === 'rings' ? 1 : 0;
      if (this.layoutMorph) {
        const u = clamp01(this.layoutMorph.elapsed / Math.max(0.01, this.layoutMorph.duration));
        const fromRings = this.layoutMorph.fromMode === 'rings';
        const toRings = this.layoutMorph.toMode === 'rings';
        if (fromRings && !toRings) modeAlpha = 1 - smoothstep(0.0, 0.48, u);
        else if (!fromRings && toRings) modeAlpha = smoothstep(0.40, 1.0, u);
        else modeAlpha = toRings ? 1 : 0;
      }
      if (modeAlpha <= 0.004) return 0;
      const contextFade = this.routePair ? 0.22 : this.hover ? 0.68 : 1.0;
      const presetFade = this.preset === 'field' ? 0.86 : 1.0;
      return this.gravityGridFade * modeAlpha * fx.galaxyArcsAlpha * contextFade * presetFade;
    }

    collectGravityGridGL(project, alpha, outTracks) {
      if (!this.gravityGridLines || alpha <= 0.004) return;
      const baseA = 0.14 * alpha;
      for (const line of this.gravityGridLines) {
        const src = line.pts;
        let seg = [];
        let allVis = line.closed;
        const flush = closed => {
          if (seg.length >= 2) {
            outTracks.push({
              points: seg,
              closed,
              width: line.throat ? 0.85 : 0.96,
              color: [0.38, 0.78, 0.94, line.throat ? baseA * 0.92 : baseA],
              style: [0, 0, 0, 0]
            });
          }
          seg = [];
        };
        for (let i = 0; i < src.length; i++) {
          const pt = src[i];
          const p = project(pt);
          if (p.d <= 0.12) {
            allVis = false;
            flush(false);
            continue;
          }
          seg.push({ x: p.x, y: p.y, a: pt.a, boost: pt.boost });
        }
        flush(allVis);
      }
    }

    drawGravityGrid2D(project, alpha) {
      if (!this.gravityGridLines || alpha <= 0.004) return;
      const g = this.ctx;
      const baseA = 0.14 * alpha;
      g.save();
      g.lineWidth = 0.85;
      for (const line of this.gravityGridLines) {
        const src = line.pts;
        const n = src.length;
        if (n < 2) continue;
        // Estimate line peak curvature for subtle contour differentiation
        let maxBoost = 0;
        for (let i = 0; i < n; i++) if (src[i].boost > maxBoost) maxBoost = src[i].boost;
        const lineA = Math.min(0.32, baseA * (line.throat ? 1.15 : 0.78 + 0.55 * maxBoost));
        g.strokeStyle = 'rgba(98,198,238,' + lineA.toFixed(3) + ')';
        g.beginPath();
        let vis = false;
        const count = line.closed ? n + 1 : n;
        for (let i = 0; i < count; i++) {
          const pt = src[i % n];
          const p = project(pt);
          if (p.d <= 0.12) {
            vis = false;
            continue;
          }
          if (vis) g.lineTo(p.x, p.y);
          else g.moveTo(p.x, p.y);
          vis = true;
        }
        g.stroke();
      }
      g.restore();
    }

    activeOverviewGuides(fx) {
      if (this.paper) return [];
      const baseFade = fx.galaxyArcsAlpha * (this.routePair ? 0.35 : this.hover ? 0.58 : 1);
      if (baseFade <= 0.008) return [];
      if (this.layoutMorph) {
        const u = clamp01(this.layoutMorph.elapsed / Math.max(0.01, this.layoutMorph.duration));
        const outA = (1 - smoothstep(0.0, 0.45, u)) * baseFade;
        const inA = smoothstep(0.42, 1.0, u) * baseFade;
        const list = [];
        if (outA > 0.008) {
          for (const guide of this.layoutMorph.fromGuides) list.push({ guide, alpha: outA });
        }
        if (inA > 0.008) {
          for (const guide of this.layoutMorph.toGuides) list.push({ guide, alpha: inA });
        }
        return list;
      }
      const guides = this.layoutMeta?.guides || [];
      return guides.map(guide => ({ guide, alpha: baseFade }));
    }

    activeTowerYearFilter() {
      if (this.paper || this.layoutMode !== 'tower' || this.routePair || this.hover) return null;
      return this.hoverYear != null ? this.hoverYear : this.pinnedYear;
    }

    litTowerFloorYear() {
      if (this.paper || this.layoutMode !== 'tower' || this.routePair) return null;
      if (this.hover) {
        const hoveredNode = this.nodes.find(n => n.id === this.hover);
        if (hoveredNode?.year != null) return hoveredNode.year;
      }
      return this.hoverYear != null ? this.hoverYear : this.pinnedYear;
    }

    towerYearReadout(year) {
      const list = this.nodes.filter(n => n.year === year);
      const names = list.slice(0, 4).map(n => n.name);
      const suffix = list.length > 4 ? '等' : '';
      return year + ' 年楼层 · ' + list.length + ' 篇论文' + (names.length ? ' · ' + names.join('、') + suffix : '');
    }

    collectOverviewGuidesGL(project, activeGuides, outTracks) {
      const steps = 96;
      const litYear = this.litTowerFloorYear();
      const yearFilter = this.activeTowerYearFilter();
      let towerAlphaMax = 0;

      for (const { guide, alpha } of activeGuides) {
        if (guide.kind !== 'tower-floor') {
          const r = guide.radius;
          const y = guide.y;
          let segment = [];
          let allVisible = true;
          const flush = closed => {
            if (segment.length >= 2) {
              outTracks.push({
                points: segment,
                closed,
                width: 1.05,
                color: [0.56, 0.78, 0.92, 0.18 * alpha],
                style: [0, 0, 0, 0]
              });
            }
            segment = [];
          };
          for (let i = 0; i < steps; i++) {
            const ang = (i * Math.PI * 2) / steps;
            const p = project({ x: r * Math.cos(ang), y, z: r * Math.sin(ang) });
            if (p.d <= 0.1) {
              allVisible = false;
              flush(false);
              continue;
            }
            segment.push(p);
          }
          flush(allVisible);
          continue;
        }

        towerAlphaMax = Math.max(towerAlphaMax, alpha);
        const r = guide.radius;
        const innerR = guide.innerRadius || r * 0.42;
        const y = guide.y;
        const [cr, cg, cb] = guide.rgb || [0.56, 0.78, 0.92];
        const isLit = litYear != null && guide.year === litYear;
        const isDim = litYear != null && guide.year !== litYear;
        const outerA = (isLit ? 0.84 : isDim ? 0.14 : 0.42) * alpha;
        const innerA = (isLit ? 0.40 : isDim ? 0.07 : 0.17) * alpha;
        const spokeA = (isLit ? 0.30 : isDim ? 0.05 : 0.13) * alpha;
        const tickA = (isLit ? 0.55 : isDim ? 0.09 : 0.26) * alpha;

        const pushCircle = (rad, segCount, width, color) => {
          let seg = [];
          let allVis = true;
          const flush = closed => {
            if (seg.length >= 2) outTracks.push({ points: seg, closed, width, color, style: [0, 0, 0, 0] });
            seg = [];
          };
          for (let i = 0; i < segCount; i++) {
            const ang = (i * Math.PI * 2) / segCount;
            const p = project({ x: rad * Math.cos(ang), y, z: rad * Math.sin(ang) });
            if (p.d <= 0.1) {
              allVis = false;
              flush(false);
              continue;
            }
            seg.push(p);
          }
          flush(allVis);
        };

        pushCircle(r, steps, isLit ? 2.15 : 1.45, [cr, cg, cb, outerA]);
        pushCircle(innerR, 64, isLit ? 1.15 : 0.9, [cr, cg, cb, innerA]);
        pushCircle(0.08, 24, 1.0, [cr, cg, cb, isDim ? 0.14 * alpha : 0.48 * alpha]);

        for (let k = 0; k < 4; k++) {
          const ang = (k * Math.PI) / 2;
          const ca = Math.cos(ang);
          const sa = Math.sin(ang);
          const p0 = project({ x: innerR * ca, y, z: innerR * sa });
          const p1 = project({ x: r * ca, y, z: r * sa });
          if (p0.d > 0.1 && p1.d > 0.1) {
            outTracks.push({ points: [p0, p1], closed: false, width: 0.85, color: [cr, cg, cb, spokeA], style: [0, 0, 0, 0] });
          }
        }
        for (let k = 0; k < 8; k++) {
          const ang = (k * Math.PI) / 4;
          const ca = Math.cos(ang);
          const sa = Math.sin(ang);
          const p0 = project({ x: r * 0.91 * ca, y, z: r * 0.91 * sa });
          const p1 = project({ x: r * ca, y, z: r * sa });
          if (p0.d > 0.1 && p1.d > 0.1) {
            outTracks.push({ points: [p0, p1], closed: false, width: 1.05, color: [cr, cg, cb, tickA], style: [0, 0, 0, 0] });
          }
        }
      }

      // Central vertical time axis + per-paper vertical anchor stems to floor decks
      const towerMeta = this.layoutMeta?.towerMeta;
      if (this.layoutMode === 'tower' && towerMeta && towerAlphaMax > 0.01) {
        const stemMorph = this.layoutMorph
          ? smoothstep(0.55, 1.0, clamp01(this.layoutMorph.elapsed / Math.max(0.01, this.layoutMorph.duration)))
          : 1;
        const axisAlpha = towerAlphaMax * stemMorph;
        if (axisAlpha > 0.01) {
          const axisPts = [];
          const axisSegs = 24;
          for (let i = 0; i <= axisSegs; i++) {
            const y = lerp(towerMeta.axisBottom, towerMeta.axisTop, i / axisSegs);
            const p = project({ x: 0, y, z: 0 });
            if (p.d > 0.1) axisPts.push(p);
          }
          if (axisPts.length >= 2) {
            outTracks.push({
              points: axisPts,
              closed: false,
              width: 1.15,
              color: [0.64, 0.84, 0.98, 0.34 * axisAlpha],
              style: [0, 0, 0, 0]
            });
            const tip = axisPts[axisPts.length - 1];
            const prev = axisPts[axisPts.length - 2];
            const vx = tip.x - prev.x;
            const vy = tip.y - prev.y;
            const vLen = Math.hypot(vx, vy) || 1;
            const ux = vx / vLen;
            const uy = vy / vLen;
            const px = -uy;
            const py = ux;
            outTracks.push({
              points: [
                { x: tip.x - ux * 9 + px * 5, y: tip.y - uy * 9 + py * 5 },
                { x: tip.x, y: tip.y },
                { x: tip.x - ux * 9 - px * 5, y: tip.y - uy * 9 - py * 5 }
              ],
              closed: false,
              width: 1.25,
              color: [0.76, 0.90, 1.0, 0.52 * axisAlpha],
              style: [0, 0, 0, 0]
            });
          }

          if (towerMeta.floorByPaper) {
            for (const n of this.nodes) {
              const f = towerMeta.floorByPaper.get(n.id);
              if (!f) continue;
              const pTop = project(n);
              const pBot = project({ x: n.x, y: f.floorY, z: n.z });
              if (pTop.d <= 0.1 || pBot.d <= 0.1) continue;
              const isHoverNode = n.id === this.hover;
              const isHot = isHoverNode || (litYear != null && n.year === litYear);
              const isDim = yearFilter != null && n.year !== yearFilter;
              const [cr, cg, cb] = f.rgb;
              const stemA = (isHoverNode ? 0.88 : isDim ? 0.08 : isHot ? 0.56 : 0.32) * axisAlpha;
              outTracks.push({
                points: [pTop, pBot],
                closed: false,
                width: isHoverNode ? 1.85 : isHot ? 1.25 : 0.95,
                color: [cr, cg, cb, stemA],
                style: [0, 0, 0, 0]
              });
              // Tiny floor landing dot/ring riveting star onto its year platform
              const footPts = [];
              for (let j = 0; j < 16; j++) {
                const ang = (j * Math.PI * 2) / 16;
                const fp = project({ x: n.x + 0.036 * Math.cos(ang), y: f.floorY, z: n.z + 0.036 * Math.sin(ang) });
                if (fp.d > 0.1) footPts.push(fp);
              }
              if (footPts.length >= 6) {
                outTracks.push({
                  points: footPts,
                  closed: true,
                  width: isHoverNode ? 1.45 : 0.95,
                  color: [cr, cg, cb, Math.min(1, stemA * 1.15)],
                  style: [0, 0, 0, 0]
                });
              }
            }
          }
        }
      }
    }

    drawOverviewGuides2D(project, activeGuides) {
      if (!activeGuides.length) return;
      const g = this.ctx;
      const steps = 96;
      const litYear = this.litTowerFloorYear();
      const yearFilter = this.activeTowerYearFilter();
      let towerAlphaMax = 0;

      g.save();
      for (const { guide, alpha } of activeGuides) {
        if (guide.kind !== 'tower-floor') {
          const r = guide.radius;
          const y = guide.y;
          g.lineWidth = 1;
          g.strokeStyle = 'rgba(148,198,228,' + (0.19 * alpha).toFixed(3) + ')';
          g.beginPath();
          let visible = false;
          for (let i = 0; i <= steps; i++) {
            const ang = (i * Math.PI * 2) / steps;
            const p = project({ x: r * Math.cos(ang), y, z: r * Math.sin(ang) });
            if (p.d <= 0.1) {
              visible = false;
              continue;
            }
            if (visible) g.lineTo(p.x, p.y);
            else g.moveTo(p.x, p.y);
            visible = true;
          }
          g.stroke();
          continue;
        }

        towerAlphaMax = Math.max(towerAlphaMax, alpha);
        const r = guide.radius;
        const innerR = guide.innerRadius || r * 0.42;
        const y = guide.y;
        const rgbCsv = guide.rgbCsv || '148,198,228';
        const isLit = litYear != null && guide.year === litYear;
        const isDim = litYear != null && guide.year !== litYear;
        const outerA = (isLit ? 0.84 : isDim ? 0.14 : 0.42) * alpha;
        const innerA = (isLit ? 0.40 : isDim ? 0.07 : 0.17) * alpha;
        const spokeA = (isLit ? 0.30 : isDim ? 0.05 : 0.13) * alpha;
        const tickA = (isLit ? 0.55 : isDim ? 0.09 : 0.26) * alpha;

        const strokeCircle = (rad, segCount, lw, a) => {
          g.lineWidth = lw;
          g.strokeStyle = 'rgba(' + rgbCsv + ',' + a.toFixed(3) + ')';
          g.beginPath();
          let vis = false;
          for (let i = 0; i <= segCount; i++) {
            const ang = (i * Math.PI * 2) / segCount;
            const p = project({ x: rad * Math.cos(ang), y, z: rad * Math.sin(ang) });
            if (p.d <= 0.1) {
              vis = false;
              continue;
            }
            if (vis) g.lineTo(p.x, p.y);
            else g.moveTo(p.x, p.y);
            vis = true;
          }
          g.stroke();
        };

        strokeCircle(r, steps, isLit ? 2.0 : 1.3, outerA);
        strokeCircle(innerR, 64, isLit ? 1.05 : 0.85, innerA);
        strokeCircle(0.08, 24, 0.95, isDim ? 0.14 * alpha : 0.48 * alpha);

        g.lineWidth = 0.8;
        g.strokeStyle = 'rgba(' + rgbCsv + ',' + spokeA.toFixed(3) + ')';
        for (let k = 0; k < 4; k++) {
          const ang = (k * Math.PI) / 2;
          const p0 = project({ x: innerR * Math.cos(ang), y, z: innerR * Math.sin(ang) });
          const p1 = project({ x: r * Math.cos(ang), y, z: r * Math.sin(ang) });
          if (p0.d > 0.1 && p1.d > 0.1) {
            g.beginPath();
            g.moveTo(p0.x, p0.y);
            g.lineTo(p1.x, p1.y);
            g.stroke();
          }
        }
        g.lineWidth = 1;
        g.strokeStyle = 'rgba(' + rgbCsv + ',' + tickA.toFixed(3) + ')';
        for (let k = 0; k < 8; k++) {
          const ang = (k * Math.PI) / 4;
          const p0 = project({ x: r * 0.91 * Math.cos(ang), y, z: r * 0.91 * Math.sin(ang) });
          const p1 = project({ x: r * Math.cos(ang), y, z: r * Math.sin(ang) });
          if (p0.d > 0.1 && p1.d > 0.1) {
            g.beginPath();
            g.moveTo(p0.x, p0.y);
            g.lineTo(p1.x, p1.y);
            g.stroke();
          }
        }
      }

      const towerMeta = this.layoutMeta?.towerMeta;
      if (this.layoutMode === 'tower' && towerMeta && towerAlphaMax > 0.01) {
        const stemMorph = this.layoutMorph
          ? smoothstep(0.55, 1.0, clamp01(this.layoutMorph.elapsed / Math.max(0.01, this.layoutMorph.duration)))
          : 1;
        const axisAlpha = towerAlphaMax * stemMorph;
        if (axisAlpha > 0.01) {
          const pBotAx = project({ x: 0, y: towerMeta.axisBottom, z: 0 });
          const pTopAx = project({ x: 0, y: towerMeta.axisTop, z: 0 });
          if (pBotAx.d > 0.1 && pTopAx.d > 0.1) {
            g.lineWidth = 1.1;
            g.strokeStyle = 'rgba(164,214,250,' + (0.36 * axisAlpha).toFixed(3) + ')';
            g.beginPath();
            g.moveTo(pBotAx.x, pBotAx.y);
            g.lineTo(pTopAx.x, pTopAx.y);
            g.stroke();
            const vx = pTopAx.x - pBotAx.x;
            const vy = pTopAx.y - pBotAx.y;
            const len = Math.hypot(vx, vy) || 1;
            const ux = vx / len;
            const uy = vy / len;
            const px = -uy;
            const py = ux;
            g.strokeStyle = 'rgba(194,230,255,' + (0.54 * axisAlpha).toFixed(3) + ')';
            g.beginPath();
            g.moveTo(pTopAx.x - ux * 9 + px * 5, pTopAx.y - uy * 9 + py * 5);
            g.lineTo(pTopAx.x, pTopAx.y);
            g.lineTo(pTopAx.x - ux * 9 - px * 5, pTopAx.y - uy * 9 - py * 5);
            g.stroke();
          }

          if (towerMeta.floorByPaper) {
            for (const n of this.nodes) {
              const f = towerMeta.floorByPaper.get(n.id);
              if (!f) continue;
              const pTop = project(n);
              const pBot = project({ x: n.x, y: f.floorY, z: n.z });
              if (pTop.d <= 0.1 || pBot.d <= 0.1) continue;
              const isHoverNode = n.id === this.hover;
              const isHot = isHoverNode || (litYear != null && n.year === litYear);
              const isDim = yearFilter != null && n.year !== yearFilter;
              const stemA = (isHoverNode ? 0.88 : isDim ? 0.08 : isHot ? 0.56 : 0.32) * axisAlpha;
              g.lineWidth = isHoverNode ? 1.75 : isHot ? 1.2 : 0.9;
              g.strokeStyle = 'rgba(' + f.rgbCsv + ',' + stemA.toFixed(3) + ')';
              g.beginPath();
              g.moveTo(pTop.x, pTop.y);
              g.lineTo(pBot.x, pBot.y);
              g.stroke();
              g.fillStyle = 'rgba(' + f.rgbCsv + ',' + Math.min(1, stemA * 1.25).toFixed(3) + ')';
              g.beginPath();
              g.arc(pBot.x, pBot.y, 2.2, 0, Math.PI * 2);
              g.fill();
            }
          }
        }
      }
      g.restore();
    }

    updateOverviewGuideMarkers(project, camMat, activeGuides, occupied = null, useGL = false, glLeaders = null) {
      if (!this.guideLayer) return;
      if (!activeGuides.length) {
        for (const el of this.guideLabels) {
          if (!el.hidden) el.hidden = true;
        }
        return;
      }
      while (this.guideLabels.length < activeGuides.length) {
        const el = document.createElement('button');
        el.type = 'button';
        el.className = 'guide-year';
        el.hidden = true;
        el.tabIndex = -1;
        el.disabled = true;
        el.onpointerenter = () => {
          if (el.__guideKind !== 'tower-floor' || el.__guideYear == null) return;
          this.hoverYear = el.__guideYear;
          this.invalidate();
        };
        el.onpointerleave = () => {
          if (el.__guideKind !== 'tower-floor') return;
          if (this.hoverYear === el.__guideYear) {
            this.hoverYear = null;
            this.invalidate();
          }
        };
        el.onfocus = el.onpointerenter;
        el.onblur = el.onpointerleave;
        el.onclick = () => {
          if (el.__guideKind !== 'tower-floor' || el.__guideYear == null) return;
          this.pinnedYear = this.pinnedYear === el.__guideYear ? null : el.__guideYear;
          for (const btn of this.guideLabels) {
            if (btn.__guideKind === 'tower-floor') {
              btn.setAttribute('aria-pressed', String(this.pinnedYear === btn.__guideYear));
            }
          }
          this.spawnWorldRipple({ x: 0, y: el.__guideY || 0, z: 0 }, el.__guideRgb || [0.6, 0.88, 1.0], 0.48, 0.9, 0.8);
          this.invalidate();
        };
        this.guideLayer.append(el);
        this.guideLabels.push(el);
      }
      const rx = camMat[0];
      const rz = camMat[2];
      const rLen = Math.hypot(rx, rz);
      const ux = rLen > 0.05 ? rx / rLen : 1;
      const uz = rLen > 0.05 ? rz / rLen : 0;
      // Camera forward vector projected onto XZ (points toward viewer on foreground of disk/tower)
      const fxRaw = camMat[6];
      const fzRaw = camMat[8];
      const fLen = Math.hypot(fxRaw, fzRaw);
      const fx = fLen > 0.05 ? fxRaw / fLen : -uz;
      const fz = fLen > 0.05 ? fzRaw / fLen : ux;
      const dirs = [
        [ux, uz, 1],
        [ux * 0.82 + fx * 0.57, uz * 0.82 + fz * 0.57, 1],
        [ux * 0.82 - fx * 0.57, uz * 0.82 - fz * 0.57, 1],
        [fx, fz, 0],
        [-ux, -uz, -1],
        [-ux * 0.82 + fx * 0.57, -uz * 0.82 + fz * 0.57, -1]
      ];
      const placedBoxes = occupied ? [...occupied] : [...(this.overlayBoxes || [])];
      const intersects = (a, b) => a.x < b.r && a.r > b.x && a.y < b.b && a.b > b.y;
      const nudgeY = [0, -14, 14, -26, 26];
      const litYear = this.litTowerFloorYear();

      for (let i = 0; i < this.guideLabels.length; i++) {
        const el = this.guideLabels[i];
        const entry = activeGuides[i];
        if (!entry) {
          if (!el.hidden) el.hidden = true;
          continue;
        }
        const { guide, alpha } = entry;
        const isTower = guide.kind === 'tower-floor';
        el.__guideKind = guide.kind || 'ring';
        el.__guideYear = guide.year;
        el.__guideY = guide.y;
        el.__guideRgb = guide.rgb;

        if (el.textContent !== guide.label) el.textContent = guide.label;
        if (el.hidden) el.hidden = false;

        if (isTower) {
          if (!el.classList.contains('is-tower')) el.classList.add('is-tower');
          if (el.disabled) el.disabled = false;
          if (el.tabIndex !== 0) el.tabIndex = 0;
          if (el.__lastEraCsv !== guide.rgbCsv) {
            el.style.setProperty('--era-rgb', guide.rgbCsv || '142,188,218');
            el.style.setProperty('--era-hex', guide.hex || '#c4e8fb');
            el.__lastEraCsv = guide.rgbCsv;
          }
          const isActive = litYear === guide.year;
          const isDim = litYear != null && litYear !== guide.year;
          el.classList.toggle('is-active', isActive);
          el.classList.toggle('is-dim', isDim);
          const pinnedStr = String(this.pinnedYear === guide.year);
          if (el.getAttribute('aria-pressed') !== pinnedStr) el.setAttribute('aria-pressed', pinnedStr);
          const aria = guide.label + '，悬停高亮或点击筛选该年份论文';
          if (el.__lastAria !== aria) {
            el.setAttribute('aria-label', aria);
            el.__lastAria = aria;
          }
        } else {
          if (el.classList.contains('is-tower')) el.classList.remove('is-tower', 'is-active', 'is-dim');
          if (!el.disabled) el.disabled = true;
          if (el.tabIndex !== -1) el.tabIndex = -1;
          if (el.hasAttribute('aria-pressed')) el.removeAttribute('aria-pressed');
        }

        const lw = el.offsetWidth || (isTower ? 72 : 34);
        const lh = el.offsetHeight || (isTower ? 22 : 16);

        let chosen = null;
        anchorSearch: for (const [dx, dz, side] of dirs) {
          const p = project({ x: guide.radius * dx, y: guide.y, z: guide.radius * dz });
          if (p.d <= 0.12 || p.x < 4 || p.x > this.w - 4 || p.y < 14 || p.y > this.h - 14) continue;
          let baseLeft = side > 0 ? p.x + 8 : side < 0 ? p.x - lw - 8 : p.x - lw * 0.5;
          if (baseLeft + lw > this.w - 6) baseLeft = p.x - lw - 8;
          if (baseLeft < 6) baseLeft = p.x + 8;
          const left = Math.max(6, Math.min(this.w - lw - 6, baseLeft));
          for (const dy of nudgeY) {
            const top = Math.max(6, Math.min(this.h - lh - 6, p.y - lh * 0.5 + dy));
            const box = { x: left - 2, y: top - 2, r: left + lw + 2, b: top + lh + 2 };
            if (!placedBoxes.some(o => intersects(box, o))) {
              chosen = { left, top, box, ax: p.x, ay: p.y };
              break anchorSearch;
            }
          }
        }
        if (!chosen) {
          el.hidden = true;
          continue;
        }
        placedBoxes.push(chosen.box);
        const tf = 'translate3d(' + chosen.left.toFixed(1) + 'px,' + chosen.top.toFixed(1) + 'px,0)';
        if (el.__lastTf !== tf) {
          el.style.transform = tf;
          el.__lastTf = tf;
        }
        const effAlpha = isTower && litYear != null && litYear !== guide.year ? alpha * 0.42 : alpha;
        const op = effAlpha >= 0.995 ? '' : effAlpha.toFixed(3);
        if (el.__lastOp !== op) {
          el.style.opacity = op;
          el.__lastOp = op;
        }
        if (isTower) {
          const tx = Math.min(chosen.left + lw, Math.max(chosen.left, chosen.ax));
          const ty = Math.min(chosen.top + lh, Math.max(chosen.top, chosen.ay));
          const [cr, cg, cb] = guide.rgb || [0.56, 0.82, 0.95];
          const tickAlpha = effAlpha * (litYear === guide.year ? 0.78 : 0.42);
          if (useGL && glLeaders) {
            glLeaders.push({
              points: [{ x: chosen.ax, y: chosen.ay }, { x: tx, y: ty }],
              width: litYear === guide.year ? 1.45 : 1.05,
              color: [cr, cg, cb, tickAlpha]
            });
          } else if (!useGL && tickAlpha > 0.02) {
            const g = this.ctx;
            g.save();
            g.strokeStyle = 'rgba(' + (guide.rgbCsv || '142,208,240') + ',' + tickAlpha.toFixed(3) + ')';
            g.lineWidth = 1;
            g.beginPath();
            g.moveTo(chosen.ax, chosen.ay);
            g.lineTo(tx, ty);
            g.stroke();
            g.restore();
          }
        }
      }
    }

    collectTracksGL(project, fx, outTracks) {
      const helical = this.isHelicalSystem();
      const ringAlphaScale = helical ? 0.56 : 1.0;
      for (const [ti, track] of this.system.tracks.entries()) {
        const ts = fx.active ? fx.trackState(track) : { sweep: 1, radiusScale: 1, alpha: 1, tipGlow: 0 };
        if (ts.alpha <= 0.005 || ts.sweep <= 0.005) continue;
        const isStellar = track.radius < 0.15;
        const scaled = ts.radiusScale < 0.999 ? { ...track, radius: track.radius * ts.radiusScale } : track;
        const full = ts.sweep >= 0.999;
        const steps = full ? 64 : Math.max(4, Math.ceil(64 * ts.sweep));
        const startAng = full ? 0 : -Math.PI * 0.5 + ti * 0.85;
        const totalAng = full ? Math.PI * 2 : Math.PI * 2 * ts.sweep;
        const style = full ? [0, 0, 0, 0] : [0, -1, 0, ts.tipGlow * 2.3];
        let segment = [];
        let allVisible = full;
        const flush = closed => {
          if (segment.length >= 2) {
            outTracks.push({
              points: segment,
              closed,
              width: (isStellar ? 1.35 : 1.15) * (full ? (helical ? 0.86 : 1) : 1.15),
              color: isStellar
                ? [1.0, 0.82, 0.52, 0.30 * ts.alpha * ringAlphaScale]
                : [0.64, 0.84, 0.96, 0.28 * ts.alpha * ringAlphaScale],
              style
            });
          }
          segment = [];
        };
        const count = full ? steps : steps + 1;
        for (let i = 0; i < count; i++) {
          const ang = startAng + (totalAng * i) / steps;
          const p = project(this.paperOrbitPosition(this.center, scaled, ang, 0, this.systemMode, true));
          if (p.d <= 0.1) {
            allVisible = false;
            flush(false);
            continue;
          }
          segment.push(p);
        }
        flush(allVisible);
      }
      if (helical) this.collectHelicalTrailsGL(project, fx, outTracks);
    }

    collectHelicalTrailsGL(project, fx, outTracks) {
      if (!Atlas.helicalOrbitalPosition || !this.nodes.length) return;
      const wakeReveal = fx.active ? smoothstep(0.06, 0.92, fx.leadReveal) : 1;
      if (wakeReveal <= 0.01) return;

      const { length: trailLen, duration: trailDur } = this.helicalTrailSpec();
      const total = this.nodes.length;
      const megaTeam = total > 20;
      const baseSteps = total <= 12 ? 56 : total <= 25 ? 40 : 28;
      const activeId = this.hover || this.selected;
      const hasFocus = Boolean(activeId);
      const leadCount = this.nodes.reduce((acc, n) => acc + (n.lead ? 1 : 0), 0);

      // Central golden trajectory spine for single-lead stars and alphabetical mega-team collective cores
      if (leadCount <= 1 && Atlas.helicalSpinePosition) {
        const spineSteps = 32;
        const effLen = trailLen * 1.06 * wakeReveal;
        let seg = [];
        const flushSpine = () => {
          if (seg.length >= 2) {
            outTracks.push({
              points: seg,
              closed: false,
              width: hasFocus ? 1.85 : 2.35,
              color: [1.0, 0.84, 0.50, (hasFocus ? 0.44 : 0.74) * wakeReveal],
              style: [0.35, -3, 0.12, hasFocus ? 0.8 : 1.15]
            });
          }
          seg = [];
        };
        for (let k = 0; k <= spineSteps; k++) {
          const frac = k / spineSteps; // 0 = deep tail, 1 = leading central star
          const backDist = effLen * (1 - frac);
          const p = project(Atlas.helicalSpinePosition(this.center, backDist));
          if (p.d <= 0.1) {
            flushSpine();
            continue;
          }
          seg.push(p);
        }
        flushSpine();
      }

      for (const n of this.nodes) {
        if (!n.orbit) continue;
        const { track, phase } = n.orbit;
        if (n.lead && track.radius < 1e-4) continue; // Single-lead star at center uses the golden spine above
        const ts = fx.active ? fx.trackState(track) : null;
        const scaledTrack =
          ts && ts.radiusScale < 0.999 ? { ...track, radius: track.radius * ts.radiusScale } : track;
        const bodyRev = fx.active ? (n.lead ? fx.leadReveal : fx.planetState(n).reveal) : 1;
        const rev = bodyRev * wakeReveal;
        if (rev <= 0.02) continue;

        const isHot = n.id === activeId;
        const isPeer = Boolean(activeId && this.peers?.has(n.id));
        const isDim = hasFocus && !isHot && !isPeer;
        const effLen = trailLen * (n.lead ? 1.04 : 1.0) * rev;
        const effDur = trailDur * rev;
        const nowAngle = phase + this.orbitTime * track.speed;
        const omega = track.speed * 1.65;
        const minSteps = isHot ? 60 : n.lead ? 54 : baseSteps;
        const steps = Math.max(minSteps, Math.min(110, Math.ceil(omega * effDur * 8.5)));

        let color;
        let width;
        let glow;
        if (n.lead) {
          // Multi-lead co-first golden double/triple-helix DNA braid
          const a = (isDim ? 0.36 : isHot ? 0.96 : 0.80) * rev;
          color = [1.0, 0.84, 0.50, a];
          width = isHot ? 2.75 : 2.1;
          glow = isHot ? 1.35 : 0.95;
        } else {
          const a = megaTeam
            ? (isHot ? 0.92 : isPeer ? 0.50 : isDim ? 0.055 : 0.145) * rev
            : (isHot ? 0.92 : isPeer ? 0.56 : isDim ? 0.09 : 0.34) * rev;
          color = [
            lerp(n.rgb01[0], 0.78, 0.25),
            lerp(n.rgb01[1], 0.92, 0.25),
            lerp(n.rgb01[2], 1.0, 0.25),
            a
          ];
          width = isHot ? 2.25 : isPeer ? 1.45 : megaTeam ? 0.90 : 1.22;
          glow = isHot ? 1.35 : isPeer ? 0.82 : megaTeam ? 0.38 : 0.62;
        }

        let seg = [];
        const flush = () => {
          if (seg.length >= 2) {
            outTracks.push({
              points: seg,
              closed: false,
              width,
              color,
              style: [n.lead ? 0.42 : 0.28, -3, n.seed, glow]
            });
          }
          seg = [];
        };
        for (let k = 0; k <= steps; k++) {
          const frac = k / steps; // 0 = tail, 1 = current planet/star head
          const backFrac = 1 - frac;
          const backDist = effLen * backFrac;
          const tau = effDur * backFrac;
          const p = project(Atlas.helicalOrbitalPosition(this.center, scaledTrack, nowAngle - omega * tau, backDist));
          if (p.d <= 0.1) {
            flush();
            continue;
          }
          seg.push(p);
        }
        flush();
      }
    }

    collectRipplesGL(project, outRipples) {
      for (const rip of this.ripples) {
        const age = (this.shaderTime - rip.born) / rip.duration;
        if (age < 0 || age >= 1) continue;
        const radius = rip.maxRadius * (0.18 + 0.82 * (1 - (1 - age) ** 2));
        const fade = (1 - age) ** 1.6 * rip.alpha;
        const pts = [];
        let ok = true;
        for (let i = 0; i < 48; i++) {
          const ang = (i * Math.PI * 2) / 48;
          const p = project({
            x: rip.x + Math.cos(ang) * radius,
            y: rip.y + Math.sin(ang) * radius * 0.42,
            z: rip.z + Math.sin(ang) * radius * 0.9
          });
          if (p.d <= 0.1) {
            ok = false;
            break;
          }
          pts.push(p);
        }
        if (ok && pts.length >= 3) {
          outRipples.push({
            points: pts,
            width: 2.2 * (1 - age * 0.45),
            color: [rip.color[0], rip.color[1], rip.color[2], fade]
          });
        }
      }
    }

    computeBackbonePairs(papers, pairs) {
      // Kruskal Maximum Spanning Forest: preserves strongest spine of EVERY connected constellation
      const parent = new Map(papers.map(p => [p.id, p.id]));
      const find = id => {
        let cur = id;
        while (parent.get(cur) !== cur) {
          parent.set(cur, parent.get(parent.get(cur)));
          cur = parent.get(cur);
        }
        return cur;
      };
      const backbone = [];
      for (const pair of pairs) {
        const ra = find(pair.left.id);
        const rb = find(pair.right.id);
        if (ra !== rb) {
          parent.set(ra, rb);
          backbone.push(pair);
        }
      }
      return backbone;
    }

    paintPaperLinks(points, project, useGL, glArcs, arcAlpha = 1) {
      const byId = new Map(points.map(p => [p.n.id, p]));
      const touches = (pair, id) => pair.left.id === id || pair.right.id === id;
      const limit = Math.min(this.edgeLimit, Math.max(2, Math.ceil(this.paperLabelBudget() / 2)));
      if (
        this.edgeFocus !== this.hover ||
        this.edgeCollection !== this.collection ||
        this.drawnLimit !== limit ||
        this.edgePinned !== this.hotEdge
      ) {
        this.edgeFocus = this.hover;
        this.edgeCollection = this.collection;
        this.drawnLimit = limit;
        this.edgePinned = this.hotEdge;
        const all = this.pairs;
        const spine = this.backbonePairs || all;
        if (this.routePair) {
          this.visiblePairs = [this.routePair];
        } else if (this.hover) {
          // Hovering a paper star expands ALL of its coauthor arcs while keeping dimmed constellation spines
          const active = all.filter(p => touches(p, this.hover));
          const activeSet = new Set(active);
          this.visiblePairs = [...active, ...spine.filter(p => !activeSet.has(p))];
        } else {
          this.visiblePairs = spine.slice();
        }
        if (!this.routePair && this.hotEdge && !this.visiblePairs.includes(this.hotEdge)) {
          this.visiblePairs = [this.hotEdge, ...this.visiblePairs];
        }
      }
      const arcs = [];
      if (arcAlpha <= 0.005) return arcs;
      const g = this.ctx;
      const yearFilter = this.activeTowerYearFilter();
      for (const [idx, pair] of this.visiblePairs.entries()) {
        const a = byId.get(pair.left.id);
        const b = byId.get(pair.right.id);
        if (Math.min(a.d, b.d) <= 0.1) continue;
        const c = project(paperArcControlPoint(a.n, b.n));
        if (c.d <= 0.1) continue;
        const sameYearBoth = yearFilter != null && a.n.year === yearFilter && b.n.year === yearFilter;
        const touchesYear = yearFilter != null && (a.n.year === yearFilter || b.n.year === yearFilter);
        const hot =
          pair === this.routePair ||
          this.hotEdge === pair ||
          (this.hover && touches(pair, this.hover)) ||
          sameYearBoth;
        const dim =
          ((this.hover || this.hotEdge) && !hot) ||
          (yearFilter != null && !touchesYear);
        const edgeAlphaScale = yearFilter != null && !touchesYear ? 0.16 : 1;
        const weight = Math.min(2.5, 0.8 + Math.log2(1 + pair.count) * 0.36);

        if (useGL) {
          const pts = sampleQuadBezier(a, c, b, 32);
          const effA = arcAlpha * edgeAlphaScale;
          const color = dim
            ? [0.58, 0.78, 0.92, 0.16 * effA]
            : hot
              ? [0.68, 0.95, 0.98, 0.92 * effA]
              : [0.52, 0.83, 0.92, 0.56 * effA];
          const pulseCount = dim ? 0 : hot ? 2 : this.preset !== 'field' ? 1 : 0;
          glArcs.push({
            points: pts,
            width: hot ? weight * 2.1 : weight * 1.45,
            color,
            style: [hot ? 0.24 : 0.12, pulseCount, idx * 0.31, hot ? 1.35 : 0.68]
          });
        } else {
          g.save();
          g.globalAlpha = arcAlpha * edgeAlphaScale;
          g.beginPath();
          g.moveTo(a.x, a.y);
          g.quadraticCurveTo(c.x, c.y, b.x, b.y);
          g.strokeStyle = dim ? 'rgba(161,208,238,.14)' : hot ? '#b7edf5' : 'rgba(142,211,231,.48)';
          g.lineWidth = weight;
          g.stroke();
          if (hot && this.preset === 'nebula') {
            const phase = this.motion.matches ? 0.31 : (this.last % 9000) / 9000;
            for (const t of [phase, 1 - phase]) {
              const u = 1 - t;
              const x = u * u * a.x + 2 * t * u * c.x + t * t * b.x;
              const y = u * u * a.y + 2 * t * u * c.y + t * t * b.y;
              g.fillStyle = '#cbf8ff';
              g.beginPath();
              g.arc(x, y, 1.6, 0, Math.PI * 2);
              g.fill();
            }
          }
          g.restore();
        }
        arcs.push({ pair, a, b, c });
      }
      return arcs;
    }

    paperLabelBudget() {
      const atHome = Math.max(5, Math.min(32, Math.floor((this.w * this.h) / 19500)));
      return Math.max(3, Math.round(atHome * Math.min(1.6, this.zoomRatio)));
    }

    showCoauthorCard(pair, path, event, touch = false) {
      clearTimeout(this.cardTimer);
      if (this.cardPair !== pair) {
        this.cardPath?.removeAttribute('aria-describedby');
        this.cardPair = pair;
        this.cardPath = path;
        this.hotEdge = pair;
        this.cardFraction = null;
        this.cardPointer = null;
        this.card.querySelector('.coauthor-count').textContent = pair.count;
        for (const side of ['left', 'right']) {
          const name = this.card.querySelector('.coauthor-' + side);
          name.textContent = pair[side].short;
          name.style.setProperty('--paper-color', pair[side].color);
        }
        const names = this.coauthorNames(pair.left, pair.right);
        this.card.querySelector('.coauthor-names').textContent =
          names.slice(0, 3).join('、') + (names.length > 3 ? ' 等' : '');
        path.setAttribute('aria-describedby', 'edge-author-names');
      }
      this.touchCard = touch;
      if (event) {
        const bounds = this.stage.getBoundingClientRect();
        const x = event.clientX - bounds.left;
        const y = event.clientY - bounds.top;
        if (!this.cardPointer || Math.hypot(x - this.cardPointer.x, y - this.cardPointer.y) > 18) {
          this.cardPointer = { x, y };
          this.cardFraction = null;
        }
      }
      this.invalidate();
    }

    leaveCoauthorCard() {
      clearTimeout(this.cardTimer);
      if (this.touchCard || this.cardPath?.matches(':focus-visible')) return;
      this.cardTimer = setTimeout(() => this.clearCoauthorCard(), 220);
    }

    clearCoauthorCard() {
      if (!this.cardPair) return;
      clearTimeout(this.cardTimer);
      this.cardPath.removeAttribute('aria-describedby');
      this.cardPair = null;
      this.cardPath = null;
      this.hotEdge = null;
      this.touchCard = false;
      this.card.hidden = true;
      this.invalidate();
    }

    openEdgeComparison(pair) {
      this.clearCoauthorCard();
      this.compare(pair.left, pair.right);
    }

    placeCoauthorCard(arcs, occupied, useGL, glLeaders) {
      const arc = arcs.find(item => item.pair === this.cardPair);
      if (!arc) {
        this.clearCoauthorCard();
        return;
      }
      const { a, b, c } = arc;
      const point = t => {
        const u = 1 - t;
        return {
          x: u * u * a.x + 2 * u * t * c.x + t * t * b.x,
          y: u * u * a.y + 2 * u * t * c.y + t * t * b.y
        };
      };
      const inView = p => p.x >= 0 && p.x <= this.w && p.y >= 0 && p.y <= this.h;
      let anchor = this.cardFraction == null ? null : point(this.cardFraction);
      if (!anchor || !inView(anchor)) {
        const target = this.cardPointer || point(0.5);
        let best = Infinity;
        for (let i = 0; i <= 48; i++) {
          const t = i / 48;
          const p = point(t);
          const distance = Math.hypot(p.x - target.x, p.y - target.y);
          if (inView(p) && distance < best) {
            best = distance;
            anchor = p;
            this.cardFraction = t;
          }
        }
        if (best === Infinity) {
          this.clearCoauthorCard();
          return;
        }
      }
      this.card.hidden = false;
      const w = this.card.offsetWidth;
      const h = this.card.offsetHeight;
      const { x, y } = anchor;
      const gap = 14;
      const choices = [
        [x + gap, y - h / 2],
        [x - w - gap, y - h / 2],
        [x - w / 2, y + gap],
        [x - w / 2, y - h - gap],
        [x + gap, y + gap],
        [x - w - gap, y + gap],
        [x + gap, y - h - gap],
        [x - w - gap, y - h - gap]
      ];
      let left;
      let top;
      let best = Infinity;
      let clear = false;
      const consider = (cx, cy) => {
        const l = Math.max(8, Math.min(this.w - w - 8, cx));
        const t = Math.max(8, Math.min(this.h - h - 8, cy));
        const right = l + w;
        const bottom = t + h;
        let overlap = 0;
        if (x >= l - 4 && x <= right + 4 && y >= t - 4 && y <= bottom + 4) return;
        for (const box of occupied) {
          const overlapX = Math.max(0, Math.min(right + 3, box.r) - Math.max(l - 3, box.x));
          const overlapY = Math.max(0, Math.min(bottom + 3, box.b) - Math.max(t - 3, box.y));
          overlap += overlapX * overlapY * (this.overlayBoxes.includes(box) ? 10 : 1);
        }
        const distance = Math.hypot(Math.max(l - x, 0, x - right), Math.max(t - y, 0, y - bottom));
        const cost = (overlap ? 1000 + overlap : 0) + distance + Math.hypot(l - cx, t - cy) * 0.1;
        if (cost < best) {
          best = cost;
          left = l;
          top = t;
          clear = !overlap;
        }
      };
      for (const [cx, cy] of choices) consider(cx, cy);
      if (!clear) {
        const xMin = Math.max(8, x - w - 84);
        const xMax = Math.min(this.w - w - 8, x + 84);
        const yMin = Math.max(8, y - h - 84);
        const yMax = Math.min(this.h - h - 8, y + 84);
        for (let cy = yMin; cy < yMax + 16; cy += 16) {
          for (let cx = xMin; cx < xMax + 16; cx += 16) consider(Math.min(cx, xMax), Math.min(cy, yMax));
        }
      }
      if (left == null) {
        left = 8;
        top = y < this.h / 2 ? this.h - h - 8 : 8;
      }
      this.card.style.transform = 'translate(' + Math.round(left) + 'px,' + Math.round(top) + 'px)';
      const tx = Math.min(left + w, Math.max(left, x));
      const ty = Math.min(top + h, Math.max(top, y));
      if (useGL) {
        glLeaders.push({
          points: [{ x, y }, { x: tx, y: ty }],
          width: 1.35,
          color: [0.58, 0.80, 0.86, 0.88]
        });
        glLeaders.push({
          points: [{ x: x - 1.5, y }, { x: x + 1.5, y }],
          width: 3.0,
          color: [0.75, 0.95, 0.93, 0.95]
        });
      } else {
        const g = this.ctx;
        g.save();
        g.beginPath();
        g.moveTo(x, y);
        g.lineTo(tx, ty);
        g.strokeStyle = '#8ab8c7';
        g.lineWidth = 1;
        g.stroke();
        g.beginPath();
        g.arc(x, y, 2.8, 0, 2 * Math.PI);
        g.fillStyle = '#c0f1ec';
        g.fill();
        g.restore();
      }
    }

    updateEdgeTargets(arcs) {
      const visible = new Set();
      for (const { pair, a, b, c } of arcs) {
        if (
          Math.max(a.x, b.x, c.x) < 0 ||
          Math.min(a.x, b.x, c.x) > this.w ||
          Math.max(a.y, b.y, c.y) < 0 ||
          Math.min(a.y, b.y, c.y) > this.h
        ) {
          continue;
        }
        visible.add(pair);
        let path = this.edgeTargets.get(pair);
        if (!path) {
          path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
          path.setAttribute('class', 'paper-edge');
          path.setAttribute('tabindex', '0');
          path.setAttribute('role', 'button');
          path.setAttribute('aria-label', pair.left.short + ' 与 ' + pair.right.short + '，' + pair.count + ' 位共同作者，查看署名对比');
          let pointerType;
          path.onpointerdown = e => {
            pointerType = e.pointerType;
          };
          path.onpointerenter = path.onpointermove = e => {
            if (e.pointerType !== 'touch' && !e.buttons && !this.pointers.size) this.showCoauthorCard(pair, path, e);
          };
          path.onpointerleave = e => {
            if (e.pointerType !== 'touch' && this.cardPair === pair) this.leaveCoauthorCard();
          };
          path.onfocus = () => {
            if (path.matches(':focus-visible')) this.showCoauthorCard(pair, path);
          };
          path.onblur = e => {
            if (this.cardPair === pair && !this.touchCard && !this.card.contains(e.relatedTarget)) {
              this.clearCoauthorCard();
            }
          };
          path.onclick = e => {
            if (e.detail && this.draggedEdge) return;
            if (e.detail && (e.pointerType || pointerType) === 'touch') this.showCoauthorCard(pair, path, e, true);
            else this.openEdgeComparison(pair);
          };
          path.onkeydown = e => {
            if (e.key !== 'Enter' && e.key !== ' ') return;
            e.preventDefault();
            if (!e.repeat) this.openEdgeComparison(pair);
          };
          this.edgeLayer.append(path);
          this.edgeTargets.set(pair, path);
        }
        const dAttr =
          'M' +
          a.x.toFixed(1) +
          ' ' +
          a.y.toFixed(1) +
          ' Q' +
          c.x.toFixed(1) +
          ' ' +
          c.y.toFixed(1) +
          ' ' +
          b.x.toFixed(1) +
          ' ' +
          b.y.toFixed(1);
        if (path.__lastD !== dAttr) {
          path.setAttribute('d', dAttr);
          path.__lastD = dAttr;
        }
      }
      for (const [pair, path] of this.edgeTargets) {
        if (!visible.has(pair)) {
          path.remove();
          this.edgeTargets.delete(pair);
          if (this.cardPair === pair) this.clearCoauthorCard();
        }
      }
    }

    placeRoleLabels(arcs, occupied, useGL, glLeaders) {
      const visible = new Set();
      for (const { pair, a, b } of arcs) {
        let label = this.linkButtons.get(pair);
        if (!label) {
          const el = document.createElement('button');
          el.type = 'button';
          const roleClass =
            pair.label === '共同第一作者'
              ? ' role-roche'
              : pair.label === '共同通讯作者'
                ? ' role-lensing'
                : pair.label === '共同指导'
                  ? ' role-hohmann'
                  : '';
          el.className = 'galaxy-link-label role-evidence' + roleClass;
          el.textContent = pair.label;
          el.title = a.n.name + ' ↔ ' + b.n.name + ' · ' + pair.label;
          el.setAttribute('aria-label', el.title + '，查看署名依据');
          el.onclick = () => this.showRole(pair);
          const enter = () => {
            this.hotEdge = pair;
            this.invalidate();
          };
          const leave = () => {
            if (this.hotEdge === pair) this.hotEdge = null;
            this.invalidate();
          };
          el.onpointerenter = enter;
          el.onfocus = enter;
          el.onpointerleave = leave;
          el.onblur = leave;
          this.linkLayer.append(el);
          label = { el };
          this.linkButtons.set(pair, label);
        }
        visible.add(pair);
        if (label.revision !== this.labelRevision) label.el.hidden = false;
      }
      for (const pair of visible) {
        const label = this.linkButtons.get(pair);
        if (label.revision === this.labelRevision) continue;
        label.w = label.el.offsetWidth;
        label.h = label.el.offsetHeight;
        label.revision = this.labelRevision;
      }
      for (const { pair, a, b, c } of arcs) {
        const { el, w, h } = this.linkButtons.get(pair);
        let placed = false;
        const samples = [0.5, 0.38, 0.62, 0.26, 0.74].map(t => {
          const u = 1 - t;
          return {
            x: u * u * a.x + 2 * u * t * c.x + t * t * b.x,
            y: u * u * a.y + 2 * u * t * c.y + t * t * b.y
          };
        });
        const offsets = [
          [0, 0],
          [24, 0],
          [-24, 0],
          [0, 25],
          [0, -25],
          [42, 16],
          [-42, -16],
          [42, -16],
          [-42, 16]
        ];
        placement: for (const [dx, dy] of offsets) {
          for (const { x, y } of samples) {
            if (x < 0 || x > this.w || y < 0 || y > this.h) continue;
            const left = Math.max(3, Math.min(this.w - w - 3, x + dx - w / 2));
            const top = y + dy - h / 2;
            const box = { x: left - 2, y: top - 2, r: left + w + 2, b: top + h + 2 };
            if (
              top < 3 ||
              top + h > this.h - 3 ||
              occupied.some(o => o.x < box.r && o.r > box.x && o.y < box.b && o.b > box.y)
            ) {
              continue;
            }
            if (dx || dy) {
              if (useGL) {
                glLeaders.push({
                  points: [{ x, y }, { x: left + w / 2, y: top + h / 2 }],
                  width: 1.2,
                  color: [0.56, 0.78, 0.86, 0.82]
                });
              } else {
                const g = this.ctx;
                g.beginPath();
                g.moveTo(x, y);
                g.lineTo(left + w / 2, top + h / 2);
                g.strokeStyle = '#84bacd';
                g.lineWidth = 1;
                g.stroke();
              }
            }
            el.style.transform = 'translate(' + left.toFixed(1) + 'px,' + top.toFixed(1) + 'px)';
            occupied.push(box);
            placed = true;
            break placement;
          }
        }
        el.hidden = !placed;
      }
      for (const [pair, { el }] of this.linkButtons) {
        if (!visible.has(pair)) {
          el.remove();
          this.linkButtons.delete(pair);
        }
      }
    }

    drawTracks2D(project, fx = IDLE_FX) {
      const g = this.ctx;
      const helical = this.isHelicalSystem();
      const ringAlphaScale = helical ? 0.54 : 1.0;
      g.save();
      g.lineWidth = helical ? 0.85 : 1;
      for (const [ti, track] of this.system.tracks.entries()) {
        const ts = fx.active ? fx.trackState(track) : { sweep: 1, radiusScale: 1, alpha: 1, tipGlow: 0 };
        if (ts.alpha <= 0.005 || ts.sweep <= 0.005) continue;
        const isStellar = track.radius < 0.15;
        const scaled = ts.radiusScale < 0.999 ? { ...track, radius: track.radius * ts.radiusScale } : track;
        const full = ts.sweep >= 0.999;
        const steps = full ? 64 : Math.max(4, Math.ceil(64 * ts.sweep));
        const startAng = full ? 0 : -Math.PI * 0.5 + ti * 0.85;
        const totalAng = full ? Math.PI * 2 : Math.PI * 2 * ts.sweep;
        g.globalAlpha = ts.alpha * ringAlphaScale;
        g.strokeStyle = isStellar ? 'rgba(255,210,142,.28)' : 'rgba(169,206,231,.30)';
        g.beginPath();
        let visible = false;
        let tipPt = null;
        for (let i = 0; i <= steps; i++) {
          const p = project(
            this.paperOrbitPosition(this.center, scaled, startAng + (totalAng * i) / steps, 0, this.systemMode, true)
          );
          if (p.d <= 0.1) {
            visible = false;
            continue;
          }
          if (visible) g.lineTo(p.x, p.y);
          else g.moveTo(p.x, p.y);
          visible = true;
          tipPt = p;
        }
        g.stroke();
        if (!full && ts.tipGlow > 0.04 && tipPt) {
          g.globalAlpha = ts.tipGlow * 0.95;
          g.fillStyle = isStellar ? '#ffe7b3' : '#ccf6ff';
          g.beginPath();
          g.arc(tipPt.x, tipPt.y, 2.6, 0, Math.PI * 2);
          g.fill();
        }
      }
      g.restore();
      if (helical) this.drawHelicalTrails2D(project, fx);
    }

    drawHelicalTrails2D(project, fx = IDLE_FX) {
      if (!Atlas.helicalOrbitalPosition || !this.nodes.length) return;
      const wakeReveal = fx.active ? smoothstep(0.06, 0.92, fx.leadReveal) : 1;
      if (wakeReveal <= 0.01) return;

      const g = this.ctx;
      const { length: trailLen, duration: trailDur } = this.helicalTrailSpec();
      const total = this.nodes.length;
      const megaTeam = total > 20;
      const baseSteps = total <= 12 ? 48 : total <= 25 ? 36 : 24;
      const activeId = this.hover || this.selected;
      const hasFocus = Boolean(activeId);
      const leadCount = this.nodes.reduce((acc, n) => acc + (n.lead ? 1 : 0), 0);

      g.save();
      g.lineCap = 'round';
      g.lineJoin = 'round';

      if (leadCount <= 1 && Atlas.helicalSpinePosition) {
        const effLen = trailLen * 1.06 * wakeReveal;
        const pTail = project(Atlas.helicalSpinePosition(this.center, effLen));
        const pHead = project(this.center);
        if (pTail.d > 0.1 && pHead.d > 0.1) {
          const grad = g.createLinearGradient(pTail.x, pTail.y, pHead.x, pHead.y);
          grad.addColorStop(0, 'rgba(255,214,132,0)');
          grad.addColorStop(0.55, 'rgba(255,214,132,' + ((hasFocus ? 0.24 : 0.42) * wakeReveal).toFixed(3) + ')');
          grad.addColorStop(1, 'rgba(255,232,175,' + ((hasFocus ? 0.52 : 0.80) * wakeReveal).toFixed(3) + ')');
          g.strokeStyle = grad;
          g.lineWidth = hasFocus ? 1.5 : 2.0;
          g.beginPath();
          g.moveTo(pTail.x, pTail.y);
          g.lineTo(pHead.x, pHead.y);
          g.stroke();
        }
      }

      for (const n of this.nodes) {
        if (!n.orbit) continue;
        const { track, phase } = n.orbit;
        if (n.lead && track.radius < 1e-4) continue;
        const ts = fx.active ? fx.trackState(track) : null;
        const scaledTrack =
          ts && ts.radiusScale < 0.999 ? { ...track, radius: track.radius * ts.radiusScale } : track;
        const bodyRev = fx.active ? (n.lead ? fx.leadReveal : fx.planetState(n).reveal) : 1;
        const rev = bodyRev * wakeReveal;
        if (rev <= 0.02) continue;

        const isHot = n.id === activeId;
        const isPeer = Boolean(activeId && this.peers?.has(n.id));
        const isDim = hasFocus && !isHot && !isPeer;
        const effLen = trailLen * (n.lead ? 1.04 : 1.0) * rev;
        const effDur = trailDur * rev;
        const nowAngle = phase + this.orbitTime * track.speed;
        const omega = track.speed * 1.65;
        const minSteps = isHot ? 52 : n.lead ? 48 : baseSteps;
        const steps = Math.max(minSteps, Math.min(96, Math.ceil(omega * effDur * 7.5)));

        const pts = [];
        for (let k = 0; k <= steps; k++) {
          const frac = k / steps;
          const backFrac = 1 - frac;
          const p = project(
            Atlas.helicalOrbitalPosition(this.center, scaledTrack, nowAngle - omega * (effDur * backFrac), effLen * backFrac)
          );
          if (p.d > 0.1) pts.push(p);
        }
        if (pts.length < 2) continue;

        const first = pts[0];
        const last = pts[pts.length - 1];
        const rgb = n.lead ? '255,214,132' : n.color;
        const alpha = n.lead
          ? (isDim ? 0.34 : isHot ? 0.92 : 0.78) * rev
          : megaTeam
            ? (isHot ? 0.90 : isPeer ? 0.48 : isDim ? 0.05 : 0.14) * rev
            : (isHot ? 0.90 : isPeer ? 0.54 : isDim ? 0.09 : 0.34) * rev;
        const grad = g.createLinearGradient(first.x, first.y, last.x, last.y);
        grad.addColorStop(0, 'rgba(' + rgb + ',0)');
        grad.addColorStop(0.55, 'rgba(' + rgb + ',' + (alpha * 0.48).toFixed(3) + ')');
        grad.addColorStop(1, 'rgba(' + rgb + ',' + alpha.toFixed(3) + ')');
        g.strokeStyle = grad;
        g.lineWidth = n.lead ? (isHot ? 2.1 : 1.6) : isHot ? 1.9 : isPeer ? 1.25 : megaTeam ? 0.8 : 1.05;
        g.beginPath();
        g.moveTo(pts[0].x, pts[0].y);
        for (let k = 1; k < pts.length; k++) g.lineTo(pts[k].x, pts[k].y);
        g.stroke();
      }
      g.restore();
    }

    drawCore2D(n, x, y, r) {
      const g = this.ctx;
      g.drawImage(n.glow, x - r * 5, y - r * 5, r * 10, r * 10);
      g.fillStyle = n.lead ? '#ffe2ac' : '#f0f6ff';
      g.beginPath();
      for (let i = 0; i < 8; i++) {
        const angle = (i * Math.PI) / 4;
        const len = i % 2 ? r * 0.25 : r * 1.75;
        g.lineTo(x + Math.cos(angle) * len, y + Math.sin(angle) * len);
      }
      g.closePath();
      g.fill();
      g.beginPath();
      g.arc(x, y, r * 0.56, 0, Math.PI * 2);
      g.fillStyle = '#fff9e8';
      g.fill();
    }

    renderTransitionVisuals(project, fx, useGL, warpCenter, glTracks, glArcs, glRipples, glStars, glPlanets) {
      const tr = this.transition;
      if (!tr || !fx.active) return;
      const g = this.ctx;
      const wcx = warpCenter ? warpCenter.x : this.w * 0.5;
      const wcy = warpCenter ? warpCenter.y : this.h * 0.49;

      // 1. Departing star system soft outer-to-inner contraction (return & hop)
      if (tr.ghostSystem && fx.ghostSystemAlpha > 0.008) {
        const gs = tr.ghostSystem;
        const fold = fx.ghostSystemFold;
        const gsAlpha = fx.ghostSystemAlpha;
        const radiusScale = Math.max(0.14, 1 - 0.84 * fold);
        for (const track of gs.tracks) {
          const isStellar = track.radius < 0.15;
          const scaled = { ...track, radius: track.radius * radiusScale };
          if (useGL) {
            let segment = [];
            let allVis = true;
            const flush = closed => {
              if (segment.length >= 2) {
                glTracks.push({
                  points: segment,
                  closed,
                  width: isStellar ? 1.25 : 1.05,
                  color: isStellar
                    ? [1.0, 0.82, 0.52, 0.28 * gsAlpha]
                    : [0.64, 0.84, 0.96, 0.25 * gsAlpha]
                });
              }
              segment = [];
            };
            for (let i = 0; i < 72; i++) {
              const p = project(this.paperOrbitPosition(gs.center, scaled, (i * Math.PI * 2) / 72, 0, gs.systemMode, true));
              if (p.d <= 0.1) {
                allVis = false;
                flush(false);
                continue;
              }
              segment.push(p);
            }
            flush(allVis);
          } else {
            g.save();
            g.globalAlpha = gsAlpha;
            g.lineWidth = 1;
            g.strokeStyle = isStellar ? 'rgba(255,210,142,.25)' : 'rgba(169,206,231,.26)';
            g.beginPath();
            let vis = false;
            for (let i = 0; i <= 72; i++) {
              const p = project(this.paperOrbitPosition(gs.center, scaled, (i * Math.PI * 2) / 72, 0, gs.systemMode, true));
              if (p.d <= 0.1) {
                vis = false;
                continue;
              }
              if (vis) g.lineTo(p.x, p.y);
              else g.moveTo(p.x, p.y);
              vis = true;
            }
            g.stroke();
            g.restore();
          }
        }
        for (const n of gs.nodes) {
          const scaled = { ...n.orbit.track, radius: n.orbit.track.radius * radiusScale };
          const pos = this.paperOrbitPosition(
            gs.center,
            scaled,
            n.orbit.phase + gs.orbitTime * n.orbit.track.speed,
            0,
            gs.systemMode
          );
          const p = project(pos);
          if (p.d <= 0.1) continue;
          const apparent = Math.max(0.55, Math.min(1.5, 1.18 / p.d));
          const r = (n.lead ? 7.6 : 4.2) * apparent * (1 - 0.35 * fold);
          if (n.lead) {
            if (useGL) {
              glStars.push({
                x: p.x,
                y: p.y,
                r,
                cr: n.rgb01[0],
                cg: n.rgb01[1],
                cb: n.rgb01[2],
                alpha: gsAlpha,
                lead: true,
                seed: n.seed,
                hot: false,
                pulse: n.order * 1.1
              });
            } else {
              g.save();
              g.globalAlpha = gsAlpha;
              this.drawCore2D(n, p.x, p.y, r);
              g.restore();
            }
          } else {
            if (useGL) {
              glPlanets.push({
                x: p.x,
                y: p.y,
                r: r * 1.48,
                camX: p.side,
                camY: p.up,
                camZ: -p.d,
                cr: n.rgb01[0],
                cg: n.rgb01[1],
                cb: n.rgb01[2],
                alpha: gsAlpha,
                selected: false,
                hover: false,
                seed: n.seed,
                reveal: 1 - fold * 0.5
              });
            } else {
              g.save();
              g.globalAlpha = gsAlpha;
              g.beginPath();
              g.arc(p.x, p.y, r * 0.78, 0, Math.PI * 2);
              g.fillStyle = 'rgb(' + n.color + ')';
              g.fill();
              g.restore();
            }
          }
        }
      }

      // 2. 3D Ghost Galaxy (passing star systems & constellation arcs during dive & hop)
      if (tr.ghostGalaxy && (fx.ghostGalaxyAlpha > 0.008 || fx.ghostTargetAlpha > 0.008)) {
        const gg = tr.ghostGalaxy;
        const projMap = new Map();
        for (const s of gg.stars) {
          projMap.set(s.id, { ...project(s), s });
        }

        // Ghost constellation arcs
        if (fx.ghostArcAlpha > 0.008) {
          for (const [idx, pair] of gg.pairs.entries()) {
            const a = projMap.get(pair.left.id);
            const b = projMap.get(pair.right.id);
            if (!a || !b || Math.min(a.d, b.d) <= 0.14) continue;
            const c = project(paperArcControlPoint(a.s, b.s));
            if (c.d <= 0.14) continue;
            const isBridge = pair === gg.bridgePair;
            const weight = Math.min(2.5, 0.8 + Math.log2(1 + pair.count) * 0.36);
            const alpha = (isBridge ? 0.94 : 0.48) * fx.ghostArcAlpha;
            if (useGL) {
              glArcs.push({
                points: sampleQuadBezier(a, c, b, 32),
                width: isBridge ? weight * 2.4 : weight * 1.35,
                color: isBridge ? [0.76, 0.96, 1.0, alpha] : [0.52, 0.83, 0.92, alpha],
                style: [isBridge ? 0.45 : 0.14, isBridge ? 2 : 0, idx * 0.31, isBridge ? 1.6 : 0.4]
              });
            } else {
              g.save();
              g.globalAlpha = alpha;
              g.beginPath();
              g.moveTo(a.x, a.y);
              g.quadraticCurveTo(c.x, c.y, b.x, b.y);
              g.strokeStyle = isBridge ? '#c8f8ff' : '#8ed3e7';
              g.lineWidth = isBridge ? weight * 1.4 : weight;
              g.stroke();
              g.restore();
            }
          }
        }

        // Ghost paper stars (other star systems rushing past + target star intensifying)
        for (const p of projMap.values()) {
          const s = p.s;
          if (p.d <= 0.12) continue;
          const baseAlpha = s.isTarget ? fx.ghostTargetAlpha : fx.ghostGalaxyAlpha;
          if (baseAlpha <= 0.008) continue;
          const nearCamFade = s.isTarget ? 1 : smoothstep(0.12, 0.52, p.d);
          const alpha = baseAlpha * nearCamFade;
          if (alpha <= 0.008) continue;
          const apparent = Math.max(0.6, Math.min(2.2, 3.4 / p.d));
          const rad = s.radius * apparent * (s.isTarget ? fx.ghostTargetScale : 1);

          // Radial flyby velocity streak behind passing non-target star systems
          if (!s.isTarget && fx.ghostFlybyStrength > 0.02) {
            const rdx = p.x - wcx;
            const rdy = p.y - wcy;
            const rdist = Math.hypot(rdx, rdy);
            if (rdist > 14) {
              const ux = rdx / rdist;
              const uy = rdy / rdist;
              const streakLen = Math.min(240, (28 + rdist * 0.48) * fx.ghostFlybyStrength * Math.min(1.8, 2.2 / Math.max(0.4, p.d)));
              const tailX = p.x - ux * streakLen;
              const tailY = p.y - uy * streakLen;
              if (useGL) {
                glRipples.push({
                  points: [
                    { x: tailX, y: tailY },
                    { x: (tailX + p.x) * 0.5, y: (tailY + p.y) * 0.5 },
                    { x: p.x, y: p.y }
                  ],
                  closed: false,
                  width: Math.max(1.8, rad * 0.34),
                  color: [
                    lerp(s.rgb01[0], 0.72, 0.35),
                    lerp(s.rgb01[1], 0.94, 0.35),
                    lerp(s.rgb01[2], 1.0, 0.35),
                    alpha * fx.ghostFlybyStrength * 0.78
                  ],
                  style: [0, -2, 0, 1.25]
                });
              } else {
                g.save();
                const grad = g.createLinearGradient(tailX, tailY, p.x, p.y);
                grad.addColorStop(0, 'rgba(' + s.color + ',0)');
                grad.addColorStop(1, 'rgba(' + s.color + ',' + (alpha * fx.ghostFlybyStrength * 0.75).toFixed(3) + ')');
                g.strokeStyle = grad;
                g.lineWidth = Math.max(1.4, rad * 0.26);
                g.beginPath();
                g.moveTo(tailX, tailY);
                g.lineTo(p.x, p.y);
                g.stroke();
                g.restore();
              }
            }
          }

          for (let i = 0; i < s.cores; i++) {
            const baseAngle = s.cores <= 4 ? -0.28 + (2 * Math.PI * i) / s.cores : i * 2.399963;
            const orbitSpin = this.motion.matches || s.cores === 1 ? 0 : this.shaderTime * (0.58 / Math.sqrt(s.cores));
            const angle = baseAngle + orbitSpin;
            const spread = s.cores === 1 ? 0 : rad * (s.cores <= 4 ? 0.67 : Math.sqrt((i + 0.5) / s.cores));
            const size = s.cores === 1 ? rad * 1.18 : Math.max(1.4, (rad * 0.66) / Math.sqrt(s.cores));
            const sx = p.x + spread * Math.cos(angle);
            const sy = p.y + spread * Math.sin(angle);
            if (useGL) {
              glStars.push({
                x: sx,
                y: sy,
                r: size,
                cr: s.rgb01[0],
                cg: s.rgb01[1],
                cb: s.rgb01[2],
                alpha,
                lead: false,
                seed: s.seed + i * 0.17,
                hot: s.isTarget,
                pulse: i * 1.2
              });
            } else {
              g.save();
              g.globalAlpha = alpha;
              this.drawCore2D(s, sx, sy, size / 1.12);
              g.restore();
            }
          }
        }
      }

      // 3. Astronomical Target Lock-On Reticle during Phase 1 charge
      if (fx.lockReticleT >= 0 && tr.targetPos) {
        const tp = project(tr.targetPos);
        if (tp.d > 0.15) {
          const lt = fx.lockReticleT;
          const env = smoothstep(0.0, 0.22, lt) * (1 - smoothstep(0.82, 1.0, lt));
          if (env > 0.01) {
            const baseR = Math.max(18, Math.min(44, (3.4 / tp.d) * 18));
            const outerR = baseR * lerp(2.35, 1.28, easeOutCubic(lt));
            const innerR = baseR * lerp(1.65, 0.92, easeOutCubic(lt));
            const spin = lt * 0.95;
            if (useGL) {
              // 4 crisp contracting cyan-gold reticle arcs
              for (let k = 0; k < 4; k++) {
                const a0 = spin + (k * Math.PI) / 2 + 0.18;
                const a1 = a0 + Math.PI * 0.32;
                const pts = [];
                for (let j = 0; j <= 10; j++) {
                  const ang = lerp(a0, a1, j / 10);
                  pts.push({ x: tp.x + Math.cos(ang) * outerR, y: tp.y + Math.sin(ang) * outerR });
                }
                glRipples.push({
                  points: pts,
                  closed: false,
                  width: 1.8,
                  color: [0.66, 0.94, 1.0, env * 0.92],
                  style: [0, 0, 0, 0]
                });
              }
              const innerPts = [];
              for (let j = 0; j < 36; j++) {
                const ang = -spin * 1.4 + (j * Math.PI * 2) / 36;
                innerPts.push({ x: tp.x + Math.cos(ang) * innerR, y: tp.y + Math.sin(ang) * innerR });
              }
              glRipples.push({
                points: innerPts,
                closed: true,
                width: 1.35,
                color: [1.0, 0.85, 0.54, env * 0.78],
                style: [0, 0, 0, 0]
              });
            } else {
              g.save();
              g.lineWidth = 1.5;
              g.strokeStyle = 'rgba(168,240,255,' + (env * 0.9).toFixed(3) + ')';
              for (let k = 0; k < 4; k++) {
                const a0 = spin + (k * Math.PI) / 2 + 0.18;
                g.beginPath();
                g.arc(tp.x, tp.y, outerR, a0, a0 + Math.PI * 0.32);
                g.stroke();
              }
              g.strokeStyle = 'rgba(255,216,138,' + (env * 0.78).toFixed(3) + ')';
              g.lineWidth = 1.1;
              g.beginPath();
              g.arc(tp.x, tp.y, innerR, 0, Math.PI * 2);
              g.stroke();
              g.restore();
            }
          }
        }
      }
    }

    drawClimaxFlash2D(fx, warpCenter) {
      if (fx.warpFlash <= 0.01) return;
      const g = this.ctx;
      const cx = warpCenter ? warpCenter.x : this.w * 0.5;
      const cy = warpCenter ? warpCenter.y : this.h * 0.49;
      const maxR = Math.hypot(this.w, this.h) * 0.52;
      g.save();
      g.globalCompositeOperation = 'lighter';
      const grad = g.createRadialGradient(cx, cy, 0, cx, cy, maxR);
      const a = fx.warpFlash * 0.48;
      grad.addColorStop(0, 'rgba(255,232,175,' + (a * 1.1).toFixed(3) + ')');
      grad.addColorStop(0.24, 'rgba(130,232,252,' + (a * 0.65).toFixed(3) + ')');
      grad.addColorStop(0.6, 'rgba(72,185,235,' + (a * 0.18).toFixed(3) + ')');
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = grad;
      g.fillRect(0, 0, this.w, this.h);
      g.restore();
    }

    computeBlackHoleState(project, camMat, fx) {
      if (this.paper) return null;
      let modeAlpha = this.layoutMode === 'rings' ? 1 : 0;
      if (this.layoutMorph) {
        const u = clamp01(this.layoutMorph.elapsed / Math.max(0.01, this.layoutMorph.duration));
        const fromRings = this.layoutMorph.fromMode === 'rings';
        const toRings = this.layoutMorph.toMode === 'rings';
        if (fromRings && !toRings) modeAlpha = 1 - smoothstep(0.0, 0.52, u);
        else if (!fromRings && toRings) modeAlpha = smoothstep(0.38, 1.0, u);
        else modeAlpha = toRings ? 1 : 0;
      }
      if (modeAlpha <= 0.005) return null;
      const alpha = modeAlpha * fx.galaxyNodesAlpha * (this.routePair ? 0.24 : this.hover ? 0.62 : 1);
      if (alpha <= 0.005) return null;
      const p = project({ x: 0, y: 0, z: 0 });
      if (p.d <= 0.25 || p.x < -320 || p.x > this.w + 320 || p.y < -320 || p.y > this.h + 320) return null;

      // Accretion disk outer radius <= ~52% of the 2024 inner guide ring (rMin = 0.32)
      const radius = Math.max(16, Math.min(132, 0.165 * p.s));
      // Project world +Y (galactic pole) into 2D screen coordinates (screen Y points down)
      const poleX = camMat[1];
      const poleY = -camMat[4];
      const poleLen = Math.hypot(poleX, poleY);
      const diskUp = poleLen > 1e-4 ? [poleX / poleLen, poleY / poleLen] : [0, -1];
      const diskRight = [-diskUp[1], diskUp[0]];
      const sinElev = clamp01(Math.abs(camMat[7]));
      const tiltSign = camMat[7] >= 0 ? 1 : -1;
      const intensity = this.preset === 'nebula' ? 1.0 : 0.62;
      const warpDamp = 1 - smoothstep(0.02, 0.28, fx.warp || 0);
      const lensStrength = modeAlpha * fx.galaxyNodesAlpha * warpDamp * (this.routePair ? 0.35 : 1.0);
      return {
        x: p.x,
        y: p.y,
        d: p.d,
        radius,
        alpha,
        intensity,
        hover: this.coreHoverGlow,
        lensStrength,
        sinElev,
        tiltSign,
        diskRight,
        diskUp
      };
    }

    galacticCoreDetail() {
      const papersCount = this.collection?.length || 0;
      const peopleCount = this.byId?.size || 0;
      const range = this.layoutMeta?.yearRange;
      const years = range ? ' · ' + (range[0] === range[1] ? range[0] : range[0] + '–' + range[1]) : '';
      return '具身智能银心 · ' + papersCount + ' 篇论文 · ' + peopleCount + ' 位研究者' + years;
    }

    ensureWindSeeds2D() {
      if (this.windSeeds) return this.windSeeds;
      let seed = 271828183;
      const rand = () => {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        return seed / 4294967296;
      };
      this.windSeeds = Array.from({ length: 92 }, () => {
        const theta = rand() * Math.PI * 2;
        const uRaw = rand() * 2 - 1;
        const elev = rand() < 0.65 ? uRaw * 0.46 : uRaw * 0.88;
        const rXZ = Math.sqrt(Math.max(0.01, 1 - elev * elev));
        return {
          dx: rXZ * Math.cos(theta),
          dy: elev,
          dz: rXZ * Math.sin(theta),
          phase: rand(),
          speed: 0.78 + rand() * 0.48,
          size: 0.7 + rand() * 0.6,
          tint: rand()
        };
      });
      return this.windSeeds;
    }

    computeSolarWindState(fx) {
      if (!this.paper || fx.leadReveal <= 0.04) return null;
      const total = this.nodes.length;
      const megaTeam = total > 20;
      const hasFocus = Boolean(this.hover || this.selected);
      const tracks = this.system?.tracks || [];
      let outerR = 0.35;
      for (const t of tracks) if (t.radius > outerR) outerR = t.radius;
      const alpha =
        fx.leadReveal *
        (megaTeam ? 0.60 : 0.86) *
        (hasFocus ? 0.62 : 1.0) *
        (this.preset === 'field' ? 0.68 : 1.0);
      if (alpha <= 0.004) return null;
      const hv = Atlas.HELIX_VEL_DIR || { x: 0.74, y: 0.28, z: 0.61 };
      const helical = this.isHelicalSystem();
      return {
        center: this.center,
        helixDir: hv,
        helixSweep: helical ? 0.36 : 0.0,
        maxRadius: Math.max(0.46, outerR * 1.32),
        time: helical ? this.shaderTime * 0.72 + this.cruiseTime * 0.45 : this.shaderTime * 0.72,
        alpha,
        count: megaTeam ? 104 : 148
      };
    }

    drawSolarWind2D(project, wind) {
      if (!wind || wind.alpha <= 0.004) return;
      const seeds = this.ensureWindSeeds2D();
      const count = Math.min(seeds.length, Math.round(wind.count * 0.62));
      const g = this.ctx;
      const t = this.motion.matches ? 0.35 : wind.time;
      const { center, helixDir, helixSweep, maxRadius, alpha } = wind;
      const evalPos = (s, u) => {
        const r = 0.032 + Math.pow(u, 0.90) * maxRadius;
        const twist = (1 - Math.min(1, helixSweep * 2.5)) * u * 0.24;
        const ct = Math.cos(twist);
        const st = Math.sin(twist);
        const rx = s.dx * ct - s.dz * st;
        const rz = s.dx * st + s.dz * ct;
        const sweepOff = helixSweep * Math.pow(u, 1.55);
        return {
          x: center.x + rx * r - helixDir.x * sweepOff,
          y: center.y + s.dy * r - helixDir.y * sweepOff,
          z: center.z + rz * r - helixDir.z * sweepOff
        };
      };

      g.save();
      g.lineCap = 'round';
      for (let i = 0; i < count; i++) {
        const s = seeds[i];
        const raw = s.phase + t * s.speed * 0.22;
        const u = raw - Math.floor(raw);
        const env = smoothstep(0.0, 0.14, u) * smoothstep(1.0, 0.52, u);
        if (env <= 0.01) continue;
        const head = project(evalPos(s, u));
        const tail = project(evalPos(s, Math.max(0.002, u - 0.055)));
        if (head.d <= 0.14 || tail.d <= 0.14) continue;
        const mixC = smoothstep(0.08, 0.48, u);
        const cr = Math.round(lerp(255, 146, mixC));
        const cg = Math.round(lerp(224, 232, mixC));
        const cb = Math.round(lerp(158, 255, mixC));
        const a = Math.min(0.85, env * alpha * (0.28 + 0.26 * s.tint));
        g.strokeStyle = 'rgba(' + cr + ',' + cg + ',' + cb + ',' + a.toFixed(3) + ')';
        g.lineWidth = Math.max(0.7, 0.95 * s.size);
        g.beginPath();
        g.moveTo(tail.x, tail.y);
        g.lineTo(head.x, head.y);
        g.stroke();
      }
      g.restore();
    }

    drawPlanetBowShock2D(p, dr, lightCamPos, windBiasCam, bow, selected, hovered, bodyAlpha) {
      if (bow <= 0.01 || bodyAlpha <= 0.01) return;
      const lx = lightCamPos.x - p.side;
      const ly = lightCamPos.y - p.up;
      const lz = lightCamPos.z - -p.d;
      const lLen = Math.hypot(lx, ly, lz);
      const wx = (lLen > 0.001 ? lx / lLen : 0.5) + (windBiasCam ? windBiasCam.x : 0);
      const wy = (lLen > 0.001 ? ly / lLen : 0.4) + (windBiasCam ? windBiasCam.y : 0);
      const wz = (lLen > 0.001 ? lz / lLen : 0.75) + (windBiasCam ? windBiasCam.z : 0);
      const wLen = Math.hypot(wx, wy, wz) || 1;
      const sx = wx / wLen;
      const sy = -wy / wLen;
      const wProj = Math.hypot(sx, sy);
      const standoff = dr * (1.42 + 0.14 * (selected ? 1 : hovered ? 0.8 : 0));
      const a = Math.min(0.95, bow * 0.62 * bodyAlpha);

      const g = this.ctx;
      g.save();
      g.translate(p.x, p.y);
      if (wProj > 0.24) {
        g.rotate(Math.atan2(sy, sx));
        // Soft magnetosheath cushion behind shock front
        g.strokeStyle = 'rgba(128,232,252,' + (a * 0.34).toFixed(3) + ')';
        g.lineWidth = Math.max(1.8, dr * 0.36);
        g.lineCap = 'round';
        g.beginPath();
        g.moveTo(-dr * 0.48, -standoff * 1.12);
        g.quadraticCurveTo(standoff * 1.46, 0, -dr * 0.48, standoff * 1.12);
        g.stroke();
        // Crisp leading pale-cyan bow shock crescent
        g.strokeStyle =
          selected || hovered
            ? 'rgba(198,248,255,' + Math.min(1, a * 1.05).toFixed(3) + ')'
            : 'rgba(148,236,252,' + a.toFixed(3) + ')';
        g.lineWidth = Math.max(0.95, dr * (selected ? 0.24 : hovered ? 0.20 : 0.15));
        g.beginPath();
        g.moveTo(-dr * 0.42, -standoff * 1.10);
        g.quadraticCurveTo(standoff * 1.54, 0, -dr * 0.42, standoff * 1.10);
        g.stroke();
      } else {
        g.strokeStyle = 'rgba(148,236,252,' + (a * 0.68).toFixed(3) + ')';
        g.lineWidth = Math.max(0.9, dr * 0.16);
        g.beginPath();
        g.arc(0, 0, standoff * 0.92, 0, Math.PI * 2);
        g.stroke();
      }
      g.restore();
    }

    drawBlackHole2D(bh) {
      if (!bh || bh.alpha <= 0.005) return;
      const g = this.ctx;
      const r = bh.radius;
      const rShadow = r * 0.295;
      const ey = Math.max(0.18, bh.sinElev);
      const rotAng = Math.atan2(bh.diskRight[1], bh.diskRight[0]);
      const hoverBoost = 1 + bh.hover * 0.25;
      const lens = Math.pow(1 - bh.sinElev, 1.3) * bh.intensity;

      g.save();
      g.translate(bh.x, bh.y);
      g.rotate(rotAng);
      g.globalAlpha = bh.alpha;

      // Soft warm outer glow
      const halo = g.createRadialGradient(0, 0, rShadow * 0.9, 0, 0, r * 1.35);
      halo.addColorStop(0, 'rgba(255,214,132,' + (0.28 * bh.intensity * hoverBoost).toFixed(3) + ')');
      halo.addColorStop(0.42, 'rgba(235,140,62,' + (0.14 * bh.intensity).toFixed(3) + ')');
      halo.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = halo;
      g.beginPath();
      g.arc(0, 0, r * 1.35, 0, Math.PI * 2);
      g.fill();

      // Gravitationally lensed upper & lower halo arches
      if (lens > 0.04) {
        g.strokeStyle = 'rgba(255,210,130,' + (0.58 * lens * hoverBoost).toFixed(3) + ')';
        g.lineWidth = Math.max(1.5, r * 0.11);
        g.beginPath();
        g.arc(0, 0, rShadow * 1.24, bh.tiltSign > 0 ? Math.PI : 0, bh.tiltSign > 0 ? Math.PI * 2 : Math.PI);
        g.stroke();
      }

      // Back half of tilted relativistic accretion disk
      const drawDiskHalf = front => {
        g.save();
        g.scale(1, ey);
        const grad = g.createLinearGradient(-r, 0, r, 0);
        grad.addColorStop(0, 'rgba(255,236,184,' + (0.85 * bh.intensity * hoverBoost).toFixed(3) + ')');
        grad.addColorStop(0.5, 'rgba(248,170,78,' + (0.68 * bh.intensity * hoverBoost).toFixed(3) + ')');
        grad.addColorStop(1, 'rgba(195,92,36,' + (0.42 * bh.intensity).toFixed(3) + ')');
        g.strokeStyle = grad;
        g.lineWidth = Math.max(2, r * 0.34);
        const sA = (front ? bh.tiltSign > 0 : bh.tiltSign < 0) ? 0 : Math.PI;
        g.beginPath();
        g.arc(0, 0, r * 0.68, sA, sA + Math.PI);
        g.stroke();
        g.restore();
      };

      drawDiskHalf(false);

      // Obsidian event-horizon shadow
      g.fillStyle = '#03060c';
      g.beginPath();
      g.arc(0, 0, rShadow, 0, Math.PI * 2);
      g.fill();

      // Razor-thin golden-white photon ring
      g.strokeStyle = 'rgba(255,238,196,' + Math.min(1, 0.88 * hoverBoost).toFixed(3) + ')';
      g.lineWidth = Math.max(1.2, r * 0.048);
      g.beginPath();
      g.arc(0, 0, rShadow * 1.05, 0, Math.PI * 2);
      g.stroke();

      // Front half of accretion disk crossing in front of the black shadow
      drawDiskHalf(true);
      g.restore();
    }

    paintNodes(points, project, renderCtx) {
      const { useGL, camMat, focal, verticalSpread, fx, warpCenter, blackHole = null, glTracks, activeGuides = [] } = renderCtx;
      const g = this.ctx;
      const chosen = this.selected || (this.paper ? null : this.hover);
      const peers = this.paper ? this.peers : this.neighbors.get(this.hover);
      const focus = points.find(p => p.n.id === chosen);
      const glArcs = [];
      const glStars = [];
      const glPlanets = [];
      const glRipples = [];
      const glLeaders = [];

      // Position invisible interactive hotspot for galactic-center black hole (rings overview only)
      if (this.coreButton) {
        const coreActive = Boolean(
          blackHole &&
            !this.routePair &&
            !fx.active &&
            this.layoutMode === 'rings' &&
            blackHole.alpha > 0.35 &&
            blackHole.x > 16 &&
            blackHole.x < this.w - 16 &&
            blackHole.y > 16 &&
            blackHole.y < this.h - 16
        );
        if (this.coreButton.hidden === coreActive) this.coreButton.hidden = !coreActive;
        if (coreActive) {
          const hitSize = Math.round(Math.max(28, Math.min(64, blackHole.radius * 0.92)));
          if (this.coreButton.__hitSize !== hitSize) {
            this.coreButton.__hitSize = hitSize;
            this.coreButton.style.width = hitSize + 'px';
            this.coreButton.style.height = hitSize + 'px';
            this.coreButton.style.marginLeft = (-hitSize / 2).toFixed(1) + 'px';
            this.coreButton.style.marginTop = (-hitSize / 2).toFixed(1) + 'px';
          }
          const tf = 'translate3d(' + blackHole.x.toFixed(1) + 'px,' + blackHole.y.toFixed(1) + 'px,0)';
          if (this.coreButton.__lastTf !== tf) {
            this.coreButton.style.transform = tf;
            this.coreButton.__lastTf = tf;
          }
          const aria = this.galacticCoreDetail() + '，点击复位总览镜头';
          if (this.coreButton.__lastAria !== aria) {
            this.coreButton.setAttribute('aria-label', aria);
            this.coreButton.__lastAria = aria;
          }
        } else if (this.coreHover) {
          this.coreHover = false;
        }
      }
      if (!useGL && blackHole) {
        this.drawBlackHole2D(blackHole);
      }

      // Render ghost galaxy flyby, lock-on reticle, and departing star system fold
      this.renderTransitionVisuals(project, fx, useGL, warpCenter, glTracks, glArcs, glRipples, glStars, glPlanets);

      const arcs = this.paper ? [] : this.paintPaperLinks(points, project, useGL, glArcs, fx.galaxyArcsAlpha);
      if (!this.paper) this.updateEdgeTargets(arcs);
      const towerYearFilter = this.activeTowerYearFilter();
      const focusDetail = !this.paper && this.layoutMode === 'tower' ? focus?.n.towerDetail || focus?.n.detail : focus?.n.detail;
      const inspectText =
        fx.active && fx.galaxyLabelAlpha < 0.5
          ? ''
          : focusDetail ||
            (!this.paper && this.coreHover && blackHole ? this.galacticCoreDetail() : '') ||
            (towerYearFilter != null ? this.towerYearReadout(towerYearFilter) : '');
      this.inspect(inspectText);

      if (this.paper && this.paperGravityLinks.length && fx.leadReveal > 0.08) {
        const byIdPt = new Map(points.map(p => [p.n.id, p]));
        const centerPt = project(this.center);
        const activeAuthor = this.hover || this.selected;
        const hasFocus = Boolean(activeAuthor || this.hotEdge);
        const relReveal = smoothstep(0.08, 0.72, fx.leadReveal);
        const pairControl = new Map();

        for (const [idx, link] of this.paperGravityLinks.entries()) {
          const a = byIdPt.get(link.aId);
          const b = link.bId === '__barycenter__' ? centerPt : byIdPt.get(link.bId);
          if (!a || !b || a.d <= 0.1 || b.d <= 0.1) continue;

          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const chord = Math.hypot(dx, dy) || 1;
          const mx = (a.x + b.x) * 0.5;
          const my = (a.y + b.y) * 0.5;
          let c;
          if (link.type === 'roche') {
            // Subtle pinched bridge bend between central binary stars
            const bend = 0.12;
            c = { x: mx - dy * bend, y: my + dx * bend };
          } else if (link.type === 'lensing') {
            // Gravitational lensing deflection: curve cleanly OUTWARD around the central star gravity well
            let ox = mx - centerPt.x;
            let oy = my - centerPt.y;
            let olen = Math.hypot(ox, oy);
            if (olen < 10) {
              ox = -dy / chord;
              oy = dx / chord;
              olen = 1;
            }
            const deflect = Math.max(26, chord * 0.27) + (idx % 2) * 8;
            c = { x: mx + (ox / olen) * deflect, y: my + (oy / olen) * deflect };
          } else if (link.type === 'hohmann') {
            // Observatory Hohmann transfer arc curving gracefully around the outer track
            let ox = mx - centerPt.x;
            let oy = my - centerPt.y;
            let olen = Math.hypot(ox, oy);
            if (olen < 10) {
              ox = -dy / chord;
              oy = dx / chord;
              olen = 1;
            }
            const deflect = Math.max(24, chord * 0.24);
            c = { x: mx + (ox / olen) * deflect, y: my + (oy / olen) * deflect };
          } else {
            // Tidal gravity inflow curving softly into the central star/barycenter
            const dirSign = idx % 2 ? -1 : 1;
            const bend = 0.16 * dirSign;
            c = { x: mx - dy * bend, y: my + dx * bend };
          }

          if (link.symmetric) {
            pairControl.set(link.label + '|' + link.aId + '|' + link.bId, c);
            pairControl.set(link.label + '|' + link.bId + '|' + link.aId, c);
          }

          const touchesActive =
            Boolean(activeAuthor) &&
            (link.aId === activeAuthor ||
              link.bId === activeAuthor ||
              (link.type === 'tidal' && link.leadIds?.includes(activeAuthor)));
          const matchesHotPill =
            Boolean(this.hotEdge && this.selected && link.symmetric) &&
            this.hotEdge.label === link.label &&
            ((link.aId === this.selected && link.bId === this.hotEdge.peer) ||
              (link.bId === this.selected && link.aId === this.hotEdge.peer));
          const hot = touchesActive || matchesHotPill;
          const dim = hasFocus && !hot;

          if (useGL) {
            let modeCode, color, width, speed, glowBoost, alpha;
            if (link.type === 'roche') {
              modeCode = 10;
              color = [1.0, 0.82, 0.46];
              width = hot ? 6.8 : 5.2;
              speed = hot ? 0.55 : 0.34;
              glowBoost = hot ? 1.35 : 0.72;
              alpha = dim ? 0.14 : hot ? 0.96 : 0.58;
            } else if (link.type === 'lensing') {
              modeCode = 11;
              color = [0.38, 0.89, 0.96];
              width = hot ? 5.2 : 3.9;
              speed = hot ? 0.34 : 0.18;
              glowBoost = hot ? 1.4 : 0.65;
              alpha = dim ? 0.11 : hot ? 0.95 : 0.46;
            } else if (link.type === 'hohmann') {
              modeCode = 12;
              color = [0.76, 0.57, 0.99];
              width = hot ? 3.8 : 2.9;
              speed = hot ? 0.42 : 0.24;
              glowBoost = hot ? 1.45 : 0.7;
              alpha = dim ? 0.11 : hot ? 0.95 : 0.5;
            } else {
              modeCode = 13;
              color = link.advisorOnly ? [0.79, 0.68, 0.96] : [0.68, 0.84, 0.96];
              width = hot ? 2.5 : 1.75;
              speed = hot ? 0.48 : 0.26;
              glowBoost = hot ? 1.15 : 0.45;
              alpha = dim ? 0.08 : hot ? 0.76 : 0.25;
            }
            glArcs.push({
              points: sampleQuadBezier(a, c, b, link.type === 'roche' ? 24 : 34),
              width,
              color: [color[0], color[1], color[2], alpha * relReveal],
              style: [speed, modeCode, link.seed, glowBoost]
            });
          } else {
            g.save();
            const baseA =
              link.type === 'tidal'
                ? dim ? 0.08 : hot ? 0.72 : 0.24
                : dim ? 0.12 : hot ? 0.94 : 0.46;
            g.globalAlpha = baseA * relReveal;
            if (link.type === 'roche') {
              g.strokeStyle = '#ffcf75';
              g.lineWidth = hot ? 2.2 : 1.5;
              g.beginPath();
              g.moveTo(a.x, a.y);
              g.quadraticCurveTo(c.x + dy * 0.08, c.y - dx * 0.08, b.x, b.y);
              g.stroke();
              g.strokeStyle = '#ffeab8';
              g.lineWidth = hot ? 1.6 : 1.1;
              g.beginPath();
              g.moveTo(a.x, a.y);
              g.quadraticCurveTo(c.x - dy * 0.08, c.y + dx * 0.08, b.x, b.y);
              g.stroke();
            } else if (link.type === 'lensing') {
              const nx = -dy / chord;
              const ny = dx / chord;
              const off = hot ? 2.6 : 2.0;
              g.strokeStyle = '#62e0f2';
              g.lineWidth = hot ? 1.4 : 1.05;
              for (const sgn of [-1, 1]) {
                g.beginPath();
                g.moveTo(a.x + nx * off * sgn, a.y + ny * off * sgn);
                g.quadraticCurveTo(c.x + nx * off * sgn, c.y + ny * off * sgn, b.x + nx * off * sgn, b.y + ny * off * sgn);
                g.stroke();
              }
            } else if (link.type === 'hohmann') {
              g.strokeStyle = '#c596ff';
              g.lineWidth = hot ? 1.9 : 1.35;
              g.setLineDash([6, 5]);
              g.beginPath();
              g.moveTo(a.x, a.y);
              g.quadraticCurveTo(c.x, c.y, b.x, b.y);
              g.stroke();
              g.setLineDash([]);
            } else {
              const grad = g.createLinearGradient(a.x, a.y, b.x, b.y);
              grad.addColorStop(0, link.advisorOnly ? 'rgba(198,170,245,.32)' : 'rgba(164,210,242,.28)');
              grad.addColorStop(1, 'rgba(255,230,178,.95)');
              g.strokeStyle = grad;
              g.lineWidth = hot ? 1.6 : 1.05;
              g.beginPath();
              g.moveTo(a.x, a.y);
              g.quadraticCurveTo(c.x, c.y, b.x, b.y);
              g.stroke();
            }
            g.restore();
          }
        }

        // Attach clickable evidence pills on the matching gravity arcs when an author is selected
        if (focus && focus.d > 0.1 && fx.leadReveal > 0.15) {
          for (const [i, relation] of this.relations.entries()) {
            const p = byIdPt.get(relation.peer);
            if (!p || p.d <= 0.1) continue;
            const c =
              pairControl.get(relation.label + '|' + focus.n.id + '|' + p.n.id) || {
                x: (focus.x + p.x) * 0.5 - (p.y - focus.y) * (i % 2 ? -0.23 : 0.23),
                y: (focus.y + p.y) * 0.5 + (p.x - focus.x) * (i % 2 ? -0.23 : 0.23)
              };
            arcs.push({ pair: relation, a: focus, b: p, c });
          }
        }
      }

      // Compute central star light source & solar wind heliosphere state in single-paper view
      let lightCamPos = { x: 0, y: 0, z: -this.eye.d };
      const hv = Atlas.HELIX_VEL_DIR;
      const windBiasCam =
        this.isHelicalSystem() && hv
          ? {
              x: (camMat[0] * hv.x + camMat[1] * hv.y * verticalSpread + camMat[2] * hv.z) * 0.34,
              y: (camMat[3] * hv.x + camMat[4] * hv.y * verticalSpread + camMat[5] * hv.z) * 0.34,
              z: (camMat[6] * hv.x + camMat[7] * hv.y * verticalSpread + camMat[8] * hv.z) * 0.34
            }
          : { x: 0, y: 0, z: 0 };
      const solarWind = this.computeSolarWindState(fx);
      if (!useGL && solarWind) {
        this.drawSolarWind2D(project, solarWind);
      }

      if (this.paper) {
        const leadPts = points.filter(p => p.n.lead);
        if (leadPts.length) {
          let sx = 0, sy = 0, sz = 0;
          for (const lp of leadPts) {
            sx += lp.side;
            sy += lp.up;
            sz += -lp.d;
          }
          lightCamPos = { x: sx / leadPts.length, y: sy / leadPts.length, z: sz / leadPts.length };
        } else if (fx.leadReveal > 0.008) {
          // Alphabetical mega-team paper: render a glowing collective team gravity core star at the barycenter
          const cp = project(this.center);
          if (cp.d > 0.1) {
            lightCamPos = { x: cp.side, y: cp.up, z: -cp.d };
            const coreR = 9.2 * Math.max(0.63, Math.min(1.5, this.defaultPaperDistance() / this.eye.d)) * Math.max(0.25, fx.leadPop);
            const paperRgb = parseRgb01(hexToBoostedRgbCsv(this.paper.color));
            if (useGL) {
              glStars.push({
                x: cp.x,
                y: cp.y,
                r: coreR,
                cr: paperRgb[0],
                cg: paperRgb[1],
                cb: paperRgb[2],
                alpha: fx.leadReveal,
                lead: true,
                seed: hashSeed(this.paper.id),
                hot: fx.active && fx.leadReveal < 0.92,
                pulse: 0.4
              });
            } else {
              g.save();
              g.globalAlpha = fx.leadReveal;
              this.drawCore2D({ lead: true, glow: this.glowSprite('255,210,139') }, cp.x, cp.y, coreR);
              g.restore();
            }
          }
        }
      }

      const originPaperId = this.transition?.mode === 'return' ? this.transition.originPaperId : null;
      const teamBowFactor = this.nodes.length > 20 ? 0.52 : 1.0;
      const presetBowFactor = this.preset === 'field' ? 0.82 : 1.0;
      points.sort((a, b) => b.d - a.d);
      for (const [index, p] of points.entries()) {
        const n = p.n;
        const b = n.button;
        const visible = p.d > 0.1 && p.x > 5 && p.y > 10 && p.x < this.w - 5 && p.y < this.h - 9;
        if (n.lastHidden !== !visible) {
          b.hidden = !visible;
          n.lastHidden = !visible;
        }
        if (!visible) continue;
        const selected = n.id === chosen;
        const hovered = n.id === this.hover;
        const neighbor = peers?.has(n.id);
        const onRoute = Boolean(this.routePair && (n.id === this.routePair.left.id || n.id === this.routePair.right.id));
        const yearDim = Boolean(!this.paper && towerYearFilter != null && n.year !== towerYearFilter);
        const dim = Boolean(this.routePair ? !onRoute : yearDim || (chosen && !selected && !neighbor && !n.lead));
        const apparent = Math.max(
          0.63,
          Math.min(1.5, (this.paper ? this.defaultPaperDistance() : this.defaultOverviewDistance()) / (n.lead ? this.eye.d : p.d))
        );
        const r = (this.paper ? (n.lead ? 7.6 : selected ? 5.6 : 4.2) : n.radius) * apparent;
        const baseAlpha = dim ? 0.25 : 1;

        let bodyReveal = 1;
        if (!this.paper) {
          bodyReveal = n.id === originPaperId ? fx.originPaperAlpha : fx.galaxyNodesAlpha;
          const alpha = baseAlpha * bodyReveal;
          p.radius = r * (this.compact && !onRoute ? 0.68 : 1);
          const hot = selected || hovered || onRoute || (towerYearFilter != null && n.year === towerYearFilter);
          if (alpha > 0.008) {
            for (let i = 0; i < n.cores; i++) {
              const baseAngle = n.cores <= 4 ? -0.28 + (2 * Math.PI * i) / n.cores : i * 2.399963;
              const orbitSpin = this.motion.matches || n.cores === 1 ? 0 : this.shaderTime * (0.58 / Math.sqrt(n.cores));
              const angle = baseAngle + orbitSpin;
              const spread = n.cores === 1 ? 0 : p.radius * (n.cores <= 4 ? 0.67 : Math.sqrt((i + 0.5) / n.cores));
              const size = n.cores === 1 ? p.radius * 1.18 : Math.max(1.4, (p.radius * 0.66) / Math.sqrt(n.cores));
              const sx = p.x + spread * Math.cos(angle);
              const sy = p.y + spread * Math.sin(angle);
              if (useGL) {
                glStars.push({
                  x: sx,
                  y: sy,
                  r: size,
                  cr: n.rgb01[0],
                  cg: n.rgb01[1],
                  cb: n.rgb01[2],
                  alpha,
                  lead: false,
                  seed: n.seed + i * 0.17,
                  hot,
                  pulse: i * 1.2
                });
              } else {
                g.globalAlpha = alpha;
                this.drawCore2D(n, sx, sy, size / 1.12);
              }
            }
          }
        } else if (n.lead) {
          bodyReveal = fx.leadReveal;
          if (bodyReveal > 0.008) {
            const leadScale = Math.max(0.25, fx.leadPop);
            if (useGL) {
              glStars.push({
                x: p.x,
                y: p.y,
                r: r * leadScale,
                cr: n.rgb01[0],
                cg: n.rgb01[1],
                cb: n.rgb01[2],
                alpha: baseAlpha * bodyReveal,
                lead: true,
                seed: n.seed,
                hot: selected || hovered || (fx.active && bodyReveal < 0.92),
                pulse: n.order * 1.1
              });
            } else {
              g.globalAlpha = baseAlpha * bodyReveal;
              this.drawCore2D(n, p.x, p.y, r * leadScale);
              const pulse = 0.5 + 0.5 * Math.cos(this.orbitTime * 1.3);
              g.strokeStyle = 'rgba(255,213,152,' + (0.3 + pulse * 0.18) + ')';
              g.lineWidth = 1;
              g.beginPath();
              g.arc(p.x, p.y, r * leadScale * (2.1 + pulse * 0.22), 0, Math.PI * 2);
              g.stroke();
            }
          }
        } else {
          const ps = fx.active ? fx.planetState(n) : { reveal: 1, scale: 1, labelReveal: 1 };
          bodyReveal = ps.reveal;
          if (bodyReveal > 0.008) {
            const pScale = Math.max(0.15, ps.scale);
            // Distance-attenuated magnetosphere bow shock (responds live to Keplerian periapsis/apoapsis!)
            const distToStar = Math.hypot(n.x - this.center.x, n.y - this.center.y, n.z - this.center.z);
            const distFactor = clamp01(Math.pow(0.20 / Math.max(0.14, distToStar), 1.25));
            const baseBow = (0.30 + 0.44 * distFactor) * teamBowFactor * presetBowFactor;
            const bow = selected ? 1.42 : hovered ? 1.20 : dim ? baseBow * 0.22 : baseBow;
            if (useGL) {
              glPlanets.push({
                x: p.x,
                y: p.y,
                r: r * 1.48 * pScale,
                camX: p.side,
                camY: p.up,
                camZ: -p.d,
                cr: n.rgb01[0],
                cg: n.rgb01[1],
                cb: n.rgb01[2],
                alpha: baseAlpha,
                selected,
                hover: hovered,
                seed: n.seed,
                reveal: bodyReveal,
                bow
              });
            } else {
              const dr = r * pScale;
              g.globalAlpha = baseAlpha * bodyReveal;
              g.drawImage(n.glow, p.x - dr * 3.3, p.y - dr * 3.3, dr * 6.6, dr * 6.6);
              this.drawPlanetBowShock2D(p, dr, lightCamPos, windBiasCam, bow, selected, hovered, baseAlpha * bodyReveal);
              g.globalAlpha = baseAlpha * bodyReveal;
              g.beginPath();
              g.arc(p.x, p.y, dr * 0.78, 0, Math.PI * 2);
              g.fillStyle = 'rgb(' + n.color + ')';
              g.fill();
              g.strokeStyle = '#edf7ff';
              g.lineWidth = 0.8;
              g.stroke();
              if (selected) {
                g.beginPath();
                g.arc(p.x, p.y, dr * 2, 0, Math.PI * 2);
                g.stroke();
              }
            }
          }
        }

        if (!useGL) g.globalAlpha = 1;
        const blockPointer = bodyReveal < 0.08;
        if (blockPointer !== n.lastPointerBlocked) {
          b.style.pointerEvents = blockPointer ? 'none' : '';
          n.lastPointerBlocked = blockPointer;
        }
        const btnTf = 'translate3d(' + p.x.toFixed(1) + 'px,' + p.y.toFixed(1) + 'px,0)';
        if (btnTf !== n.lastBtnTf) {
          b.style.transform = btnTf;
          n.lastBtnTf = btnTf;
        }
        const z = String(index + (selected || hovered ? points.length * 2 : neighbor ? points.length : 0));
        if (z !== n.lastZ) {
          b.style.zIndex = z;
          n.lastZ = z;
        }
        if (dim !== n.lastDim) {
          b.classList.toggle('is-dim', dim);
          n.lastDim = dim;
        }
        if (onRoute !== n.lastRoute) {
          b.classList.toggle('on-route', onRoute);
          n.lastRoute = onRoute;
        }
      }

      if (!useGL && fx.warpFlash > 0.01) {
        this.drawClimaxFlash2D(fx, warpCenter);
      }

      // Lay out labels separately from the far-to-near drawing order.
      const priority = p =>
        p.n.id === this.hover
          ? 4
          : p.n.id === chosen
            ? 3
            : peers?.has(p.n.id) || (towerYearFilter != null && p.n.year === towerYearFilter)
              ? 2
              : p.n.lead
                ? 1
                : 0;
      points.sort(
        (a, b) =>
          priority(b) - priority(a) ||
          (this.compact && this.neighbors.get(b.n.id).size - this.neighbors.get(a.n.id).size) ||
          (this.paper ? a.d - b.d : a.n.order - b.n.order)
      );
      const occupied = [...this.overlayBoxes];
      if (blackHole && blackHole.alpha > 0.35) {
        const bhPad = Math.max(18, blackHole.radius * 0.56);
        occupied.push({
          x: blackHole.x - bhPad,
          y: blackHole.y - bhPad * 0.72,
          r: blackHole.x + bhPad,
          b: blackHole.y + bhPad * 0.72
        });
      }
      const intersects = (a, b) => a.x < b.r && a.r > b.x && a.y < b.b && a.b > b.y;
      const curveBounds = [];
      if (!this.paper) {
        for (const { a, b, c } of arcs) {
          let prev = a;
          for (let i = 1; i <= 16; i++) {
            const t = i / 16;
            const u = 1 - t;
            const x = u * u * a.x + 2 * u * t * c.x + t * t * b.x;
            const y = u * u * a.y + 2 * u * t * c.y + t * t * b.y;
            curveBounds.push({
              x: Math.min(prev.x, x),
              y: Math.min(prev.y, y),
              r: Math.max(prev.x, x),
              b: Math.max(prev.y, y)
            });
            prev = { x, y };
          }
        }
      }
      const budget = this.paper
        ? Math.max(8, Math.ceil(((this.w * this.h) / 6800) * Math.min(1, this.zoomRatio) ** 1.4))
        : this.paperLabelBudget();
      let placedLabels = 0;
      for (const p of points) {
        if (p.n.button.hidden) continue;
        const radius = Math.max(13, p.radius || 0);
        occupied.push({ x: p.x - radius, y: p.y - radius, r: p.x + radius, b: p.y + radius });
      }
      for (const { n } of points) {
        if (n.button.hidden || n.labelRevision === this.labelRevision) continue;
        n.width = n.label.offsetWidth;
        n.height = n.label.offsetHeight;
        n.labelRevision = this.labelRevision;
      }
      for (const p of points) {
        const n = p.n;
        if (n.button.hidden) continue;
        const labelAlpha = fx.active
          ? this.paper
            ? n.lead
              ? fx.leadLabelReveal
              : fx.planetState(n).labelReveal
            : fx.galaxyLabelAlpha
          : 1;
        if (labelAlpha <= 0.005) {
          if (n.lastLabelVis !== 'hidden') {
            n.label.style.visibility = 'hidden';
            n.lastLabelVis = 'hidden';
          }
          if (n.lastLabelOpacity !== '0') {
            n.label.style.opacity = '0';
            n.lastLabelOpacity = '0';
          }
          continue;
        }
        if (labelAlpha >= 0.999 && n.lastLabelOpacity !== '') {
          n.label.style.opacity = '';
          n.lastLabelOpacity = '';
        }
        if (this.routePair && n.id !== this.routePair.left.id && n.id !== this.routePair.right.id) {
          if (n.lastLabelVis !== 'hidden') {
            n.label.style.visibility = 'hidden';
            n.lastLabelVis = 'hidden';
          }
          continue;
        }
        const selected = n.id === chosen;
        const yearDim = Boolean(!this.paper && towerYearFilter != null && n.year !== towerYearFilter);
        const dim = yearDim || (chosen && !selected && !peers?.has(n.id));
        const important = selected || n.id === this.hover || (!this.paper && towerYearFilter != null && n.year === towerYearFilter);
        if (!important && !n.lead && ((dim && this.paper) || placedLabels >= budget)) {
          if (n.lastLabelVis !== 'hidden') {
            n.label.style.visibility = 'hidden';
            n.lastLabelVis = 'hidden';
          }
          continue;
        }
        const lw = n.width;
        const lh = n.height;
        let placement = null;
        const offset = n.lead ? 24 : p.radius ? Math.ceil(Math.max(13, p.radius)) + 7 : 18;
        const center = p.x - lw / 2;
        const choices = [
          [center, p.y + offset],
          [center, p.y - offset - lh],
          [p.x + offset, p.y - lh / 2],
          [p.x - offset - lw, p.y - lh / 2],
          [p.x + 6, p.y + offset],
          [p.x - lw - 6, p.y + offset],
          [p.x + 6, p.y - offset - lh],
          [p.x - lw - 6, p.y - offset - lh]
        ];
        for (const [x, top] of choices) {
          const left = Math.max(4, Math.min(this.w - lw - 4, x));
          if (top < 3 || top + lh > this.h - 3) continue;
          if (top < p.y + 5 && top + lh > p.y - 5 && left < p.x + 5 && left + lw > p.x - 5) continue;
          const box = { x: left - 3, y: top - 2, r: left + lw + 3, b: top + lh + 2 };
          if (occupied.some(o => intersects(box, o))) continue;
          placement ??= { left, top, box };
          if (!curveBounds.some(edge => intersects(box, edge))) {
            placement = { left, top, box };
            break;
          }
        }
        if (placement) {
          const { left, top, box } = placement;
          const floatY = labelAlpha < 0.999 ? (1 - labelAlpha) * 7 : 0;
          const lblTf = 'translate3d(' + (left - p.x + 13).toFixed(1) + 'px,' + (top - p.y + 13 + floatY).toFixed(1) + 'px,0)';
          if (lblTf !== n.lastLabelTf) {
            n.label.style.transform = lblTf;
            n.lastLabelTf = lblTf;
          }
          const targetOp = labelAlpha < 0.999 ? ((dim ? 0.55 : 1) * labelAlpha).toFixed(3) : '';
          if (targetOp !== n.lastLabelOpacity) {
            n.label.style.opacity = targetOp;
            n.lastLabelOpacity = targetOp;
          }
          occupied.push(box);
          placedLabels++;
        }
        const vis = placement ? 'visible' : 'hidden';
        if (vis !== n.lastLabelVis) {
          n.label.style.visibility = vis;
          n.lastLabelVis = vis;
        }
      }
      if (this.paper) {
        if (fx.leadLabelReveal > 0.25) {
          this.placeRoleLabels(arcs, occupied, useGL, glLeaders);
          const roleOp = fx.leadLabelReveal < 0.999 ? fx.leadLabelReveal.toFixed(3) : '';
          for (const { el } of this.linkButtons.values()) el.style.opacity = roleOp;
        } else {
          for (const { el } of this.linkButtons.values()) el.hidden = true;
        }
      } else if (this.cardPair) {
        this.placeCoauthorCard(arcs, occupied, useGL, glLeaders);
      }
      this.updateOverviewGuideMarkers(project, camMat, activeGuides, occupied, useGL, glLeaders);

      if (useGL) {
        if (this.ripples.length) this.collectRipplesGL(project, glRipples);
        const targetDome = this.skyDomeParams(this.paper);
        const skyBlend =
          fx.active && this.transition?.startSkyDome
            ? smoothstep(0.18, 0.72, clamp01(this.transition.elapsed / Math.max(0.01, this.transition.duration)))
            : 1.0;
        const skyDome = { ...targetDome, boost: fx.skyBoost, blend: skyBlend };
        const starFlow =
          this.isHelicalSystem() && !this.motion.matches && hv
            ? [hv.x * this.cruiseTime * 0.42, hv.y * this.cruiseTime * 0.42, hv.z * this.cruiseTime * 0.42]
            : [0, 0, 0];
        this.gl.render({
          w: this.w,
          h: this.h,
          camMat,
          eye: this.eye,
          focal,
          verticalSpread,
          time: this.shaderTime,
          preset: this.preset,
          reduced: this.motion.matches,
          skyDome,
          warp: fx.warp,
          warpChroma: fx.warpChroma,
          warpFlash: fx.warpFlash,
          warpPhase: this.warpPhase,
          warpCenter,
          warpLateral: fx.warpLateral,
          starFlow,
          coronaScale: this.paper ? 1.0 : 0.82,
          blackHole,
          solarWind,
          windBiasCam,
          tracks: glTracks,
          arcs: glArcs,
          ripples: glRipples,
          stars: glStars,
          planets: glPlanets,
          lightCamPos,
          leaders: glLeaders
        });
      }
    }
  }

  Atlas.GalaxyAtlas = GalaxyAtlas;
})();
