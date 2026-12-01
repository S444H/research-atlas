'use strict';

(function (Atlas) {
  const { GalaxyAtlas, Profiles } = Atlas;
  const $ = id => document.getElementById(id);

  const ICONS = {
    network:
      '<path d="m4 15 6-10 9 4-5 11-10-5 15-6M10 5l4 15"/><g fill="currentColor"><circle cx="4" cy="15" r="2"/><circle cx="10" cy="5" r="2"/><circle cx="19" cy="9" r="2"/><circle cx="14" cy="20" r="2"/></g>',
    orbit:
      '<circle cx="6" cy="15" r="2.5"/><circle cx="11" cy="5" r="2.5"/><circle cx="19" cy="15" r="2.5"/><path d="m7.2 12.6 2.6-5.2m3 0 4.6 5.5M8.6 15h7.8"/>',
    library: '<path d="M3 4h4v16H3zm6 0h4v16H9zm6 2 3.6-.8 3.4 14.2-3.8.8z"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    search: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4 4"/>',
    expand: '<path d="M9 4H4v5m11-5h5v5M4 15v5h5m11-5v5h-5"/>',
    paper: '<path d="M5 3h9l5 5v13H5zM14 3v6h5M8.5 13h7m-7 4h5"/>',
    people: '<circle cx="9" cy="8" r="3"/><path d="M3 20v-2a6 6 0 0 1 12 0v2M16 5a3 3 0 0 1 0 6m1 3a5 5 0 0 1 4 5"/>',
    link: '<path d="m9 14 6-6M8 10l-3 3a4 4 0 0 0 6 6l3-3m-4-8 3-3a4 4 0 0 1 6 6l-3 3"/>',
    profile: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="M5.7 16a3.5 3.5 0 0 1 6.6 0M15 9h3m-3 4h3"/>',
    building: '<path d="m3 9 9-6 9 6H3m2 11h14M6 10v7m4-7v7m4-7v7m4-7v7"/>',
    bio: '<path d="M12 6C9 4 6 4 3 5v14c3-1 6-1 9 1 3-2 6-2 9-1V5c-3-1-6-1-9 1zm0 0v14"/>',
    external: '<path d="M14 4h6v6m-9 3 9-9M10 5H5v14h14v-5"/>',
    close: '<path d="m6 6 12 12M18 6 6 18"/>',
    download: '<path d="M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4"/>',
    upload: '<path d="M12 15V3m-5 5 5-5 5 5M4 16v4h16v-4"/>',
    reset: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8m0-5v5h5"/>',
    rings: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.5" fill="currentColor" stroke="none"/>',
    cluster: '<circle cx="7.5" cy="8" r="2.2" fill="currentColor" stroke="none"/><circle cx="16.5" cy="6.5" r="1.8" fill="currentColor" stroke="none"/><circle cx="12.5" cy="14.5" r="2.4" fill="currentColor" stroke="none"/><circle cx="18" cy="16.5" r="1.5" fill="currentColor" stroke="none"/><circle cx="6.5" cy="16.5" r="1.6" fill="currentColor" stroke="none"/>',
    tower: '<path d="M12 3v18"/><ellipse cx="12" cy="6.5" rx="6.5" ry="2.1"/><ellipse cx="12" cy="12" rx="7.5" ry="2.3"/><ellipse cx="12" cy="17.5" rx="6.5" ry="2.1"/>',
    grid: '<path d="M3 8.5Q12 10.5 21 8.5M3 13Q12 19.5 21 13M4.5 17Q12 20.5 19.5 17M8 6.5Q9 13.5 10.2 19M16 6.5Q15 13.5 13.8 19M12 6v14"/>'
  };

  function icons(root = document) {
    root.querySelectorAll('[data-icon]').forEach(el => {
      el.innerHTML = '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true">' + ICONS[el.dataset.icon] + '</svg>';
    });
  }
  function html(tag, cls, content) {
    const el = document.createElement(tag);
    if (cls) el.className = cls;
    if (content !== undefined) el.textContent = content;
    return el;
  }
  function icon(name) {
    const el = html('i');
    el.dataset.icon = name;
    return el;
  }
  function safeLink(label, url) {
    const el = html('a', 'source-link', label);
    el.href = url;
    el.target = '_blank';
    el.rel = 'noopener noreferrer';
    el.append(icon('external'));
    return el;
  }
  function button(label, cls, fn) {
    const el = html('button', cls, label);
    el.type = 'button';
    el.onclick = fn;
    return el;
  }
  function initials(name) {
    const parts = name.trim().split(/\s+/);
    if (parts.length > 1) return (Array.from(parts[0])[0] + Array.from(parts.at(-1))[0]).toUpperCase();
    return Array.from(parts[0] || '').slice(0, 2).join('').toUpperCase();
  }

  function bindDialogBackdrop(dialog, isDirtyFn, onWarnDirty) {
    let downOutside = false;
    const isOutside = e => {
      if (e.target !== dialog) return false;
      const r = dialog.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    dialog.addEventListener('pointerdown', e => {
      downOutside = isOutside(e);
    });
    dialog.addEventListener('click', e => {
      if (!downOutside || !isOutside(e)) {
        downOutside = false;
        return;
      }
      downOutside = false;
      if (isDirtyFn && isDirtyFn()) {
        if (onWarnDirty) onWarnDirty();
        return;
      }
      dialog.close();
    });
  }

  // Reusable dark confirmation dialog
  const confirmDialog = $('confirm-dialog');
  let confirmResolve = null;
  function confirmAction({ title = '确认操作', message, note = '', confirmText = '确认', danger = false }) {
    $('confirm-title').textContent = title;
    $('confirm-message').textContent = message;
    $('confirm-note').textContent = note;
    const ok = $('confirm-ok');
    ok.textContent = confirmText;
    ok.className = 'btn ' + (danger ? 'btn-danger' : 'btn-primary');
    return new Promise(resolve => {
      confirmResolve = resolve;
      confirmDialog.showModal();
      ok.focus();
    });
  }
  function finishConfirm(accepted) {
    if (confirmDialog.open) confirmDialog.close();
    if (confirmResolve) {
      const done = confirmResolve;
      confirmResolve = null;
      done(accepted);
    }
  }
  $('confirm-ok').onclick = () => finishConfirm(true);
  $('confirm-cancel').onclick = () => finishConfirm(false);
  $('confirm-close').onclick = () => finishConfirm(false);
  confirmDialog.addEventListener('cancel', () => finishConfirm(false));
  bindDialogBackdrop(confirmDialog);

  const storageKey = 'research-atlas.additions.v1';
  const palette = [
    ['#398465', '松绿'],
    ['#4e78ab', '雾蓝'],
    ['#a86f41', '赭石'],
    ['#8c649e', '藤紫'],
    ['#ad5f73', '蔷薇'],
    ['#577d85', '青灰']
  ];
  const paletteHex = new Set(palette.map(([c]) => c.toLowerCase()));

  function readExtras() {
    const raw = localStorage.getItem(storageKey);
    return raw ? JSON.parse(raw) : { people: [], papers: [] };
  }
  function validAdditions(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
    if (!Array.isArray(value.people) || !Array.isArray(value.papers)) return false;
    const personIds = new Set(window.ATLAS_SEED.people.map(p => p.id));
    for (const p of value.people) {
      if (!p || typeof p !== 'object' || typeof p.id !== 'string' || !p.id.trim() || typeof p.name !== 'string' || !p.name.trim()) {
        return false;
      }
      if (p.latin != null && typeof p.latin !== 'string') return false;
      if (p.bio != null && typeof p.bio !== 'string') return false;
      if (p.affiliations != null && (!Array.isArray(p.affiliations) || !p.affiliations.every(v => typeof v === 'string'))) return false;
      if (p.links != null && !Profiles.validLinks(p.links)) return false;
      personIds.add(p.id);
    }
    for (const paper of value.papers) {
      if (!paper || typeof paper !== 'object') return false;
      if (typeof paper.id !== 'string' || !paper.id.trim()) return false;
      if (typeof paper.title !== 'string' || !paper.title.trim()) return false;
      if (typeof paper.short !== 'string' || !paper.short.trim()) return false;
      if (typeof paper.year !== 'number' || !Number.isInteger(paper.year) || paper.year < 1000 || paper.year > 9999) return false;
      if (paper.url && !Profiles.isWebAddress(paper.url)) return false;
      if (paper.project && !Profiles.isWebAddress(paper.project)) return false;
      if (paper.original != null && typeof paper.original !== 'string') return false;
      if (paper.venue != null && typeof paper.venue !== 'string') return false;
      if (typeof paper.color !== 'string' || !/^#[0-9a-f]{6}$/i.test(paper.color)) return false;
      if (!Array.isArray(paper.members) || !paper.members.length) return false;
      for (const m of paper.members) {
        if (!m || typeof m.id !== 'string' || !personIds.has(m.id) || typeof m.role !== 'string' || !m.role.trim()) return false;
      }
    }
    return true;
  }

  let extra = { people: [], papers: [] };
  let loadTrouble = false;
  try {
    const parsed = readExtras();
    if (!validAdditions(parsed)) throw Error();
    extra = parsed;
  } catch {
    extra = { people: [], papers: [] };
    loadTrouble = true;
  }

  let people = [];
  let papers = [];
  let byId = new Map();
  let selected = null;
  let filter = 'all';
  let searchIndex = [];
  const papersByAuthor = new Map();
  const overlapCounts = new Map();

  const norm = s => s.normalize('NFKC').trim().replace(/[’‘]/g, "'").replace(/\s+/g, ' ').toLowerCase();
  const searchWords = s => norm(s).normalize('NFD').replace(/\p{M}/gu, '').match(/[\p{L}\p{N}]+/gu) || [];
  const searchKey = s => searchWords(s).join('');

  function samePaper(candidate, paper) {
    const titles = [paper.title, paper.original].filter(Boolean).map(norm);
    const cleanUrl = url => {
      const baseUrl = url.replace(/[?#].*$/, '').replace(/\/+$/, '');
      const record = baseUrl.match(/^https?:\/\/(?:www\.)?arxiv\.org\/(?:abs|html|pdf)\/(\d{4}\.\d{4,5})(?:v\d+)?(?:\.pdf)?$/i);
      return record ? 'arxiv:' + record[1] : baseUrl;
    };
    return (
      titles.includes(norm(candidate.title)) ||
      Boolean(candidate.url && [paper.url, paper.project].some(url => url && cleanUrl(url) === cleanUrl(candidate.url)))
    );
  }

  function combine() {
    const seedPeopleIds = new Set(window.ATLAS_SEED.people.map(p => p.id));
    const aliases = new Map();
    const rawPeople = [...window.ATLAS_SEED.people];
    for (const local of extra.people) {
      const match = window.ATLAS_SEED.people.find(p => [p.name, p.latin].some(name => name && norm(name) === norm(local.name)));
      if (match) aliases.set(local.id, match.id);
      else rawPeople.push(local);
    }

    const rawPapers = [
      ...window.ATLAS_SEED.papers.map(p => ({ ...p, isLocal: false })),
      ...extra.papers
        .filter(paper => !window.ATLAS_SEED.papers.some(seed => samePaper(paper, seed)))
        .map(paper => {
          const members = new Map();
          for (const member of paper.members) {
            const id = aliases.get(member.id) || member.id;
            if (!members.has(id)) members.set(id, { ...member, id });
          }
          return { ...paper, isLocal: true, members: [...members.values()] };
        })
    ];

    const used = new Set(rawPapers.flatMap(p => p.members.map(m => m.id)));
    people = rawPeople
      .filter(p => used.has(p.id))
      .map(record => Profiles.loadProfile(record, seedPeopleIds.has(record.id), initials));
    byId = new Map(people.map(p => [p.id, p]));

    papers = rawPapers.map(p => ({
      ...p,
      members: p.members.map(m => ({
        ...m,
        affiliations: m.affiliations || byId.get(m.id)?.affiliations || []
      }))
    }));

    papersByAuthor.clear();
    overlapCounts.clear();
    for (const paper of papers) {
      const counts = new Map();
      overlapCounts.set(paper, counts);
      for (const { id } of paper.members) {
        const previous = papersByAuthor.get(id) || [];
        for (const peer of previous) {
          const count = (counts.get(peer) || 0) + 1;
          counts.set(peer, count);
          overlapCounts.get(peer).set(paper, count);
        }
        previous.push(paper);
        papersByAuthor.set(id, previous);
      }
    }

    searchIndex = [
      ...papers.map(p => ({ paper: p, fields: [p.short, p.title, p.original] })),
      ...people.map(p => ({ person: p, fields: [p.name, p.latin, p.bylineName, p.initials] }))
    ].map(entry => ({ ...entry, fields: entry.fields.filter(Boolean).map(searchKey) }));
  }
  combine();

  const activePapers = () => (filter === 'all' ? papers : papers.filter(p => p.id === filter));
  const forPerson = id => papersByAuthor.get(id) || [];
  function firstAuthors(paper) {
    if (paper.bylineOrder === 'alphabetical') return [];
    return paper.members.filter(
      (m, i) => i === 0 || m.role.split('·').some(role => ['共同第一作者', '第一作者'].includes(role.trim()))
    );
  }
  const affiliationsFor = (person, paper) => paper?.members.find(m => m.id === person.id)?.affiliations || [];

  const galaxy = new GalaxyAtlas(
    $('galaxy'),
    id => {
      if (filter === 'all') viewPaper(id);
      else pick(id);
    },
    showComparison,
    showRolePapers,
    (left, right) => sharedByline(left, right).map(author => author.person.name)
  );

  function syncGalaxySelection() {
    const links = selected ? selectedRoleLinks() : [];
    galaxy.select(selected, links);
    const actions = $('galaxy-actions');
    actions.replaceChildren();
    for (const link of links) {
      const label = link.label + ' · ' + byId.get(link.peer).name;
      actions.append(button(label, '', () => showRolePapers(link)));
    }
    if (selected) actions.append(button('查看档案', '', focusArchive));
  }

  const symmetricRoles = [
    ['共同第一作者', '共同第一作者'],
    ['通讯作者', '共同通讯作者'],
    ['共同指导', '共同指导']
  ];
  function selectedRoleLinks() {
    const links = new Map();
    for (const paper of activePapers()) {
      const member = paper.members.find(m => m.id === selected);
      if (!member) continue;
      for (const [role, displayLabel] of symmetricRoles) {
        const hasRole = m => m.role.split('·').some(part => part.trim() === role);
        if (!hasRole(member)) continue;
        for (const peer of paper.members.filter(m => m.id !== selected && hasRole(m))) {
          const linkKey = JSON.stringify([role, peer.id]);
          if (!links.has(linkKey)) links.set(linkKey, { peer: peer.id, label: displayLabel, papers: [] });
          links.get(linkKey).papers.push(paper);
        }
      }
    }
    return [...links.values()];
  }

  function showRolePapers(link) {
    $('relation-title').textContent = link.label;
    $('relation-authors').textContent = [selected, link.peer].map(id => byId.get(id).name).join(' 与 ');
    $('relation-papers').replaceChildren(
      ...link.papers.map(paper => {
        const row = html('li');
        row.append(html('strong', '', paper.title));
        const url = paper.roleSource || paper.url;
        if (url) row.append(safeLink('查看作者署名', url));
        return row;
      })
    );
    icons($('relation-papers'));
    $('relation-dialog').showModal();
  }
  $('relation-close').onclick = () => $('relation-dialog').close();
  bindDialogBackdrop($('relation-dialog'));

  const directoryScrollPositions = new Map();
  function authorDirectory(ids) {
    const list = html('div', 'author-picker');
    list.tabIndex = 0;
    list.setAttribute('role', 'region');
    list.setAttribute('aria-label', '作者列表');
    const scope = filter;
    const current = papers.find(p => p.id === scope);
    const leads = new Map(current ? firstAuthors(current).map(member => [member.id, member]) : []);
    for (const id of ids) {
      const person = byId.get(id);
      const work = forPerson(id);
      const paper = current || work[0];
      const row = button('', 'author-row', () => locatePerson(id, true));
      const avatar = html('span', 'avatar directory-avatar', person.initials);
      avatar.style.setProperty('--person-color', work[0].color);
      const info = html('span', 'directory-info');
      info.append(html('strong', '', person.name), html('small', '', affiliationsFor(person, paper)[0] || paper.short));
      const lead = leads.get(id);
      if (lead) info.firstChild.append(html('span', 'directory-lead', lead.role.includes('共同第一作者') ? '共同一作' : '第一作者'));
      const dots = html('span', 'paper-dots');
      for (const p of work) {
        const dot = html('span', 'swatch');
        dot.style.background = p.color;
        dot.title = p.short;
        dots.append(dot);
      }
      row.append(avatar, info, dots);
      list.append(row);
    }
    list.onscroll = () => {
      if (list.isConnected && list.clientHeight) directoryScrollPositions.set(scope, list.scrollTop);
    };
    const saved = directoryScrollPositions.get(scope);
    if (saved) requestAnimationFrame(() => (list.scrollTop = saved));
    return list;
  }

  function sharedPairs(paper) {
    const pairs = [];
    const seen = new Set();
    for (const left of paper ? [paper] : papers) {
      seen.add(left);
      for (const [right, count] of overlapCounts.get(left)) {
        if (!seen.has(right)) pairs.push({ left, right, count });
      }
    }
    return pairs.sort((a, b) => b.count - a.count);
  }

  function comparePairs(paper) {
    const pairs = sharedPairs(paper);
    const list = html('div', 'pair-list');
    if (!pairs.length) {
      list.append(html('p', 'empty-pairs', '已收录论文中还没有共同作者。'));
      return list;
    }
    let shown = 0;
    function appendPage() {
      const start = shown;
      for (const { left, right, count } of pairs.slice(start, start + 8)) {
        const row = button('', 'pair-row', () => showComparison(left, right));
        row.setAttribute('aria-label', left.short + ' 与 ' + right.short + '，' + count + ' 位共同作者，查看署名对比');
        const names = html('span', 'pair-names');
        for (const p of paper ? [right] : [left, right]) {
          const name = html('span', 'pair-name', p.short);
          name.style.setProperty('--paper-color', p.color);
          names.append(name);
        }
        row.append(names, html('span', 'pair-count', count + ' 位共同作者'));
        list.append(row);
        shown++;
      }
      if (shown < pairs.length) {
        const next = shown;
        const more = button('显示更多对比', 'more-papers', () => {
          more.remove();
          appendPage();
          list.children[next]?.focus();
        });
        list.append(more);
      }
    }
    appendPage();
    return list;
  }

  function sharedByline(left, right) {
    const other = new Map(right.members.map(m => [m.id, m]));
    return left.members
      .filter(m => other.has(m.id))
      .map(m => ({
        person: byId.get(m.id),
        leftRole: m.role,
        rightRole: other.get(m.id).role
      }));
  }

  function showComparison(left, right) {
    const shared = sharedByline(left, right);
    const table = html('table', 'comparison');
    const head = table.createTHead().insertRow();
    const first = html('th', '', '共同作者 · ' + shared.length);
    first.scope = 'col';
    head.append(first);
    for (const paper of [left, right]) {
      const th = html('th');
      const name = html('span', 'pair-name', paper.short);
      th.scope = 'col';
      name.style.setProperty('--paper-color', paper.color);
      th.append(name);
      if (paper.roleSource || paper.url) th.append(safeLink('署名来源', paper.roleSource || paper.url));
      head.append(th);
    }
    const body = table.createTBody();
    for (const { person: p, leftRole, rightRole } of shared) {
      const row = body.insertRow();
      const name = html('th', '', p.name);
      name.scope = 'row';
      row.append(name);
      for (const [paper, role] of [
        [left, leftRole],
        [right, rightRole]
      ]) {
        const open = button(role, 'compare-role', () => {
          $('compare-dialog').close();
          viewPaper(paper.id, p.id);
          focusArchive();
        });
        open.title = '查看' + p.name + '在 ' + paper.short + ' 的档案';
        open.setAttribute('aria-label', open.title + '，' + role);
        row.insertCell().append(open);
      }
    }
    $('compare-body').replaceChildren(table);
    icons(table);
    $('compare-dialog').showModal();
  }
  $('compare-close').onclick = () => $('compare-dialog').close();
  bindDialogBackdrop($('compare-dialog'));

  let overviewDirectoryOpen = matchMedia('(min-width:801px)').matches;
  function renderProfile() {
    const p = byId.get(selected);
    const panel = $('profile');
    panel.replaceChildren();
    if (filter === 'all') {
      panel.append(html('h2', 'profile-heading', '跨论文对比'), comparePairs());
      const directory = html('details', 'overview-directory');
      directory.append(html('summary', '', '研究者目录 · ' + people.length));
      directory.open = overviewDirectoryOpen;
      directory.ontoggle = () => {
        overviewDirectoryOpen = directory.open;
        if (directory.open && directory.children.length === 1) directory.append(authorDirectory(people.map(person => person.id)));
      };
      if (directory.open) directory.append(authorDirectory(people.map(person => person.id)));
      panel.append(directory);
      return;
    }
    const title = html('h2', 'profile-heading', p ? '研究者档案' : '研究者目录');
    title.tabIndex = -1;
    panel.append(title);
    if (!p) {
      const ids = activePapers()[0].members.map(m => m.id);
      title.append(html('span', 'badge directory-count', ids.length));
      panel.append(authorDirectory(ids));
      return;
    }
    const actions = html('span', 'profile-actions');
    const edit = button('编辑档案', 'edit-profile', () => Profiles.openEditor(p));
    edit.id = 'edit-profile';
    const clear = button('', 'icon-button', () => pick(null));
    clear.setAttribute('aria-label', '取消选择，返回研究者目录');
    clear.title = '返回研究者目录';
    clear.append(icon('close'));
    actions.append(edit, clear);
    title.append(actions);

    const associated = forPerson(selected);
    const shown = associated.find(x => x.id === filter);
    const ident = html('div', 'identity');
    const nameInfo = html('div');
    nameInfo.append(html('h3', p.name === p.latin ? 'latin' : '', p.name));
    const nameDetail = p.latin && p.latin !== p.name ? p.latin : '';
    if (nameDetail) nameInfo.append(html('div', 'alt', nameDetail));
    const role = shown.members.find(m => m.id === selected).role;
    nameInfo.append(html('span', 'badge role-tag', (associated.length > 1 ? shown.short + ' · ' : '') + role));
    ident.append(html('div', 'avatar', p.initials), nameInfo);
    panel.append(ident);

    function block(label, symbol) {
      const b = html('section', 'profile-block');
      const head = html('h3');
      head.append(icon(symbol), label);
      b.append(head);
      panel.append(b);
      return b;
    }

    const evidence = block('姓名核验', 'profile');
    if (p.localChineseEntry) {
      evidence.append(html('p', '', '本地录入 · 暂未附核验来源'));
    } else {
      const status =
        p.nameStatus === 'verified'
          ? '中文名已核实'
          : p.nameStatus === 'international'
            ? '外文原名署名'
            : '中文名待核实';
      evidence.append(html('p', '', status + (p.nameStatus === 'pending' && p.chineseName ? ' · 候选名 ' + p.chineseName : '')));
    }
    const localName = p.nameReviewOrigin === 'local';
    if (p.nameCheckedAt) evidence.append(html('small', 'review-date', (localName ? '本地记录' : '图谱复核') + ' · ' + p.nameCheckedAt));
    const refs = html('div', 'profile-sources');
    const byline = '论文署名 · ' + p.bylineName;
    refs.append(shown.url ? safeLink(byline, shown.url) : html('span', '', byline));
    for (const [label, url] of p.nameSources) refs.append(safeLink(label, url));
    evidence.append(refs);
    if (localName && p.catalogNameReview) {
      const original = html('details', 'catalog-review');
      const audit = p.catalogNameReview;
      const origLabel = audit.chineseName || (audit.status === 'international' ? '外文原名署名' : '中文名待核实');
      original.append(html('summary', '', '图谱原始核验'), html('p', '', origLabel + ' · ' + audit.date));
      audit.sources.forEach(([label, url]) => original.append(safeLink(label, url)));
      evidence.append(original);
    }

    for (const [label, values] of [
      ['个人机构', p.affiliations],
      [shown.short + ' 署名机构', affiliationsFor(p, shown)]
    ]) {
      if (values.length) {
        const b = block(label, 'building');
        const ul = html('ul', 'affils');
        values.forEach(s => ul.append(html('li', '', s)));
        b.append(ul);
      }
    }
    if (p.bio) {
      const b = block('研究简介', 'bio');
      b.append(html('p', '', p.bio));
    }
    if (p.links.length) {
      const b = block('主页与资料', 'link');
      const links = html('div', 'profile-sources');
      p.links.forEach(([label, url]) => links.append(safeLink(label, url)));
      b.append(links);
    }
    const b = block('关联论文 · ' + associated.length, 'paper');
    b.classList.add('profile-papers');
    associated.forEach(pp => {
      const item = button('', 'publication-chip', () => viewPaper(pp.id, selected));
      const dot = html('span', 'swatch');
      dot.style.background = pp.color;
      item.append(dot, html('b', '', pp.short), html('small', '', pp.year + ' · ' + pp.members.find(m => m.id === selected).role));
      b.append(item);
    });
    icons(panel);
  }

  function focusPerson(id) {
    galaxy.layer.querySelector('[data-person="' + CSS.escape(id) + '"]')?.focus({ preventScroll: true });
  }
  function pick(id, focus = false) {
    history.replaceState({ person: id }, '', location.href);
    selected = id;
    renderProfile();
    if (galaxy.active) syncGalaxySelection();
    if (focus && id) focusPerson(id);
  }
  function locatePerson(id, focus = false) {
    if (filter === 'all' || !forPerson(id).some(p => p.id === filter)) {
      const [paper] = forPerson(id);
      if (paper) viewPaper(paper.id, id);
    } else {
      pick(id, focus);
    }
  }
  function rememberExploration() {
    const path = galaxy.active ? galaxy.path.snapshot() : null;
    const exploration = path ? { path } : null;
    history.replaceState({ ...history.state, exploration }, '', location.href);
    return exploration;
  }
  function viewPaper(id, person) {
    const hash = id === 'all' ? '#graph' : '#paper/' + encodeURIComponent(id);
    const state = { person: person || null };
    const exploration = rememberExploration();
    if (location.hash !== hash || exploration) history.pushState(state, '', hash);
    else history.replaceState(state, '', hash);
    restoreRoute();
    if (selected) focusPerson(selected);
    else $('map-heading').focus({ preventScroll: true });
    const card = document.querySelector('.map-card');
    if (card.getBoundingClientRect().top < 0 || card.getBoundingClientRect().top >= innerHeight) card.scrollIntoView({ block: 'start' });
  }

  async function deleteLocalPaper(paperId) {
    const target = extra.papers.find(p => p.id === paperId);
    if (!target) return false;
    const accepted = await confirmAction({
      title: '删除本地论文',
      message: '确定要从当前浏览器中删除「' + target.short + '」吗？仅被该论文引用的本地新建作者也会一并清理。',
      note: '仅影响当前浏览器本地数据',
      confirmText: '确认删除',
      danger: true
    });
    if (!accepted) return false;
    try {
      if (loadTrouble) {
        notify('已有本地数据无法读取，请检查浏览器存储');
        return false;
      }
      const latest = readExtras();
      if (JSON.stringify(latest) !== JSON.stringify(extra)) {
        notify('数据已在另一窗口更新，请刷新后重试');
        return false;
      }
      const nextPapers = extra.papers.filter(p => p.id !== paperId);
      const nextPeople = pruneUnusedLocalPeople(extra.people, nextPapers);
      const update = { people: nextPeople, papers: nextPapers };
      if (update.papers.length || update.people.length) localStorage.setItem(storageKey, JSON.stringify(update));
      else localStorage.removeItem(storageKey);
      extra = update;
      const wasViewingDeleted = filter === paperId;
      if (dialog.open) dialog.close();
      combine();
      if (wasViewingDeleted) viewPaper('all');
      else renderAll();
      notify('已删除 ' + target.short);
      return true;
    } catch {
      notify('删除失败，请检查浏览器本地存储权限');
      return false;
    }
  }

  function paperRow(p, library) {
    const row = html('article', 'card paper-row');
    const book = html('div', 'book-art');
    row.style.setProperty('--paper-color', p.color);
    book.setAttribute('aria-hidden', 'true');
    book.append(html('b', p.short.length > 5 ? 'long-title' : '', p.short));
    const body = html('div', 'paper-main');
    body.append(html('h3', '', p.title));
    if (p.original) body.append(html('p', 'original', p.original));
    const meta = html('div', 'paper-meta');
    [p.year, p.venue, p.members.length + ' 位作者'].filter(Boolean).forEach(s => meta.append(html('span', '', s)));
    if (p.isLocal) meta.append(html('span', 'local-tag', '本地'));
    body.append(meta);
    const actions = html('div', 'paper-actions');
    if (library) actions.append(button('在图谱中查看', 'btn btn-outline-secondary btn-sm', () => viewPaper(p.id)));
    if (p.isLocal) {
      actions.append(button('编辑', library ? 'btn btn-outline-secondary btn-sm paper-manage' : 'subtle', () => openForm(p)));
      if (library) actions.append(button('删除', 'btn btn-danger-outline btn-sm paper-manage', () => deleteLocalPaper(p.id)));
    }
    if (p.project) actions.append(safeLink('项目主页', p.project));
    if (p.url) actions.append(safeLink('论文原文', p.url));
    else if (!library && !p.isLocal) actions.append(button('查看作者', 'subtle', () => viewPaper(p.id)));
    row.append(book, body, actions);
    return row;
  }

  let renderedHash;
  function restoreRoute() {
    renderedHash = location.hash;
    for (const dlg of [$('compare-dialog'), $('relation-dialog'), $('paper-dialog')]) {
      if (dlg?.open) dlg.close();
    }
    Profiles.closeDialog();
    const paper = papers.find(p => location.hash === '#paper/' + encodeURIComponent(p.id));
    filter = paper?.id || 'all';
    selected = paper?.members.some(m => m.id === history.state?.person) ? history.state.person : null;
    renderAll();
    if (!paper && galaxy.active) galaxy.path.restore(history.state?.exploration?.path);
  }
  function route() {
    const lib = location.hash === '#library';
    $('library-view').hidden = !lib;
    $('graph-view').hidden = lib;
    $('page-title').textContent = lib ? '论文库' : '学术关系图谱';
    $('page-description').textContent = lib ? '按论文查看收录的研究者与合作关系。' : '以论文为线索，探索研究者之间的合作关系。';
    for (const [id, on] of [
      ['nav-library', lib],
      ['nav-graph', !lib]
    ]) {
      if (on) $(id).setAttribute('aria-current', 'page');
      else $(id).removeAttribute('aria-current');
    }
    if (lib) setExpanded(false);
  }

  function hasLocalChanges() {
    return extra.papers.length > 0 || extra.people.length > 0 || Profiles.countOverrides() > 0;
  }

  function renderAll() {
    const overview = filter === 'all';
    const current = activePapers();
    const paper = overview ? null : current[0];
    const graph = location.hash !== '#library';
    const showGalaxy = graph && Boolean(galaxy.ctx);
    if (graph && paper?.color) {
      document.documentElement.style.setProperty('--ambient-color', 'color-mix(in srgb, ' + paper.color + ' 36%, #0f1e36)');
    } else {
      document.documentElement.style.removeProperty('--ambient-color');
    }
    $('galaxy').hidden = !showGalaxy;
    $('sky-unavailable').hidden = !graph || showGalaxy;
    $('back-overview').hidden = overview;
    $('map-heading').textContent = overview ? '具身智能银河系' : paper.short + ' 恒星系统';
    const peers = $('paper-peers');
    peers.replaceChildren();
    peers.hidden = overview || !overlapCounts.get(paper)?.size;
    if (!peers.hidden) peers.append(html('h3', '', '跨论文对比'), comparePairs(paper));
    document.querySelector('.related').hidden = overview;
    const counts = [
      [papers.length, '篇论文', 'paper'],
      [people.length, '位研究者', 'people']
    ];
    $('metrics').replaceChildren(
      ...counts.map(([v, label, symbol]) => {
        const el = html('div', 'metric');
        el.append(icon(symbol), html('b', '', v), html('span', '', label));
        return el;
      })
    );
    $('paper-count').textContent = current.length;
    $('library-count').textContent = papers.length;
    $('reset-local').hidden = !hasLocalChanges();
    $('paper-list').replaceChildren(...(paper ? [paperRow(paper, false)] : []));
    if (location.hash === '#library') $('library-list').replaceChildren(...papers.slice().reverse().map(p => paperRow(p, true)));
    else renderProfile();
    icons();
    route();
    if (showGalaxy) {
      galaxy.setScene(papers, paper, byId, firstAuthors, sharedPairs);
      const legend = $('galaxy-legend');
      if (overview) {
        legend.textContent = papers.length + ' 个恒星系统' + (galaxy.pairs.length ? ' · 触碰连线查看共同作者' : '');
      } else {
        const leads = firstAuthors(paper).length;
        if (leads === 0) {
          legend.textContent = '团队字母序署名 · ' + paper.members.length + ' 颗作者行星';
        } else {
          const stars = leads > 1 ? leads + ' 位共同一作（金色恒星）' : leads + ' 颗一作恒星';
          legend.textContent = stars + ' · ' + (paper.members.length - leads) + ' 颗作者行星';
        }
      }
      syncGalaxySelection();
    }
    galaxy.setActive(showGalaxy);
  }

  function setExpanded(on) {
    document.querySelector('.map-card').classList.toggle('expanded', on);
    document.body.style.overflow = on ? 'hidden' : '';
    const label = on ? '收起图谱' : '展开图谱';
    $('expand').title = label;
    $('expand').setAttribute('aria-label', label);
    $('expand').setAttribute('aria-pressed', String(on));
  }
  $('expand').onclick = () => setExpanded(!document.querySelector('.map-card').classList.contains('expanded'));

  function focusArchive() {
    setExpanded(false);
    const panel = $('profile');
    const heading = panel.querySelector('h2');
    const identity = panel.querySelector('.identity') || heading;
    if (heading.getBoundingClientRect().top < 0 || identity.getBoundingClientRect().bottom > innerHeight) {
      panel.scrollIntoView({ block: 'start' });
    }
    heading.focus({ preventScroll: true });
  }
  $('back-overview').onclick = () => viewPaper('all');

  // Search
  const search = $('search');
  const results = $('search-results');
  function showResults() {
    results.replaceChildren();
    results.hidden = false;
    const words = searchWords(search.value);
    const needle = words.join('');
    if (!needle) {
      results.append(html('p', '', '输入论文名、作者姓名或拼音。'));
      return;
    }
    const matches = [];
    for (const { fields, paper, person } of searchIndex) {
      const rank = fields.includes(needle)
        ? 0
        : fields.some(s => s.startsWith(needle))
          ? 1
          : fields.some(s => s.includes(needle))
            ? 2
            : 3;
      if (rank === 3 && !words.every(word => fields.some(s => s.includes(word)))) continue;
      if (paper) matches.push({ rank, paper });
      else for (const work of forPerson(person.id)) matches.push({ rank, paper: work, person });
    }
    matches.sort((a, b) => a.rank - b.rank || Number(b.paper.id === filter) - Number(a.paper.id === filter));
    if (!matches.length) {
      results.append(html('p', '', '没有找到论文或研究者。'));
      return;
    }
    let shown = 0;
    function appendPage() {
      for (const { paper, person } of matches.slice(shown, shown + 12)) {
        const row = button('', 'search-result', () => {
          results.hidden = true;
          search.value = '';
          viewPaper(paper.id, person?.id);
          if (person) focusArchive();
        });
        const role = person ? paper.members.find(m => m.id === person.id).role : '';
        row.append(
          html('strong', '', person ? person.name : paper.short),
          html('small', '', person ? paper.short + ' · ' + role : '论文 · ' + paper.members.length + ' 位作者')
        );
        row.style.setProperty('--result-color', paper.color);
        results.append(row);
        shown++;
      }
      if (shown < matches.length) {
        const next = shown;
        const more = button('更多结果（' + (matches.length - shown) + '）', 'search-more', () => {
          more.remove();
          appendPage();
          results.children[next]?.focus();
        });
        results.append(more);
      }
    }
    appendPage();
  }
  search.addEventListener('input', showResults);
  search.addEventListener('focus', showResults);
  search.closest('.search-wrap').addEventListener('keydown', e => {
    if (e.isComposing) return;
    if (e.key === 'Escape' && !results.hidden) {
      e.preventDefault();
      search.focus();
      results.hidden = true;
      return;
    }
    if (e.target === search && e.key === 'Enter') {
      e.preventDefault();
      if (results.hidden) showResults();
      else results.querySelector('.search-result')?.click();
      return;
    }
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key) || (e.target === search && ['Home', 'End'].includes(e.key))) return;
    e.preventDefault();
    if (results.hidden) showResults();
    const choices = [...results.querySelectorAll('button')];
    const at = choices.indexOf(e.target);
    if (!choices.length) return;
    if (e.key === 'Home') choices[0].focus();
    else if (e.key === 'End') choices.at(-1).focus();
    else if (e.key === 'ArrowUp' && at === 0) search.focus();
    else if (e.key === 'ArrowUp') choices[at < 0 ? choices.length - 1 : at - 1].focus();
    else choices[Math.min(choices.length - 1, at + 1)].focus();
  });
  document.addEventListener('focusin', e => {
    if (!e.target.closest('.search-wrap')) results.hidden = true;
  });
  document.addEventListener('pointerdown', e => {
    if (!e.target.closest('.search-wrap')) results.hidden = true;
  });
  document.addEventListener('keydown', e => {
    if (e.defaultPrevented || document.querySelector('dialog[open]')) return;
    if (e.key === '/' && !$('paper-dialog').open && !$('graph-view').hidden && !e.target.matches('input,textarea,select')) {
      e.preventDefault();
      search.focus();
    }
    if (e.key === 'Escape' && !$('paper-dialog').open) {
      if (!results.hidden) {
        search.blur();
        results.hidden = true;
      } else {
        setExpanded(false);
      }
    }
  });

  // Add / Edit / Delete local paper dialog
  const form = $('paper-form');
  const dialog = $('paper-dialog');
  let editingPaperId = null;
  let initialPaperSnapshot = '';

  function formAuthors() {
    const unique = new Map();
    for (const line of form.elements.authors.value.split(/\r?\n/)) {
      const name = line.trim();
      if (!name) continue;
      const k = norm(name);
      const person = people.find(p => [p.name, p.latin, p.bylineName].some(n => n && norm(n) === k));
      const identity = person ? 'id:' + person.id : 'name:' + k;
      if (!unique.has(identity)) unique.set(identity, { identity, person, name });
    }
    return [...unique.values()];
  }

  function readRoleSelections() {
    const state = { first: new Set(), corresponding: new Set(), coadvisor: new Set() };
    for (const input of $('role-options').querySelectorAll('input[data-role]:checked')) {
      if (!input.disabled) state[input.dataset.role].add(input.value);
    }
    return state;
  }

  function renderAuthorRoles(presetState = null) {
    const choices = $('role-options');
    const state = presetState || readRoleSelections();
    const authors = formAuthors();
    if (!authors.length) {
      choices.replaceChildren();
      $('roles-field').hidden = true;
      return;
    }
    const header = html('div', 'role-row role-head');
    header.append(html('span', '', '作者'), html('span', '', '一作'), html('span', '', '通讯'), html('span', '', '共同指导'));
    const rows = authors.map(({ identity, person, name }, i) => {
      const display = (person?.name || name) + (i === 0 ? '（首位）' : '');
      const row = html('div', 'role-row');
      const authorName = html('span', 'role-author', display);
      authorName.title = display;
      row.append(authorName);
      const specs = [
        ['first', i === 0 ? '第一作者' : '共同第一作者', i === 0 || state.first.has(identity), i === 0],
        ['corresponding', '通讯作者', state.corresponding.has(identity), false],
        ['coadvisor', '共同指导', state.coadvisor.has(identity), false]
      ];
      for (const [roleKey, ariaRole, checked, disabled] of specs) {
        const label = html('label', 'role-check');
        const input = html('input');
        input.type = 'checkbox';
        input.value = identity;
        input.dataset.role = roleKey;
        input.checked = checked;
        input.disabled = disabled;
        input.setAttribute('aria-label', (person?.name || name) + ' · ' + ariaRole);
        label.append(input);
        row.append(label);
      }
      return row;
    });
    choices.replaceChildren(header, ...rows);
    $('roles-field').hidden = false;
  }
  form.elements.authors.addEventListener('input', () => renderAuthorRoles());

  function paperFormSnapshot() {
    const roles = readRoleSelections();
    return JSON.stringify({
      title: form.elements.title.value.trim(),
      original: form.elements.original.value.trim(),
      short: form.elements.short.value.trim(),
      venue: form.elements.venue.value.trim(),
      year: form.elements.year.value.trim(),
      url: form.elements.url.value.trim(),
      project: form.elements.project.value.trim(),
      authors: form.elements.authors.value.trim(),
      color: form.querySelector('input[name="color"]:checked')?.value || '',
      first: [...roles.first].sort(),
      corresponding: [...roles.corresponding].sort(),
      coadvisor: [...roles.coadvisor].sort()
    });
  }

  function openForm(paperToEdit = null) {
    editingPaperId = paperToEdit ? paperToEdit.id : null;
    form.reset();
    $('dialog-title').textContent = editingPaperId ? '编辑本地论文' : '添加论文';
    $('paper-submit').textContent = editingPaperId ? '保存修改' : '加入图谱';
    $('delete-paper').hidden = !editingPaperId;
    $('form-error').textContent = '';

    $('existing').replaceChildren(
      ...people.map(p =>
        button('+ ' + p.name, '', () => {
          const t = form.elements.authors;
          const lines = t.value.split(/\r?\n/).map(norm);
          if (!lines.includes(norm(p.name))) {
            t.value = [t.value.trim(), p.name].filter(Boolean).join('\n');
            renderAuthorRoles();
          }
          t.focus();
        })
      )
    );

    const activeColor = paperToEdit?.color?.toLowerCase();
    const defaultIndex = papers.length % palette.length;
    $('colors').replaceChildren(
      ...palette.map(([color, title], i) => {
        const label = html('label', 'color-option');
        const input = html('input');
        const sw = html('span');
        input.type = 'radio';
        input.name = 'color';
        input.value = color;
        input.checked = activeColor ? color.toLowerCase() === activeColor : i === defaultIndex;
        input.setAttribute('aria-label', title);
        sw.style.background = color;
        label.title = title;
        label.append(input, sw);
        return label;
      })
    );
    if (activeColor && !paletteHex.has(activeColor)) {
      form.querySelector('input[name="color"]').checked = true;
    }

    if (paperToEdit) {
      form.elements.title.value = paperToEdit.title || '';
      form.elements.original.value = paperToEdit.original || '';
      form.elements.short.value = paperToEdit.short || '';
      form.elements.venue.value = paperToEdit.venue || '';
      form.elements.year.value = paperToEdit.year || new Date().getFullYear();
      form.elements.url.value = paperToEdit.url || '';
      form.elements.project.value = paperToEdit.project || '';
      form.elements.authors.value = paperToEdit.members.map(m => byId.get(m.id)?.name || m.id).join('\n');

      const presetState = { first: new Set(), corresponding: new Set(), coadvisor: new Set() };
      paperToEdit.members.forEach((m, i) => {
        const identity = 'id:' + m.id;
        const parts = m.role.split('·').map(s => s.trim());
        if (i > 0 && parts.some(r => r === '共同第一作者' || r === '第一作者')) presetState.first.add(identity);
        if (parts.includes('通讯作者')) presetState.corresponding.add(identity);
        if (parts.includes('共同指导')) presetState.coadvisor.add(identity);
      });
      renderAuthorRoles(presetState);
    } else {
      form.elements.year.value = new Date().getFullYear();
      renderAuthorRoles();
    }

    initialPaperSnapshot = paperFormSnapshot();
    dialog.showModal();
    form.elements.title.focus();
  }

  $('open-add').onclick = () => openForm(null);
  document.querySelectorAll('[data-close]').forEach(b => (b.onclick = () => dialog.close()));
  bindDialogBackdrop(
    dialog,
    () => paperFormSnapshot() !== initialPaperSnapshot,
    () => {
      $('form-error').textContent = '表单有未保存的修改，请点击「取消」放弃或「保存」提交。';
      $('form-error').scrollIntoView({ block: 'nearest' });
    }
  );

  function pruneUnusedLocalPeople(localPeople, localPapers) {
    const referenced = new Set(localPapers.flatMap(p => p.members.map(m => m.id)));
    const kept = [];
    for (const p of localPeople) {
      if (referenced.has(p.id)) kept.push(p);
      else Profiles.removeOverride(p.id);
    }
    return kept;
  }

  function idFor(prefix) {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return prefix + '-' + crypto.randomUUID();
    return prefix + '-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
  }

  $('delete-paper').onclick = () => {
    if (editingPaperId) deleteLocalPaper(editingPaperId);
  };

  form.addEventListener('submit', e => {
    e.preventDefault();
    const fields = new FormData(form);
    const title = fields.get('title').trim();
    const original = (fields.get('original') || '').trim();
    const short = fields.get('short').trim();
    const venue = (fields.get('venue') || '').trim();
    const url = (fields.get('url') || '').trim();
    const project = (fields.get('project') || '').trim();
    const year = Number(fields.get('year'));
    const authors = formAuthors();
    const error = $('form-error');

    if (!title || !short || !authors.length) {
      error.textContent = '请填写标题、简称和至少一位作者。';
      return;
    }
    if (!Number.isInteger(year) || year < 1000 || year > 9999) {
      error.textContent = '请输入有效的四位年份。';
      return;
    }
    if (url && !Profiles.isWebAddress(url)) {
      error.textContent = '请输入有效的论文链接（需以 https:// 或 http:// 开头）。';
      return;
    }
    if (project && !Profiles.isWebAddress(project)) {
      error.textContent = '请输入有效的项目主页网址（需以 https:// 或 http:// 开头）。';
      return;
    }
    if (papers.some(p => p.id !== editingPaperId && samePaper({ title, url }, p))) {
      error.textContent = '这篇论文已收录，可在论文库中查看。';
      return;
    }

    const roles = readRoleSelections();
    const firstCount = 1 + roles.first.size;
    const newPeople = [];
    const members = [];
    for (const [i, entry] of authors.entries()) {
      const { name, identity } = entry;
      const person = entry.person || {
        id: idFor('author'),
        name,
        latin: '',
        initials: initials(name),
        affiliations: [],
        bio: '',
        links: []
      };
      if (!entry.person) newPeople.push(person);
      const roleParts = [];
      if (i === 0 || roles.first.has(identity)) roleParts.push(firstCount > 1 ? '共同第一作者' : '第一作者');
      if (roles.corresponding.has(identity)) roleParts.push('通讯作者');
      if (roles.coadvisor.has(identity)) roleParts.push('共同指导');
      const role = roleParts.length ? roleParts.join(' · ') : '合著作者';
      members.push({ id: person.id, role });
    }

    const paperRecord = {
      id: editingPaperId || idFor('paper'),
      title,
      short,
      year,
      color: fields.get('color'),
      members
    };
    if (original) paperRecord.original = original;
    if (venue) paperRecord.venue = venue;
    if (url) paperRecord.url = url;
    if (project) paperRecord.project = project;

    const nextPapers = editingPaperId
      ? extra.papers.map(p => (p.id === editingPaperId ? paperRecord : p))
      : [...extra.papers, paperRecord];
    const nextPeople = pruneUnusedLocalPeople([...extra.people, ...newPeople], nextPapers);
    const update = { people: nextPeople, papers: nextPapers };

    try {
      if (loadTrouble) {
        error.textContent = '已有本地数据无法读取，请检查浏览器存储。';
        return;
      }
      const latest = readExtras();
      if (JSON.stringify(latest) !== JSON.stringify(extra)) {
        error.textContent = '数据已在另一窗口更新，请刷新后重试。';
        return;
      }
      localStorage.setItem(storageKey, JSON.stringify(update));
    } catch {
      error.textContent = '浏览器未能保存，请检查本地存储空间或权限。';
      return;
    }

    const wasEditing = Boolean(editingPaperId);
    extra = update;
    combine();
    dialog.close();
    if (wasEditing && location.hash === '#library') renderAll();
    else viewPaper(paperRecord.id);
    notify((wasEditing ? '已更新 ' : '已添加 ') + short + '，图谱已更新');
  });

  // Toast
  let toastTimer;
  function notify(message) {
    const el = $('toast');
    el.textContent = message;
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => (el.hidden = true), 3400);
  }

  // Backup Export / Import / Reset
  function cleanPersonSnapshot(p) {
    return {
      id: p.id,
      name: p.name,
      latin: p.latin,
      bylineName: p.bylineName,
      initials: p.initials,
      nameStatus: p.nameStatus,
      nameCheckedAt: p.nameCheckedAt,
      nameSources: p.nameSources,
      affiliations: p.affiliations,
      bio: p.bio,
      links: p.links
    };
  }
  function cleanPaperSnapshot(p) {
    const out = {
      id: p.id,
      short: p.short,
      title: p.title,
      year: p.year,
      color: p.color,
      members: p.members.map(m => ({ id: m.id, role: m.role, affiliations: m.affiliations }))
    };
    if (p.original) out.original = p.original;
    if (p.venue) out.venue = p.venue;
    if (p.url) out.url = p.url;
    if (p.project) out.project = p.project;
    if (p.roleSource) out.roleSource = p.roleSource;
    return out;
  }

  $('export').onclick = () => {
    const payload = {
      format: 'research-atlas-backup',
      version: 2,
      exportedAt: new Date().toISOString(),
      localChanges: {
        additions: extra,
        profiles: Profiles.readAllOverrides()
      },
      snapshot: {
        people: people.map(cleanPersonSnapshot),
        papers: papers.map(cleanPaperSnapshot)
      }
    };
    const url = URL.createObjectURL(new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }));
    const a = html('a');
    a.href = url;
    a.download = 'research-atlas-backup.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    notify('已导出图谱备份文件');
  };

  const importInput = $('import-file');
  $('import').onclick = () => {
    importInput.value = '';
    importInput.click();
  };
  importInput.addEventListener('change', async () => {
    const file = importInput.files?.[0];
    if (!file) return;
    let parsed;
    try {
      parsed = JSON.parse(await file.text());
    } catch {
      notify('导入失败：文件不是有效的 JSON 格式');
      return;
    }
    if (!parsed || parsed.format !== 'research-atlas-backup' || !parsed.localChanges) {
      notify('导入失败：仅支持本应用导出的备份文件');
      return;
    }
    const { additions, profiles: profileOverrides } = parsed.localChanges;
    if (!validAdditions(additions)) {
      notify('导入失败：备份中的本地论文或作者数据校验不通过');
      return;
    }
    if (!profileOverrides || typeof profileOverrides !== 'object' || Array.isArray(profileOverrides)) {
      notify('导入失败：备份中的档案修订格式无效');
      return;
    }
    for (const [id, changes] of Object.entries(profileOverrides)) {
      if (typeof id !== 'string' || !id.trim() || !Profiles.validateOverride(changes)) {
        notify('导入失败：档案修订校验不通过（' + id + '）');
        return;
      }
    }
    const paperCount = additions.papers.length;
    const profileCount = Object.keys(profileOverrides).length;
    const accepted = await confirmAction({
      title: '导入本地备份',
      message:
        '即将恢复 ' +
        paperCount +
        ' 篇本地论文与 ' +
        profileCount +
        ' 份研究者档案修订，并替换当前浏览器中的本地修改。是否继续？',
      note: '种子图谱不受影响',
      confirmText: '确认导入'
    });
    if (!accepted) return;
    try {
      if (additions.papers.length || additions.people.length) localStorage.setItem(storageKey, JSON.stringify(additions));
      else localStorage.removeItem(storageKey);
      Profiles.applyLocalOverrides(profileOverrides);
      extra = additions;
      loadTrouble = false;
      combine();
      restoreRoute();
      notify('已导入备份：' + paperCount + ' 篇本地论文，' + profileCount + ' 份档案修订');
    } catch (err) {
      notify('导入失败：' + (err instanceof DOMException ? '浏览器存储空间或权限不足' : err.message));
    }
  });

  $('reset-local').onclick = async () => {
    const paperCount = extra.papers.length;
    const profileCount = Profiles.countOverrides();
    const accepted = await confirmAction({
      title: '清除本地修改',
      message:
        '将清除当前浏览器保存的 ' +
        paperCount +
        ' 篇本地论文和 ' +
        profileCount +
        ' 份研究者档案修订，恢复至初始种子图谱。建议先导出备份，确定继续？',
      note: '此操作不可撤销',
      confirmText: '确认清除',
      danger: true
    });
    if (!accepted) return;
    try {
      localStorage.removeItem(storageKey);
      Profiles.clearAllOverrides();
      extra = { people: [], papers: [] };
      loadTrouble = false;
      combine();
      if (filter !== 'all' && !papers.some(p => p.id === filter)) viewPaper('all');
      else renderAll();
      notify('已清除本地修改，恢复至初始图谱');
    } catch {
      notify('清除失败，请检查浏览器本地存储权限');
    }
  };

  // Route & exploration history sync
  document.addEventListener('click', e => {
    if (e.defaultPrevented || e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
    const link = e.target.closest('a[href^="#"]');
    if (link && link.hash !== location.hash) rememberExploration();
    else if (e.target.closest('#tour-toggle,#path-toggle,#path-navigation')) syncExploration();
  });
  function syncExploration() {
    if (renderedHash === location.hash && (history.state?.exploration || galaxy.path?.mode)) rememberExploration();
  }
  document.addEventListener('change', e => {
    if (e.target.closest('#path-panel')) syncExploration();
  });
  window.addEventListener('pagehide', syncExploration);
  window.addEventListener('hashchange', () => restoreRoute());
  window.addEventListener('popstate', () => {
    if (location.hash === renderedHash) restoreRoute();
  });

  Profiles.init({
    $,
    html,
    button,
    initials,
    getPerson: id => byId.get(id),
    onSaved: () => {
      combine();
      renderAll();
    },
    notify,
    bindDialogBackdrop
  });

  // Cross-tab synchronization
  let waitingForRefresh = false;
  function refreshAfterEditing() {
    if (waitingForRefresh && !dialog.open && !Profiles.isDialogOpen()) location.reload();
  }
  window.addEventListener('storage', event => {
    if (event.key !== null && event.key !== storageKey && !event.key.startsWith(Profiles.prefix)) return;
    waitingForRefresh = true;
    if (Profiles.isDialogOpen() && (event.key === Profiles.prefix + Profiles.getEditingId() || event.key === null)) {
      $('profile-error').textContent = '另一标签页已更新档案。你的草稿仍在此处。';
    }
    refreshAfterEditing();
  });
  dialog.addEventListener('close', refreshAfterEditing);
  Profiles.onDialogClose(refreshAfterEditing);

  restoreRoute();
  if (loadTrouble) notify('已显示初始图谱，浏览器本地数据暂时无法读取。');
})(window.ResearchAtlas = window.ResearchAtlas || {});
