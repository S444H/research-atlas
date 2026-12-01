'use strict';

(() => {
  const Atlas = (window.ResearchAtlas = window.ResearchAtlas || {});

  class PaperPath {
    constructor(root, frame, compare) {
      this.frame = frame;
      this.compare = compare;
      const find = id => root.querySelector('#path-' + id);
      this.toggle = find('toggle');
      this.panel = find('panel');
      this.start = find('start');
      this.end = find('end');
      this.status = find('status');
      this.navigation = find('navigation');
      this.prev = find('prev');
      this.next = find('next');
      this.play = find('play');
      this.tour = root.querySelector('#tour-toggle');
      this.inputs = root.querySelector('.path-inputs');
      this.toggle.onclick = () => this.setOpen(this.mode !== 'path', 'path');
      this.tour.onclick = () => this.setOpen(this.mode !== 'tour', 'tour');
      this.start.onchange = this.end.onchange = () => this.trace();
      this.prev.onclick = () => {
        this.pause();
        this.showStep(this.index - 1);
      };
      this.next.onclick = () => {
        this.pause();
        this.showStep(this.index + 1);
      };
      this.play.onclick = () => (this.playing ? this.pause() : this.startPlayback());
      find('evidence').onclick = () => {
        this.pause();
        const { from, to } = this.steps[this.index];
        this.compare(from, to);
      };
      document.addEventListener('visibilitychange', () => {
        if (document.hidden) this.pause();
      });
      this.motion = matchMedia('(prefers-reduced-motion: reduce)');
      this.motion.addEventListener('change', () => {
        if (this.motion.matches) this.pause();
      });
    }

    setCollection(papers, pairs) {
      this.adjacent = new Map(papers.map(p => [p.id, []]));
      for (const pair of pairs) {
        this.adjacent.get(pair.left.id).push({ from: pair.left, to: pair.right, pair });
        this.adjacent.get(pair.right.id).push({ from: pair.right, to: pair.left, pair });
      }
      for (const select of [this.start, this.end]) {
        select.replaceChildren(...papers.map(p => new Option(p.short, p.id)));
      }
      if (papers.length > 1) {
        this.start.value = pairs[0]?.left.id || papers[0].id;
        this.end.value = pairs[0]?.right.id || papers[1].id;
      }
      this.toggle.disabled = papers.length < 2;
      this.tour.disabled = !pairs.length;
      this.stops = pairs.map(pair => ({ from: pair.left, to: pair.right, pair }));
    }

    snapshot() {
      return this.mode ? { mode: this.mode, start: this.start.value, end: this.end.value, index: this.index } : null;
    }

    restore(saved) {
      if (!saved || !['path', 'tour'].includes(saved.mode)) return;
      if ((saved.mode === 'tour' && this.tour.disabled) || (saved.mode === 'path' && this.toggle.disabled)) return;
      if (this.adjacent.has(saved.start)) this.start.value = saved.start;
      if (this.adjacent.has(saved.end)) this.end.value = saved.end;
      this.setOpen(true, saved.mode, false);
      if (this.steps?.length) this.showStep(Math.min(saved.index || 0, this.steps.length - 1));
    }

    setOpen(open, mode = 'path', autoplay = true) {
      if (!open && !this.mode) return;
      this.pause();
      this.mode = open ? mode : null;
      this.panel.hidden = !open;
      this.toggle.setAttribute('aria-expanded', String(this.mode === 'path'));
      this.tour.setAttribute('aria-expanded', String(this.mode === 'tour'));
      this.inputs.hidden = this.mode !== 'path';
      this.play.hidden = this.mode !== 'tour' || this.stops?.length < 2;
      if (this.mode === 'path') {
        this.trace();
      } else if (this.mode === 'tour') {
        this.steps = this.stops;
        this.navigation.hidden = false;
        this.showStep(0);
        if (autoplay && !this.motion.matches && this.steps.length > 1) this.startPlayback();
      } else {
        this.frame(null);
      }
    }

    pause() {
      clearTimeout(this.timer);
      this.playing = false;
      this.play.textContent = '播放';
    }

    startPlayback() {
      if (this.index === this.steps.length - 1) this.showStep(0);
      this.playing = true;
      this.play.textContent = '暂停';
      const advance = () => {
        if (document.hidden || document.querySelector('dialog[open]')) {
          this.pause();
          return;
        }
        this.showStep(this.index + 1);
        if (this.index === this.steps.length - 1) this.pause();
        else this.timer = setTimeout(advance, 5500);
      };
      this.timer = setTimeout(advance, 5500);
    }

    trace() {
      const start = this.start.value;
      const end = this.end.value;
      const queue = [start];
      const previous = new Map([[start, null]]);
      for (let i = 0; i < queue.length && !previous.has(end); i++) {
        for (const step of this.adjacent.get(queue[i]) || []) {
          if (previous.has(step.to.id)) continue;
          previous.set(step.to.id, step);
          queue.push(step.to.id);
        }
      }
      const steps = [];
      for (let cursor = end; previous.get(cursor); ) {
        const step = previous.get(cursor);
        steps.push(step);
        cursor = step.from.id;
      }
      this.steps = steps.reverse();
      this.navigation.hidden = !steps.length;
      if (steps.length) {
        this.showStep(0);
      } else {
        this.status.textContent =
          start === end ? '起点和终点相同，请选择另一篇论文。' : '已收录的论文中，两篇之间尚无共同作者路径。';
        this.frame(null);
      }
    }

    showStep(index) {
      if (!this.steps[index]) return;
      this.index = index;
      const { from, to, pair } = this.steps[index];
      this.status.textContent =
        (this.mode === 'tour' ? '巡览 ' : '路径 ') +
        (index + 1) +
        ' / ' +
        this.steps.length +
        '　' +
        from.short +
        ' ↔ ' +
        to.short +
        ' · ' +
        pair.count +
        ' 位共同作者';
      this.prev.disabled = index === 0;
      this.next.disabled = index === this.steps.length - 1;
      this.frame(pair);
    }
  }

  Atlas.PaperPath = PaperPath;
})();
