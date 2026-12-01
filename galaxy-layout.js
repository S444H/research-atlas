'use strict';

(function (Atlas) {
  const LAYOUT_MODES = ['rings', 'cluster', 'tower'];

  function normalizeLayoutMode(mode) {
    if (mode === 'cluster' || mode === 'nebula-cloud') return 'cluster';
    if (mode === 'tower') return 'tower';
    return 'rings';
  }

  function hash01(str) {
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 16777619) >>> 0;
    return (h % 10000) / 10000;
  }

  // Gravitational parameter sqrt(mu) for Kepler's 3rd Law (T^2 proportional to a^3):
  // n(a) = KEPLER_MU_SQRT * a^(-3/2), so T(a) = 2*PI / n(a) satisfies T^2 / a^3 = (2*PI)^2 / mu = const.
  const KEPLER_MU_SQRT = 0.011875;

  // Solve Kepler's Equation M = E - e * sin(E) via Newton-Raphson (full double precision for e < 0.5).
  function solveKepler(meanAnomaly, eccentricity) {
    if (!eccentricity || eccentricity < 1e-6) return meanAnomaly;
    const twoPi = Math.PI * 2;
    let M = ((meanAnomaly + Math.PI) % twoPi + twoPi) % twoPi - Math.PI;
    let E = M + eccentricity * Math.sin(M) + 0.5 * eccentricity * eccentricity * Math.sin(2 * M);
    for (let k = 0; k < 6; k++) {
      const f = E - eccentricity * Math.sin(E) - M;
      const fp = 1 - eccentricity * Math.cos(E);
      const dE = f / fp;
      E -= dE;
      if (Math.abs(dE) < 1e-10) break;
    }
    return E;
  }

  // Exact 2D orbital-plane coordinates (u, v) with the central star at the ellipse focus (0, 0).
  // When `isEccentric` is false (default), `angle` is Mean Anomaly M (honoring Kepler's 2nd Law).
  // When `isEccentric` is true, `angle` is Eccentric Anomaly E (for uniform closed ellipse tessellation).
  function keplerPlaneCoords(track, angle, isEccentric = false) {
    const a = track.radius;
    if (!a) return { u: 0, v: 0, r: 0, E: 0 };
    const e = track.eccentricity || 0;
    const E = isEccentric ? angle : solveKepler(angle, e);
    const xOrb = a * (Math.cos(E) - e);
    const yOrb = a * Math.sqrt(Math.max(0, 1 - e * e)) * Math.sin(E);
    const omega = track.argPeriapsis || 0;
    let u = xOrb;
    let v = yOrb;
    if (omega) {
      const cw = Math.cos(omega);
      const sw = Math.sin(omega);
      u = xOrb * cw - yOrb * sw;
      v = xOrb * sw + yOrb * cw;
    }
    return { u, v, r: a * (1 - e * Math.cos(E)), E };
  }

  // All members on a track share its Keplerian mean motion and stay separated.
  function layoutAuthorOrbits(members, leads) {
    const tracks = [];
    const orbits = new Map();
    const totalMembers = members.length;
    const isMegaTeam = totalMembers > 20;
    const seedKey = members.map(m => m.id).join('|');

    function place(group, count, inner, outer, stellar) {
      if (!group.length) return;
      for (let i = 0; i < count; i++) {
        const occupants = group.filter((_, index) => index % count === i);
        const radius = count === 1 ? outer : inner + ((outer - inner) * i) / (count - 1);
        const tilt = stellar ? 0.32 : 0.47 + i * 0.045;
        // Exact Kepler's 3rd Law: planetary n = sqrt(mu) * a^(-3/2);
        // equal-mass binary/multi-star core uses reduced two-body factor 1/(2*sqrt(2)).
        const speed = radius > 1e-6
          ? (stellar ? KEPLER_MU_SQRT / Math.SQRT2 / 2 : KEPLER_MU_SQRT) * Math.pow(radius, -1.5)
          : 0;
        let eccentricity = 0;
        let argPeriapsis = 0;
        if (!stellar && radius > 1e-6) {
          const hE = hash01(seedKey + '|e|' + i);
          const hW = hash01(seedKey + '|w|' + i);
          if (isMegaTeam) {
            eccentricity = 0.055 + 0.033 * hE;
          } else if (count === 1) {
            eccentricity = 0.11 + 0.048 * hE;
          } else {
            eccentricity = 0.072 + 0.084 * hE;
          }
          argPeriapsis = (hW * Math.PI * 2 + i * 2.18) % (Math.PI * 2);
        }
        const track = {
          radius,
          semiMajor: radius,
          tilt,
          speed,
          period: speed > 0 ? (Math.PI * 2) / speed : Infinity,
          eccentricity,
          argPeriapsis,
          stellar
        };
        if (radius) tracks.push(track);
        occupants.forEach((member, j) =>
          orbits.set(member.id, { track, phase: 0.38 + i * 1.87 + (j * 2 * Math.PI) / occupants.length })
        );
      }
    }

    const stars = members.filter(m => leads.has(m.id));
    const planets = members.filter(m => !leads.has(m.id));
    const coreRadius = stars.length <= 1 ? 0 : stars.length === 2 ? 0.065 : 0.102;
    place(stars, Math.ceil(stars.length / 8), 0.064, coreRadius, true);
    const maxRings = planets.length > 28 ? 6 : planets.length > 18 ? 5 : 4;
    const perRing = planets.length > 28 ? 9 : planets.length > 18 ? 6 : 5;
    const planetRings = Math.min(maxRings, Math.ceil(planets.length / perRing));
    const innerR = stars.length ? 0.205 : 0.155;
    const outerR = planets.length > 28 ? 0.45 : planets.length > 18 ? 0.40 : planetRings >= 3 ? 0.375 : 0.35;
    place(planets, planetRings, innerR, outerR, false);

    // Enforce strict radial non-crossing across all adjacent elliptical tracks:
    // a_i * (1 + e_i) <= a_{i+1} * (1 - e_{i+1}) - minGap
    const sorted = [...tracks].sort((a, b) => a.radius - b.radius);
    const maxCap = isMegaTeam ? 0.09 : 0.16;
    for (const t of sorted) {
      if (!t.stellar) t.eccentricity = Math.min(maxCap, t.eccentricity);
    }
    for (let pass = 0; pass < 3; pass++) {
      for (let i = 0; i < sorted.length - 1; i++) {
        const inner = sorted[i];
        const outer = sorted[i + 1];
        const minGap = inner.stellar ? 0.014 : 0.008;
        const maxExcursion = Math.max(0, outer.radius - inner.radius - minGap);
        const curExcursion = inner.radius * inner.eccentricity + outer.radius * outer.eccentricity;
        if (curExcursion > maxExcursion && curExcursion > 1e-6) {
          const scale = maxExcursion / curExcursion;
          if (!inner.stellar) inner.eccentricity *= scale;
          if (!outer.stellar) outer.eccentricity *= scale;
        }
      }
    }

    return { orbits, tracks };
  }

  function orbitalPosition(center, track, angle, isEccentric = false) {
    const { u, v } = keplerPlaneCoords(track, angle, isEccentric);
    // Exact orthonormal tilted orbital plane preserving comfortable vertical framing
    const ey = Math.cos(track.tilt) * 0.74;
    const ez = Math.sqrt(Math.max(0, 1 - ey * ey));
    return {
      x: center.x + u,
      y: center.y + v * ey,
      z: center.z + v * ez
    };
  }

  // Canonical galactic cruise velocity direction (unit vector: forward-right-up for dramatic 3/4 oblique framing)
  const HELIX_VEL_RAW = [0.74, 0.28, 0.61];
  const HELIX_VEL_LEN = Math.hypot(HELIX_VEL_RAW[0], HELIX_VEL_RAW[1], HELIX_VEL_RAW[2]);
  const HELIX_VEL_DIR = {
    x: HELIX_VEL_RAW[0] / HELIX_VEL_LEN,
    y: HELIX_VEL_RAW[1] / HELIX_VEL_LEN,
    z: HELIX_VEL_RAW[2] / HELIX_VEL_LEN
  };
  // Orthonormal transverse basis {u1, u2} perpendicular to HELIX_VEL_DIR
  const hU1Raw = [HELIX_VEL_DIR.z, 0, -HELIX_VEL_DIR.x];
  const hU1Len = Math.hypot(hU1Raw[0], hU1Raw[1], hU1Raw[2]) || 1;
  const HELIX_U1 = { x: hU1Raw[0] / hU1Len, y: 0, z: hU1Raw[2] / hU1Len };
  const HELIX_U2 = {
    x: HELIX_VEL_DIR.y * HELIX_U1.z - HELIX_VEL_DIR.z * HELIX_U1.y,
    y: HELIX_VEL_DIR.z * HELIX_U1.x - HELIX_VEL_DIR.x * HELIX_U1.z,
    z: HELIX_VEL_DIR.x * HELIX_U1.y - HELIX_VEL_DIR.y * HELIX_U1.x
  };

  // True 3D helical position in the co-moving galactic frame:
  // Ecliptic plane is inclined ~64 deg to the galactic cruise vector (like the real Solar System's ~60 deg).
  // `backDist` shifts along -HELIX_VEL_DIR to sample past helical wake positions seamlessly.
  function helicalOrbitalPosition(center, track, angle, backDist = 0, isEccentric = false) {
    const { u, v } = keplerPlaneCoords(track, angle, isEccentric);
    // ~25 deg normal tilt -> ~65 deg ecliptic-to-velocity angle, with gentle per-track inclination diversity
    const inc = 0.44 + ((track.tilt ?? 0.5) - 0.5) * 0.28;
    const cosI = Math.cos(inc);
    const sinI = Math.sin(inc);
    const e2x = HELIX_U2.x * cosI + HELIX_VEL_DIR.x * sinI;
    const e2y = HELIX_U2.y * cosI + HELIX_VEL_DIR.y * sinI;
    const e2z = HELIX_U2.z * cosI + HELIX_VEL_DIR.z * sinI;
    return {
      x: center.x + (u * HELIX_U1.x + v * e2x) - HELIX_VEL_DIR.x * backDist,
      y: center.y + (u * HELIX_U1.y + v * e2y) - HELIX_VEL_DIR.y * backDist,
      z: center.z + (u * HELIX_U1.z + v * e2z) - HELIX_VEL_DIR.z * backDist
    };
  }

  function helicalSpinePosition(center, backDist = 0) {
    return {
      x: center.x - HELIX_VEL_DIR.x * backDist,
      y: center.y - HELIX_VEL_DIR.y * backDist,
      z: center.z - HELIX_VEL_DIR.z * backDist
    };
  }

  // Parse structured publication date info (year, optional arXiv month, display label 'YYYY.MM').
  function parsePaperDateInfo(paper) {
    const urls = [paper?.url, paper?.roleSource];
    let arxivYear = null;
    let month = null;
    for (const url of urls) {
      if (typeof url !== 'string') continue;
      const match = url.match(/arxiv\.org\/(?:abs|pdf|html)\/(\d{2})(\d{2})\.\d+/i);
      if (match) {
        const yy = parseInt(match[1], 10);
        const mm = parseInt(match[2], 10);
        if (mm >= 1 && mm <= 12) {
          arxivYear = 2000 + yy;
          month = mm;
          break;
        }
      }
    }
    const rawYear = Number(paper?.year);
    const year = Number.isFinite(rawYear) && rawYear > 0 ? Math.round(rawYear) : arxivYear || 2025;
    const monthFrac = month != null ? (month - 0.5) / 12 : 0.5;
    const ymLabel = month != null ? year + '.' + String(month).padStart(2, '0') : String(year);
    return { year, month, monthFrac, ymLabel };
  }

  // Parse precise fractional publication year from arXiv YYMM URL, falling back to year + 0.5.
  function parsePaperTimestamp(paper) {
    const info = parsePaperDateInfo(paper);
    return info.year + info.monthFrac;
  }

  // Chronological era palette: oldest warm amber-gold -> mid celestial cyan -> newest ice-violet.
  function towerEraColor(t) {
    const u = t <= 0 ? 0 : t >= 1 ? 1 : t;
    const stops = [
      [0.95, 0.75, 0.44],
      [0.46, 0.84, 0.96],
      [0.72, 0.68, 0.99]
    ];
    let a = stops[0];
    let b = stops[1];
    let local = u * 2;
    if (u > 0.5) {
      a = stops[1];
      b = stops[2];
      local = (u - 0.5) * 2;
    }
    const rgb = [
      a[0] + (b[0] - a[0]) * local,
      a[1] + (b[1] - a[1]) * local,
      a[2] + (b[2] - a[2]) * local
    ];
    const r255 = Math.round(rgb[0] * 255);
    const g255 = Math.round(rgb[1] * 255);
    const b255 = Math.round(rgb[2] * 255);
    const hex =
      '#' +
      [r255, g255, b255]
        .map(v => Math.max(0, Math.min(255, v)).toString(16).padStart(2, '0'))
        .join('');
    return { rgb, rgbCsv: r255 + ',' + g255 + ',' + b255, hex };
  }

  // Balanced linear + tie-averaged rank chronological score in [0, 1] plus per-year anchor positions.
  function computeTimeMetrics(papers) {
    const tsById = new Map();
    let minT = Infinity;
    let maxT = -Infinity;
    for (const p of papers) {
      const ts = parsePaperTimestamp(p);
      tsById.set(p.id, ts);
      if (ts < minT) minT = ts;
      if (ts > maxT) maxT = ts;
    }

    const sorted = papers
      .map(p => ({ id: p.id, ts: tsById.get(p.id) }))
      .sort((a, b) => a.ts - b.ts || a.id.localeCompare(b.id));

    const rankU = new Map();
    const n = sorted.length;
    for (let i = 0; i < n; ) {
      let j = i + 1;
      while (j < n && Math.abs(sorted[j].ts - sorted[i].ts) < 1e-6) j++;
      const avgRank = (i + j - 1) * 0.5;
      const u = n <= 1 ? 0.5 : avgRank / (n - 1);
      for (let k = i; k < j; k++) rankU.set(sorted[k].id, u);
      i = j;
    }

    const span = maxT - minT;
    const uById = new Map();
    for (const p of papers) {
      if (n <= 1) {
        uById.set(p.id, 0.5);
      } else {
        const lin = span > 1e-6 ? (tsById.get(p.id) - minT) / span : 0.5;
        uById.set(p.id, 0.58 * lin + 0.42 * rankU.get(p.id));
      }
    }

    const byYear = new Map();
    for (const p of papers) {
      const yr = Number(p.year);
      const year = Number.isFinite(yr) && yr > 0 ? Math.round(yr) : Math.floor(tsById.get(p.id));
      if (!byYear.has(year)) byYear.set(year, []);
      byYear.get(year).push(uById.get(p.id));
    }
    const years = [...byYear.keys()].sort((a, b) => a - b);
    let shownYears = years;
    if (years.length > 6) {
      shownYears = [];
      for (let i = 0; i < 6; i++) {
        shownYears.push(years[Math.round((i * (years.length - 1)) / 5)]);
      }
    }
    const yearAnchors = shownYears.map(year => {
      const vals = byYear.get(year);
      const meanU = vals.reduce((s, v) => s + v, 0) / vals.length;
      return { year, label: String(year), u: meanU };
    });

    return {
      tsById,
      uById,
      yearAnchors,
      yearRange: years.length ? [years[0], years[years.length - 1]] : null
    };
  }

  // Implicit secondary spatial affinity via IDF-weighted institution co-occurrence (zero data.js schema changes).
  function computeInstitutionAffinity(papers, byId) {
    const paperInsts = new Map();
    const docFreq = new Map();
    for (const p of papers) {
      const counts = new Map();
      for (const m of p.members || []) {
        const set = new Set();
        for (const aff of m.affiliations || []) {
          const clean = typeof aff === 'string' ? aff.trim() : '';
          if (clean) set.add(clean);
        }
        const profile = byId?.get(m.id);
        for (const aff of profile?.affiliations || []) {
          const clean = typeof aff === 'string' ? aff.trim() : '';
          if (clean) set.add(clean);
        }
        for (const inst of set) counts.set(inst, (counts.get(inst) || 0) + 1);
      }
      paperInsts.set(p.id, counts);
      for (const inst of counts.keys()) docFreq.set(inst, (docFreq.get(inst) || 0) + 1);
    }

    const vecs = new Map();
    for (const p of papers) {
      const counts = paperInsts.get(p.id);
      const weights = new Map();
      let norm2 = 0;
      for (const [inst, count] of counts) {
        const idf = 1 / Math.log2(2 + (docFreq.get(inst) || 1));
        const w = (1 + Math.log2(count)) * idf;
        weights.set(inst, w);
        norm2 += w * w;
      }
      vecs.set(p.id, { weights, norm: Math.sqrt(norm2) });
    }

    const simMap = new Map(papers.map(p => [p.id, new Map()]));
    for (let i = 0; i < papers.length; i++) {
      const a = papers[i];
      const va = vecs.get(a.id);
      if (!va.norm) continue;
      for (let j = i + 1; j < papers.length; j++) {
        const b = papers[j];
        const vb = vecs.get(b.id);
        if (!vb.norm) continue;
        let dot = 0;
        for (const [inst, wa] of va.weights) {
          const wb = vb.weights.get(inst);
          if (wb) dot += wa * wb;
        }
        if (dot > 0) {
          const sim = dot / (va.norm * vb.norm);
          simMap.get(a.id).set(b.id, sim);
          simMap.get(b.id).set(a.id, sim);
        }
      }
    }
    return simMap;
  }

  function buildComponents(papers, links) {
    const groups = [];
    const seen = new Set();
    for (const { id } of papers) {
      if (seen.has(id)) continue;
      const group = [id];
      seen.add(id);
      for (let idx = 0; idx < group.length; idx++) {
        for (const peer of links.get(group[idx]).keys()) {
          if (!seen.has(peer)) {
            seen.add(peer);
            group.push(peer);
          }
        }
      }
      groups.push(group);
    }
    groups.sort((a, b) => b.length - a.length || a[0].localeCompare(b[0]));
    return groups;
  }

  // Order connected components into institutional macro-clusters so affiliated lineages share adjacent sectors
  // while independent papers keep clear dark-space separation.
  function orderComponentsByAffinity(groups, instSim) {
    const m = groups.length;
    if (m <= 1) return groups.map((group, idx) => ({ group, macroId: 0, origIdx: idx }));

    const compSim = Array.from({ length: m }, () => new Float64Array(m));
    for (let i = 0; i < m; i++) {
      for (let j = i + 1; j < m; j++) {
        let sum = 0;
        for (const a of groups[i]) {
          const row = instSim.get(a);
          if (!row) continue;
          for (const b of groups[j]) sum += row.get(b) || 0;
        }
        const score = sum / Math.sqrt(groups[i].length * groups[j].length);
        compSim[i][j] = score;
        compSim[j][i] = score;
      }
    }

    const visited = new Uint8Array(m);
    const macros = [];
    for (let i = 0; i < m; i++) {
      if (visited[i]) continue;
      const cluster = [i];
      visited[i] = 1;
      for (let k = 0; k < cluster.length; k++) {
        const cur = cluster[k];
        for (let nxt = 0; nxt < m; nxt++) {
          if (!visited[nxt] && compSim[cur][nxt] > 0.02) {
            visited[nxt] = 1;
            cluster.push(nxt);
          }
        }
      }
      // Seriate components inside a macro-cluster to maximize adjacent institutional affinity.
      let orderedCluster = cluster;
      if (cluster.length > 2) {
        const affDeg = idx => cluster.reduce((acc, o) => acc + (o !== idx && compSim[idx][o] > 0.02 ? 1 : 0), 0);
        const affSum = idx => cluster.reduce((acc, o) => acc + compSim[idx][o], 0);
        cluster.sort((a, b) => affDeg(a) - affDeg(b) || affSum(a) - affSum(b) || groups[b].length - groups[a].length);
        const start = cluster[0];
        const remaining = new Set(cluster);
        remaining.delete(start);
        orderedCluster = [start];
        while (remaining.size) {
          const last = orderedCluster[orderedCluster.length - 1];
          let best = -1;
          let bestScore = -1;
          for (const cand of remaining) {
            const s = compSim[last][cand];
            if (s > bestScore || (s === bestScore && groups[cand].length > groups[best]?.length)) {
              bestScore = s;
              best = cand;
            }
          }
          remaining.delete(best);
          orderedCluster.push(best);
        }
      }
      const totalPapers = orderedCluster.reduce((s, idx) => s + groups[idx].length, 0);
      macros.push({ indices: orderedCluster, totalPapers });
    }

    macros.sort((a, b) => b.totalPapers - a.totalPapers || b.indices.length - a.indices.length || a.indices[0] - b.indices[0]);

    const result = [];
    macros.forEach((macro, macroId) => {
      for (const idx of macro.indices) {
        result.push({ group: groups[idx], macroId, origIdx: idx });
      }
    });
    return result;
  }

  function allocateSectors(orderedComps) {
    const count = orderedComps.length;
    if (count === 0) return [];
    if (count === 1) {
      return [{ ...orderedComps[0], start: 0, end: Math.PI * 2, span: Math.PI * 2 }];
    }
    const weights = orderedComps.map(c => Math.max(0.95, Math.pow(c.group.length, 0.94)));
    const gaps = orderedComps.map((c, i) => {
      const next = orderedComps[(i + 1) % count];
      return c.macroId === next.macroId ? 0.20 : 0.54;
    });
    const totalWeight = weights.reduce((s, w) => s + w, 0) + gaps.reduce((s, g) => s + g, 0);
    // Start primary component centered on the back-left / left hemisphere for balanced initial framing
    const firstSpan = (weights[0] / totalWeight) * Math.PI * 2;
    let cursor = Math.PI - firstSpan * 0.5;
    return orderedComps.map((c, i) => {
      const span = (weights[i] / totalWeight) * Math.PI * 2;
      const gap = (gaps[i] / totalWeight) * Math.PI * 2;
      const sector = { ...c, start: cursor, end: cursor + span, span };
      cursor += span + gap;
      return sector;
    });
  }

  // Assign angles within a component sector: coauthor-linked branches stay close while
  // same-era papers repel angularly so they never stack on top of each other.
  function assignSectorAngles(group, start, end, links, uById) {
    const angles = new Map();
    const span = end - start;
    const mid = (start + end) * 0.5;
    if (group.length === 1) {
      angles.set(group[0], mid);
      return angles;
    }
    if (group.length === 2) {
      const sorted = [...group].sort((a, b) => uById.get(a) - uById.get(b) || a.localeCompare(b));
      const offset = Math.min(0.28, span * 0.24);
      angles.set(sorted[0], mid - offset);
      angles.set(sorted[1], mid + offset);
      return angles;
    }

    // Coauthor-aware linear ordering starting from lowest-degree earliest peripheral node
    const deg = id => links.get(id).size;
    const candidates = [...group].sort(
      (a, b) => deg(a) - deg(b) || uById.get(a) - uById.get(b) || a.localeCompare(b)
    );
    const ordered = [candidates[0]];
    const remaining = new Set(group);
    remaining.delete(candidates[0]);
    while (remaining.size) {
      const last = ordered[ordered.length - 1];
      let best = null;
      let bestScore = -Infinity;
      for (const id of remaining) {
        const direct = links.get(last).get(id) || 0;
        let recency = 0;
        for (let k = Math.max(0, ordered.length - 3); k < ordered.length; k++) {
          recency += (links.get(ordered[k]).get(id) || 0) * (k === ordered.length - 1 ? 1.0 : 0.4);
        }
        const timeProx = 1 - Math.abs(uById.get(id) - uById.get(last));
        const score = direct * 4.0 + recency * 1.2 + timeProx * 0.65;
        if (score > bestScore || (score === bestScore && uById.get(id) < uById.get(best))) {
          bestScore = score;
          best = id;
        }
      }
      remaining.delete(best);
      ordered.push(best);
    }

    const pad = Math.min(0.08, span * 0.04);
    const lo = start + pad;
    const hi = end - pad;
    const innerSpan = Math.max(0.01, hi - lo);
    const theta = ordered.map((_, i) => lo + (innerSpan * i) / (ordered.length - 1));
    const idxOf = new Map(ordered.map((id, i) => [id, i]));
    const minSep = Math.min(0.46, (innerSpan / ordered.length) * 0.98);

    for (let iter = 0; iter < 56; iter++) {
      const force = new Float64Array(ordered.length);
      for (let i = 0; i < ordered.length; i++) {
        const idA = ordered[i];
        const uA = uById.get(idA);
        for (const [peer, count] of links.get(idA)) {
          const j = idxOf.get(peer);
          if (j === undefined) continue;
          const diff = theta[j] - theta[i];
          const sameEra = Math.abs(uById.get(peer) - uA) < 0.22;
          if (!sameEra) force[i] += diff * 0.004 * Math.log2(1 + count);
        }
        for (let j = i + 1; j < ordered.length; j++) {
          const dU = Math.abs(uA - uById.get(ordered[j]));
          const dT = theta[j] - theta[i];
          const absT = Math.abs(dT);
          const targetSep = dU < 0.28 ? minSep * (1.35 - dU * 1.1) : minSep * 0.62;
          if (absT < targetSep) {
            const sign = dT === 0 ? (i < j ? 1 : -1) : Math.sign(dT);
            const push = (targetSep - absT) * 0.34;
            force[i] -= sign * push;
            force[j] += sign * push;
          }
        }
      }
      for (let i = 0; i < ordered.length; i++) {
        theta[i] = Math.max(lo, Math.min(hi, theta[i] + force[i]));
      }
    }

    // Re-normalize across [lo, hi] so multi-paper sectors always span their full allocated arc
    let minT = Infinity;
    let maxT = -Infinity;
    for (let i = 0; i < theta.length; i++) {
      if (theta[i] < minT) minT = theta[i];
      if (theta[i] > maxT) maxT = theta[i];
    }
    const usedSpan = maxT - minT;
    if (usedSpan > 1e-4) {
      for (let i = 0; i < theta.length; i++) {
        theta[i] = lo + ((theta[i] - minT) / usedSpan) * innerSpan;
      }
    }

    ordered.forEach((id, i) => angles.set(id, theta[i]));
    return angles;
  }

  function computeNodeMetrics(papers, links) {
    const scaleRaw = new Map();
    const hubRaw = new Map();
    let minScale = Infinity;
    let maxScale = -Infinity;
    let maxHub = 0;
    for (const p of papers) {
      const s = Math.log2(Math.max(2, (p.members || []).length));
      scaleRaw.set(p.id, s);
      if (s < minScale) minScale = s;
      if (s > maxScale) maxScale = s;

      const nbrs = links.get(p.id);
      let weightSum = 0;
      for (const c of nbrs.values()) weightSum += c;
      const h = nbrs.size + Math.log2(1 + weightSum) * 0.65;
      hubRaw.set(p.id, h);
      if (h > maxHub) maxHub = h;
    }

    const scaleScore = new Map();
    const hubScore = new Map();
    const scaleSpan = maxScale - minScale;
    for (const p of papers) {
      scaleScore.set(p.id, scaleSpan > 1e-6 ? (scaleRaw.get(p.id) - minScale) / scaleSpan : 0.5);
      hubScore.set(p.id, maxHub > 1e-6 ? hubRaw.get(p.id) / maxHub : 0);
    }
    return { scaleScore, hubScore };
  }

  // 1. 年轮 (rings): Balanced Chronological Galactic Disk (Time x Lineage x Scale)
  function layoutRings(papers, links, time, sectors, metrics) {
    const positions = new Map();
    if (!papers.length) {
      return { positions, guides: [], defaultPitch: 0.56, defaultDistance: 3.32 };
    }
    if (papers.length === 1) {
      positions.set(papers[0].id, { x: 0, y: 0, z: 0 });
      return { positions, guides: [], defaultPitch: 0.56, defaultDistance: 3.32 };
    }

    const rMin = 0.32;
    const rMax = 1.34;
    const radiusOf = u => rMin + (rMax - rMin) * u;

    const nodes = [];
    for (const sector of sectors) {
      const angles = assignSectorAngles(sector.group, sector.start, sector.end, links, time.uById);
      for (const id of sector.group) {
        const r = radiusOf(time.uById.get(id));
        const theta = angles.get(id);
        const elev = (0.65 * metrics.scaleScore.get(id) + 0.35 * metrics.hubScore.get(id) - 0.5) * 0.34;
        nodes.push({
          id,
          x: r * Math.cos(theta),
          y: elev,
          z: r * Math.sin(theta),
          targetR: r
        });
      }
    }

    // Gentle XZ minimum-distance polish pass softly tethered to chronological radius
    const minXZ = 0.42;
    for (let iter = 0; iter < 24; iter++) {
      for (let i = 0; i < nodes.length; i++) {
        for (let j = i + 1; j < nodes.length; j++) {
          const a = nodes[i];
          const b = nodes[j];
          let dx = b.x - a.x;
          let dz = b.z - a.z;
          let d = Math.hypot(dx, dz);
          if (d >= minXZ) continue;
          if (d < 1e-4) {
            dx = 0.01;
            dz = 0;
            d = 0.01;
          }
          const push = (minXZ - d) * 0.32;
          const ux = dx / d;
          const uz = dz / d;
          a.x -= ux * push;
          a.z -= uz * push;
          b.x += ux * push;
          b.z += uz * push;
        }
      }
      for (const p of nodes) {
        const curR = Math.hypot(p.x, p.z) || 0.001;
        const blendedR = Math.max(rMin - 0.04, Math.min(rMax + 0.06, curR * 0.72 + p.targetR * 0.28));
        p.x = (p.x / curR) * blendedR;
        p.z = (p.z / curR) * blendedR;
      }
    }

    // Subtle bounded XZ centroid balance so the disk stays well-framed inside the year rings
    let sx = 0;
    let sz = 0;
    for (const p of nodes) {
      sx += p.x;
      sz += p.z;
    }
    const shiftX = Math.max(-0.08, Math.min(0.08, (sx / nodes.length) * 0.45));
    const shiftZ = Math.max(-0.08, Math.min(0.08, (sz / nodes.length) * 0.45));
    for (const p of nodes) {
      positions.set(p.id, { x: p.x - shiftX, y: p.y, z: p.z - shiftZ });
    }

    const guides = time.yearAnchors.map(a => ({
      year: a.year,
      label: a.label,
      radius: radiusOf(a.u),
      y: 0
    }));

    return { positions, guides, defaultPitch: 0.56, defaultDistance: 3.32 };
  }

  // 2. 星云 (cluster): True 3D Gravity Nebula (deterministic 3D force/stress layout)
  function layoutCluster(papers, links, orderedComps, instSim) {
    const positions = new Map();
    if (!papers.length) {
      return { positions, guides: [], defaultPitch: 0.20, defaultDistance: 3.20 };
    }
    if (papers.length === 1) {
      positions.set(papers[0].id, { x: 0, y: 0, z: 0 });
      return { positions, guides: [], defaultPitch: 0.20, defaultDistance: 3.20 };
    }

    const m = orderedComps.length;
    const compOf = new Map();
    const pts = [];
    const pairAxes = [];
    const goldenAngle = 2.399963229728653;

    // Deterministic volumetric 3D initialization ordered by institutional macro-clusters
    orderedComps.forEach((comp, ci) => {
      const group = comp.group;
      const ringAng = m === 1 ? 0 : Math.PI * 0.85 - (ci * Math.PI * 2) / m;
      const cRad = m === 1 ? 0 : 0.72 + (ci % 2 ? 0.12 : -0.06);
      const cx = m === 1 ? 0 : cRad * Math.cos(ringAng);
      const cz = m === 1 ? 0 : cRad * Math.sin(ringAng);
      const cy = m === 1 ? 0 : 0.30 * Math.sin(ringAng * 1.5 + ci * 1.15);

      const gLen = group.length;
      const baseIdx = pts.length;
      let pairDir = null;
      if (gLen === 2) {
        // Distinct non-parallel 3D unit axis per 2-paper constellation (golden-angle azimuth + alternating elevation)
        const az = ci * 2.399963 + hash01(group[0]) * 0.9;
        const el = (ci % 2 === 0 ? 1 : -1) * (0.28 + ((ci * 37) % 10) * 0.06);
        pairDir = [Math.cos(el) * Math.cos(az), Math.sin(el), Math.cos(el) * Math.sin(az)];
        pairAxes.push({ i0: baseIdx, i1: baseIdx + 1, dir: pairDir });
      }
      group.forEach((id, idx) => {
        compOf.set(id, ci);
        let lx = 0;
        let ly = 0;
        let lz = 0;
        if (gLen === 2 && pairDir) {
          const sign = idx === 0 ? -1 : 1;
          const rad = 0.26;
          lx = sign * rad * pairDir[0];
          ly = sign * rad * pairDir[1];
          lz = sign * rad * pairDir[2];
        } else if (gLen > 2) {
          const t = (idx + 0.5) / gLen;
          const phi = Math.acos(1 - 2 * t);
          const th = idx * goldenAngle + ci * 1.37;
          const rad = 0.26 + 0.28 * Math.cbrt(t);
          lx = rad * Math.sin(phi) * Math.cos(th);
          ly = rad * Math.cos(phi) * 0.72;
          lz = rad * Math.sin(phi) * Math.sin(th);
        }
        pts.push({ id, comp: ci, x: cx + lx, y: cy + ly, z: cz + lz, fx: 0, fy: 0, fz: 0 });
      });
    });

    const n = pts.length;
    const iterations = 160;
    for (let iter = 0; iter < iterations; iter++) {
      const cool = 0.24 * (1 - (iter / iterations) * 0.65);
      for (let i = 0; i < n; i++) {
        pts[i].fx = 0;
        pts[i].fy = 0;
        pts[i].fz = 0;
      }

      for (let i = 0; i < n; i++) {
        const a = pts[i];
        const aLinks = links.get(a.id);
        const aInst = instSim.get(a.id);
        for (let j = i + 1; j < n; j++) {
          const b = pts[j];
          let dx = b.x - a.x;
          let dy = b.y - a.y;
          let dz = b.z - a.z;
          let d2 = dx * dx + dy * dy + dz * dz;
          if (d2 < 1e-6) {
            const ang = (i * 7 + j * 13) * 0.618;
            dx = 0.01 * Math.cos(ang);
            dy = 0.01 * Math.sin(ang * 1.3);
            dz = 0.01 * Math.sin(ang);
            d2 = dx * dx + dy * dy + dz * dz;
          }
          const d = Math.sqrt(d2);
          const ux = dx / d;
          const uy = dy / d;
          const uz = dz / d;

          const coCount = aLinks.get(b.id) || 0;
          const sameComp = a.comp === b.comp;
          const wInst = aInst?.get(b.id) || 0;

          // Universal short-range Coulomb repulsion + hard comfort radius
          let f = -0.048 / (d2 + 0.04);
          if (d < 0.48) f -= (0.48 - d) * 1.35;

          if (coCount > 0) {
            // Strong coauthor spring attraction with comfortable spacing
            const ideal = 0.48 + 0.22 / Math.sqrt(coCount);
            const strength = 0.48 + 0.11 * Math.log2(1 + coCount);
            f += (d - ideal) * strength;
          } else if (sameComp) {
            if (d > 1.02) f += (d - 1.02) * 0.12;
            else if (d < 0.60) f -= (0.60 - d) * 0.72;
          } else {
            // Inter-component dark-space channel repulsion + subtle institutional affinity
            const channel = wInst > 0.04 ? 0.82 : 1.08;
            if (d < channel) {
              f -= (channel - d) * (wInst > 0.04 ? 0.75 : 1.0);
            } else if (wInst > 0.04 && d > 0.96) {
              f += (d - 0.96) * 0.16 * wInst;
            }
          }

          a.fx += ux * f;
          a.fy += uy * f;
          a.fz += uz * f;
          b.fx -= ux * f;
          b.fy -= uy * f;
          b.fz -= uz * f;
        }
      }

      // Zero-net-force 3D orientation torque so distinct 2-paper pairs never comb into parallel clones
      for (const { i0, i1, dir } of pairAxes) {
        const a = pts[i0];
        const b = pts[i1];
        const vx = b.x - a.x;
        const vy = b.y - a.y;
        const vz = b.z - a.z;
        const len = Math.hypot(vx, vy, vz) || 0.4;
        const tx = dir[0] * len;
        const ty = dir[1] * len;
        const tz = dir[2] * len;
        const k = 0.085;
        a.fx -= (tx - vx) * k;
        a.fy -= (ty - vy) * k;
        a.fz -= (tz - vz) * k;
        b.fx += (tx - vx) * k;
        b.fy += (ty - vy) * k;
        b.fz += (tz - vz) * k;
      }

      // Soft 3D ellipsoidal centering gravity
      for (let i = 0; i < n; i++) {
        const p = pts[i];
        p.fx -= p.x * 0.030;
        p.fy -= p.y * 0.056;
        p.fz -= p.z * 0.034;

        const stepLen = Math.hypot(p.fx, p.fy, p.fz) * cool;
        const maxStep = 0.16;
        const scale = stepLen > maxStep ? maxStep / stepLen : 1;
        p.x += p.fx * cool * scale;
        p.y += p.fy * cool * scale;
        p.z += p.fz * cool * scale;
      }
    }

    // Center centroid and normalize to a volumetric 3D ellipsoid (stays rich under 90-degree rotation)
    let sx = 0, sy = 0, sz = 0;
    for (const p of pts) {
      sx += p.x;
      sy += p.y;
      sz += p.z;
    }
    const cx = sx / n;
    const cy = sy / n;
    const cz = sz / n;
    let maxX = 0.001, maxY = 0.001, maxZ = 0.001;
    for (const p of pts) {
      p.x -= cx;
      p.y -= cy;
      p.z -= cz;
      maxX = Math.max(maxX, Math.abs(p.x));
      maxY = Math.max(maxY, Math.abs(p.y));
      maxZ = Math.max(maxZ, Math.abs(p.z));
    }

    const limX = 1.45;
    const limY = 0.72;
    const limZ = 1.15;
    if (n >= 4) {
      // Fit smoothly into a balanced volumetric 3D ellipsoid (stays rich under 90-degree rotation)
      const kx = limX / maxX;
      const ky = limY / maxY;
      const kz = limZ / maxZ;
      const uniformK = Math.min(kx, ky, kz);
      const sxK = uniformK * 0.35 + kx * 0.65;
      const syK = uniformK * 0.35 + ky * 0.65;
      const szK = uniformK * 0.35 + kz * 0.65;
      for (const p of pts) {
        p.x = Math.max(-limX, Math.min(limX, p.x * sxK));
        p.y = Math.max(-limY, Math.min(limY, p.y * syK));
        p.z = Math.max(-limZ, Math.min(limZ, p.z * szK));
      }
      // Final minimum-distance polish pass so dense sub-clusters stay airy after scaling
      const minComfort = 0.48;
      for (let pass = 0; pass < 20; pass++) {
        for (let i = 0; i < n; i++) {
          for (let j = i + 1; j < n; j++) {
            const a = pts[i];
            const b = pts[j];
            const dx = b.x - a.x;
            const dy = b.y - a.y;
            const dz = b.z - a.z;
            const d = Math.hypot(dx, dy, dz) || 0.001;
            if (d >= minComfort) continue;
            const push = (minComfort - d) * 0.34;
            const ux = dx / d;
            const uy = dy / d;
            const uz = dz / d;
            a.x = Math.max(-limX, Math.min(limX, a.x - ux * push));
            a.y = Math.max(-limY, Math.min(limY, a.y - uy * push));
            a.z = Math.max(-limZ, Math.min(limZ, a.z - uz * push));
            b.x = Math.max(-limX, Math.min(limX, b.x + ux * push));
            b.y = Math.max(-limY, Math.min(limY, b.y + uy * push));
            b.z = Math.max(-limZ, Math.min(limZ, b.z + uz * push));
          }
        }
      }
    } else {
      const uniformK = Math.min(limX / maxX, limY / maxY, limZ / maxZ);
      for (const p of pts) {
        p.x *= uniformK;
        p.y *= uniformK;
        p.z *= uniformK;
      }
    }

    for (const p of pts) positions.set(p.id, { x: p.x, y: p.y, z: p.z });
    return { positions, guides: [], defaultPitch: 0.20, defaultDistance: 3.20 };
  }

  // 3. 时间塔 (tower): Layered Chronological Astronomical Tower
  // Discrete equally-spaced year decks (ascending), subtle intra-year month elevation, expanding floor radii.
  function layoutTower(papers, links, time, sectors, metrics) {
    const positions = new Map();
    if (!papers.length) {
      return { positions, guides: [], towerMeta: null, defaultPitch: 0.24, defaultDistance: 3.35 };
    }
    if (papers.length === 1) {
      const d0 = parsePaperDateInfo(papers[0]);
      const era = towerEraColor(0.5);
      positions.set(papers[0].id, { x: 0, y: 0.06, z: 0 });
      const floorByPaper = new Map([
        [papers[0].id, { year: d0.year, floorY: 0, ...era, ymLabel: d0.ymLabel }]
      ]);
      return {
        positions,
        guides: [
          {
            kind: 'tower-floor',
            year: d0.year,
            count: 1,
            label: d0.year + ' · 1 篇',
            shortLabel: String(d0.year),
            radius: 1.00,
            innerRadius: 0.42,
            y: 0,
            ...era
          }
        ],
        towerMeta: { axisBottom: -0.22, axisTop: 0.34, floorByPaper },
        defaultPitch: 0.25,
        defaultDistance: 3.55
      };
    }

    const paperById = new Map(papers.map(p => [p.id, p]));
    const dateById = new Map();
    const countByYear = new Map();
    for (const p of papers) {
      const info = parsePaperDateInfo(p);
      dateById.set(p.id, info);
      countByYear.set(info.year, (countByYear.get(info.year) || 0) + 1);
    }

    const years = [...countByYear.keys()].sort((a, b) => a - b);
    const numYears = years.length;
    const yBottom = numYears <= 1 ? 0 : -0.66;
    const yTop = numYears <= 1 ? 0 : 0.54;
    const floorStep = numYears <= 1 ? 0.68 : (yTop - yBottom) / (numYears - 1);
    const maxLift = Math.min(0.16, floorStep * 0.25);

    const floorInfoByYear = new Map();
    const guides = years.map((year, fi) => {
      const t = numYears <= 1 ? 0.5 : fi / (numYears - 1);
      const y = numYears <= 1 ? 0 : yBottom + fi * floorStep;
      const count = countByYear.get(year);
      const densityBonus = count > 8 ? Math.min(0.10, (count - 8) * 0.016) : 0;
      const radius = 0.88 + 0.24 * t + densityBonus;
      const innerRadius = radius * 0.42;
      const era = towerEraColor(t);
      const info = {
        kind: 'tower-floor',
        year,
        count,
        label: year + ' · ' + count + ' 篇',
        shortLabel: String(year),
        radius,
        innerRadius,
        y,
        ...era
      };
      floorInfoByYear.set(year, info);
      return info;
    });

    const entriesByYear = new Map();
    for (const sector of sectors) {
      const angles = assignSectorAngles(sector.group, sector.start, sector.end, links, time.uById);
      for (const id of sector.group) {
        const dInfo = dateById.get(id) || parsePaperDateInfo(paperById.get(id));
        const fInfo = floorInfoByYear.get(dInfo.year);
        const entry = {
          id,
          dInfo,
          fInfo,
          hub: metrics.hubScore.get(id),
          theta: angles.get(id)
        };
        if (!entriesByYear.has(dInfo.year)) entriesByYear.set(dInfo.year, []);
        entriesByYear.get(dInfo.year).push(entry);
      }
    }

    const nodes = [];
    const floorByPaper = new Map();
    for (const [, entries] of entriesByYear) {
      const fCount = entries.length;
      if (fCount >= 9) {
        entries.sort((a, b) => a.theta - b.theta || a.id.localeCompare(b.id));
      }
      let lowHubIdx = 0;
      for (const { id, dInfo, fInfo, hub, theta } of entries) {
        const y = fInfo.y + 0.025 + dInfo.monthFrac * (maxLift - 0.025);
        const rMinNode = Math.max(0.28, fInfo.radius * 0.36);
        const rMaxNode = fInfo.radius * 0.91;
        let r;
        if (fCount >= 12) {
          if (hub < 0.28) {
            const bandScale = [0.56, 0.76, 0.92][lowHubIdx % 3];
            r = fInfo.radius * bandScale;
            lowHubIdx++;
          } else {
            r = rMinNode + (rMaxNode * 0.62 - rMinNode) * (1 - Math.pow(hub, 0.80));
          }
        } else if (fCount >= 9 && hub < 0.28) {
          const bandScale = [0.64, 0.90][lowHubIdx % 2];
          r = fInfo.radius * bandScale;
          lowHubIdx++;
        } else {
          r = rMaxNode - (rMaxNode - rMinNode) * Math.pow(hub, 0.80);
        }
        nodes.push({
          id,
          year: dInfo.year,
          floorCount: fCount,
          x: r * Math.cos(theta),
          y,
          z: r * Math.sin(theta),
          targetR: r,
          minR: rMinNode * 0.88,
          maxR: fInfo.radius * 0.94
        });
        floorByPaper.set(id, {
          year: dInfo.year,
          floorY: fInfo.y,
          rgb: fInfo.rgb,
          rgbCsv: fInfo.rgbCsv,
          hex: fInfo.hex,
          ymLabel: dInfo.ymLabel
        });
      }
    }

    // Same-year XZ-only separation pass on each floor deck (preserves chronological Y strictly)
    for (let iter = 0; iter < 36; iter++) {
      for (let i = 0; i < nodes.length; i++) {
        for (let j = i + 1; j < nodes.length; j++) {
          const a = nodes[i];
          const b = nodes[j];
          if (a.year !== b.year) continue;
          const minXZ = a.floorCount >= 12 ? 0.38 : a.floorCount >= 9 ? 0.41 : 0.44;
          let dx = b.x - a.x;
          let dz = b.z - a.z;
          let d = Math.hypot(dx, dz);
          if (d >= minXZ) continue;
          if (d < 1e-4) {
            dx = 0.01;
            dz = 0;
            d = 0.01;
          }
          const push = (minXZ - d) * 0.35;
          const ux = dx / d;
          const uz = dz / d;
          a.x -= ux * push;
          a.z -= uz * push;
          b.x += ux * push;
          b.z += uz * push;
        }
      }
      for (const p of nodes) {
        const curR = Math.hypot(p.x, p.z) || 0.001;
        const keepCur = p.floorCount >= 9 ? 0.86 : 0.80;
        const blendedR = Math.max(p.minR, Math.min(p.maxR, curR * keepCur + p.targetR * (1 - keepCur)));
        p.x = (p.x / curR) * blendedR;
        p.z = (p.z / curR) * blendedR;
      }
    }

    for (const p of nodes) positions.set(p.id, { x: p.x, y: p.y, z: p.z });

    const towerMeta = {
      axisBottom: yBottom - 0.10,
      axisTop: yTop + maxLift + 0.16,
      floorByPaper
    };

    return { positions, guides, towerMeta, defaultPitch: 0.25, defaultDistance: 3.62 };
  }

  function layoutConstellations(papers, pairs, options = {}) {
    const mode = normalizeLayoutMode(options.mode);
    const byId = options.byId || null;
    const links = new Map(papers.map(p => [p.id, new Map()]));
    for (const { left, right, count } of pairs) {
      if (!links.has(left.id) || !links.has(right.id)) continue;
      links.get(left.id).set(right.id, count);
      links.get(right.id).set(left.id, count);
    }

    const time = computeTimeMetrics(papers);
    const instSim = computeInstitutionAffinity(papers, byId);
    const groups = buildComponents(papers, links);
    const orderedComps = orderComponentsByAffinity(groups, instSim);
    const sectors = allocateSectors(orderedComps);
    const metrics = computeNodeMetrics(papers, links);

    let result;
    if (mode === 'cluster') {
      result = layoutCluster(papers, links, orderedComps, instSim);
    } else if (mode === 'tower') {
      result = layoutTower(papers, links, time, sectors, metrics);
    } else {
      result = layoutRings(papers, links, time, sectors, metrics);
    }

    return {
      positions: result.positions,
      neighbors: links,
      layoutMeta: {
        mode,
        guides: result.guides,
        towerMeta: result.towerMeta || null,
        yearRange: time.yearRange,
        defaultPitch: result.defaultPitch,
        defaultDistance: result.defaultDistance
      }
    };
  }

  Atlas.LAYOUT_MODES = LAYOUT_MODES;
  Atlas.normalizeLayoutMode = normalizeLayoutMode;
  Atlas.parsePaperDateInfo = parsePaperDateInfo;
  Atlas.parsePaperTimestamp = parsePaperTimestamp;
  Atlas.towerEraColor = towerEraColor;
  Atlas.solveKepler = solveKepler;
  Atlas.keplerPlaneCoords = keplerPlaneCoords;
  Atlas.layoutAuthorOrbits = layoutAuthorOrbits;
  Atlas.orbitalPosition = orbitalPosition;
  Atlas.HELIX_VEL_DIR = HELIX_VEL_DIR;
  Atlas.helicalOrbitalPosition = helicalOrbitalPosition;
  Atlas.helicalSpinePosition = helicalSpinePosition;
  Atlas.layoutConstellations = layoutConstellations;
})(window.ResearchAtlas = window.ResearchAtlas || {});
