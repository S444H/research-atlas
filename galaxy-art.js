'use strict';

(function (Atlas) {
  // Entries identify two separate observations for each curated sky.
  const surveyCredit = 'ESO/Digitized Sky Survey 2 · Davide De Martin';
  const eso = (id, label, credit) => ({
    label,
    credit,
    url: 'https://www.eso.org/public/images/' + id + '/'
  });
  const SKY_OBSERVATIONS = {
    galaxy: {
      nebula: eso('eso0932a', '银河全景', 'ESO/S. Brunier'),
      field: {
        label: '银河近红外全天图',
        credit: '2MASS/IPAC · 恒星测光重建',
        url: 'https://coolcosmos.ipac.caltech.edu/images/142'
      }
    },
    pint: {
      nebula: eso('eso1103a', '猎户座大星云', 'ESO/Igor Chekalin'),
      field: eso('eso1304c', '猎户座广域星场', surveyCredit)
    },
    priorvla: {
      nebula: {
        label: '昴星团反射星云',
        credit: 'NASA/ESA/Hubble Heritage Team (STScI/AURA), George Herbig & Theodore Simon (University of Hawaii)',
        url: 'https://esahubble.org/images/opo0036a/'
      },
      field: {
        label: '昴星团广域星场',
        credit: 'NOIRLab/NSF/AURA/T.A. Rector (University of Alaska Anchorage), R. Cool (University of Arizona) and WIYN',
        url: 'https://noirlab.edu/public/images/noao-m45/'
      }
    },
    'atomic-wam': {
      nebula: eso('eso1828a', '船底座星云', 'ESO/J. Emerson/M. Irwin/J. Lewis'),
      field: eso('eso1828c', '船底座广域星场', surveyCredit)
    },
    'v-jepa-policy': {
      nebula: eso('eso1403a', '礁湖星云', 'ESO/VPHAS+ team'),
      field: eso('eso1403c', '礁湖广域星场', surveyCredit)
    },
    prts: {
      nebula: eso('eso0926a', '鹰状星云', 'ESO'),
      field: {
        label: '鹰状星云广域星场',
        credit: surveyCredit,
        url: 'https://esahubble.org/images/heic1501e/'
      }
    }
  };

  function generatedSky(key, nebula) {
    let seed = 2166136261;
    for (const char of key) seed = Math.imul(seed ^ char.charCodeAt(0), 16777619) >>> 0;
    const random = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    const image = document.createElement('canvas');
    image.width = 960;
    image.height = 540;
    const g = image.getContext('2d');
    const hue = random() * 360;
    g.fillStyle = '#070e1e';
    g.fillRect(0, 0, 960, 540);
    const slope = (random() - 0.5) * 0.85;
    const mid = 100 + random() * 340;
    if (nebula) {
      g.globalCompositeOperation = 'screen';
      for (let i = 0; i < 125; i++) {
        const x = random() * 1100 - 70;
        const y = mid + (x - 480) * slope + (random() - 0.5) * 170;
        const r = 24 + random() * 110;
        const glow = g.createRadialGradient(x, y, 0, x, y, r);
        glow.addColorStop(0, 'hsla(' + ((hue + random() * 85) % 360) + ',65%,60%,.10)');
        glow.addColorStop(1, 'transparent');
        g.fillStyle = glow;
        g.fillRect(x - r, y - r, r * 2, r * 2);
      }
      g.globalCompositeOperation = 'source-over';
    }
    for (let i = 0; i < (nebula ? 1500 : 2500); i++) {
      const x = random() * 960;
      const y = i % 3 ? random() * 540 : mid + (x - 480) * slope + (random() - 0.5) * 125;
      const r = 0.24 + random() ** 6 * 1.35;
      g.fillStyle = random() > 0.75 ? '#ffe4ba' : '#c9defb';
      g.globalAlpha = 0.22 + random() * 0.72;
      g.beginPath();
      g.arc(x, y, r, 0, Math.PI * 2);
      g.fill();
    }
    return image.toDataURL('image/png');
  }

  class GalaxySky {
    constructor(root, motion) {
      this.layer = root.querySelector('.sky-backdrop');
      this.caption = root.querySelector('.sky-source summary');
      this.credit = root.querySelector('.sky-credit');
      this.motion = motion;
      this.revision = 0;
      this.lastShift = '';
      this.activeAnim = null;
    }
    setParallax(x, y) {
      const shift = 'translate3d(' + x.toFixed(1) + 'px,' + y.toFixed(1) + 'px,0)';
      if (shift === this.lastShift) return;
      this.lastShift = shift;
      this.layer.style.transform = shift;
    }
    settle(instant = false) {
      if (!this.activeAnim) return;
      if (instant) {
        this.activeAnim.finish();
        return;
      }
      try {
        this.activeAnim.playbackRate = 3.2;
      } catch {}
    }
    showDomeInfo(paper, preset) {
      const key = 'dome:' + (paper?.id || 'galaxy') + '/' + preset;
      this.request = key;
      this.revision++;
      if (this.activeAnim) {
        this.activeAnim.onfinish = null;
        this.activeAnim.cancel();
        this.activeAnim = null;
      }
      this.layer.hidden = true;
      this.layer.dataset.sky = key;
      const modeName = preset === 'field' ? '极净深空' : '星云穹顶';
      this.caption.textContent = paper ? '360° ' + paper.short + ' ' + modeName : '360° 银道' + modeName;
      this.credit.textContent = 'WebGL 2 实时球面深空渲染 · 切换至「影像」查看 ESO/Hubble 真实天文摄影';
      this.credit.removeAttribute('href');
    }
    async show(paper, preset, mode = null) {
      this.layer.hidden = false;
      const imagePreset = preset === 'field' ? 'field' : 'nebula';
      const id = paper?.id || 'galaxy';
      const key = id + '/' + imagePreset;
      if (this.request === key) return;
      this.request = key;
      const revision = ++this.revision;
      let entry = Object.hasOwn(SKY_OBSERVATIONS, id) ? SKY_OBSERVATIONS[id][imagePreset] : null;
      const image = new Image();
      image.alt = '';
      if (entry) {
        image.src = 'assets/skies/' + id + '-' + imagePreset + '.webp';
        try {
          await image.decode();
        } catch {
          entry = null;
        }
      }
      if (this.revision !== revision) return;
      if (!entry) {
        image.src = generatedSky(key, imagePreset === 'nebula');
        await image.decode();
        if (this.revision !== revision) return;
      }
      let previous = this.layer.lastElementChild;
      if (this.activeAnim) {
        const currentOpacity = previous ? parseFloat(getComputedStyle(previous).opacity) : 1;
        this.activeAnim.onfinish = null;
        this.activeAnim.cancel();
        this.activeAnim = null;
        if (currentOpacity < 0.35 && this.layer.firstElementChild && this.layer.firstElementChild !== previous) {
          previous = this.layer.firstElementChild;
        }
      }
      this.layer.replaceChildren(...(previous ? [previous, image] : [image]));
      this.layer.dataset.sky = key;
      this.caption.textContent = entry ? entry.label : '生成星空 · ' + (imagePreset === 'nebula' ? '星云' : '深空');
      this.credit.textContent = entry ? entry.credit : '根据论文与外观固定生成';
      if (entry) this.credit.href = entry.url;
      else this.credit.removeAttribute('href');
      if (!previous) return;
      if (this.motion.matches) {
        previous.remove();
        return;
      }
      const config =
        mode === 'dive'
          ? {
              frames: [
                { opacity: 0, offset: 0 },
                { opacity: 0, offset: 0.24 },
                { opacity: 1, offset: 1 }
              ],
              duration: 700,
              easing: 'cubic-bezier(0.22, 0.61, 0.36, 1)'
            }
          : mode === 'hop'
            ? {
                frames: [
                  { opacity: 0, offset: 0 },
                  { opacity: 0, offset: 0.18 },
                  { opacity: 1, offset: 1 }
                ],
                duration: 580,
                easing: 'cubic-bezier(0.22, 0.61, 0.36, 1)'
              }
            : mode === 'return'
              ? {
                  frames: [
                    { opacity: 0, offset: 0 },
                    { opacity: 0, offset: 0.12 },
                    { opacity: 1, offset: 1 }
                  ],
                  duration: 520,
                  easing: 'ease-out'
                }
              : {
                  frames: [{ opacity: 0 }, { opacity: 1 }],
                  duration: 420,
                  easing: 'ease-out'
                };
      const anim = image.animate(config.frames, { duration: config.duration, easing: config.easing });
      this.activeAnim = anim;
      anim.onfinish = () => {
        if (this.activeAnim === anim) this.activeAnim = null;
        previous.remove();
      };
    }
  }

  Atlas.GalaxySky = GalaxySky;
})(window.ResearchAtlas = window.ResearchAtlas || {});
