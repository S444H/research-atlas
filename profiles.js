'use strict';

(() => {
  const Atlas = (window.ResearchAtlas = window.ResearchAtlas || {});

  const profilePrefix = 'research-atlas.profile.v1.';
  const profileBases = new Map();
  const profileRevisions = new Map();
  const nameFields = ['chineseName', 'nameStatus', 'nameSources'];
  const allowedFields = new Set([
    'chineseName',
    'latin',
    'nameStatus',
    'nameSources',
    'nameCheckedAt',
    'affiliations',
    'bio',
    'links'
  ]);

  let host = null;
  let profileDialog = null;
  let profileForm = null;
  let editingProfile = null;
  let initialSnapshot = '';
  let initialNameMeta = null;
  let statusAutoSwitched = false;

  function isWebAddress(value) {
    try {
      return ['http:', 'https:'].includes(new URL(value).protocol);
    } catch {
      return false;
    }
  }

  function validLinks(value) {
    return (
      Array.isArray(value) &&
      value.every(
        pair =>
          Array.isArray(pair) &&
          pair.length === 2 &&
          typeof pair[0] === 'string' &&
          typeof pair[1] === 'string' &&
          isWebAddress(pair[1])
      )
    );
  }

  function validateOverride(changes) {
    if (!changes || typeof changes !== 'object' || Array.isArray(changes)) return false;
    for (const [field, value] of Object.entries(changes)) {
      if (!allowedFields.has(field)) return false;
      if (field === 'links' || field === 'nameSources') {
        if (!validLinks(value)) return false;
      } else if (field === 'affiliations') {
        if (!Array.isArray(value) || !value.every(v => typeof v === 'string')) return false;
      } else if (field === 'nameStatus') {
        if (value !== 'pending' && value !== 'verified' && value !== 'international') return false;
      } else if (typeof value !== 'string') {
        return false;
      }
    }
    return true;
  }

  function fallbackInitials(name) {
    const parts = name.trim().split(/\s+/);
    if (parts.length > 1) return (Array.from(parts[0])[0] + Array.from(parts.at(-1))[0]).toUpperCase();
    return Array.from(parts[0] || '').slice(0, 2).join('').toUpperCase();
  }

  function loadProfile(record, isSeedPerson, computeInitials) {
    const audit = window.ATLAS_SEED.nameAudit;
    const sources = audit.sources[record.id] || [];
    const checkedAt =
      Object.keys(audit.reviewedByDate).find(date => audit.reviewedByDate[date].includes(record.id)) || '';
    const hasHan = /\p{Script=Han}/u.test(record.name);
    const bylineName = record.latin || record.name;
    const base = {
      chineseName: hasHan ? record.name : '',
      latin: record.latin || (hasHan ? '' : record.name),
      nameStatus: sources.length ? 'verified' : record.international ? 'international' : 'pending',
      nameSources: sources,
      nameCheckedAt: checkedAt,
      affiliations: Array.isArray(record.affiliations) ? record.affiliations : [],
      bio: record.bio || '',
      links: Array.isArray(record.links) ? record.links : []
    };
    profileBases.set(record.id, base);
    const effective = { ...base };
    let raw = null;
    let unreadable = false;
    let localName = false;
    try {
      raw = localStorage.getItem(profilePrefix + record.id);
      if (raw !== null) {
        const changes = JSON.parse(raw);
        if (!validateOverride(changes)) throw Error();
        for (const field of Object.keys(base)) {
          if (Object.hasOwn(changes, field)) effective[field] = changes[field];
        }
        localName = Object.hasOwn(changes, 'nameStatus');
      }
    } catch {
      unreadable = true;
    }
    profileRevisions.set(record.id, { raw, unreadable });
    const verified = Boolean(effective.chineseName && effective.nameStatus === 'verified' && effective.nameSources.length);
    const isInternational = !verified && effective.nameStatus === 'international';
    const reviewedName = checkedAt
      ? { chineseName: base.chineseName, status: base.nameStatus, sources, date: checkedAt }
      : null;
    const localChineseEntry =
      !isSeedPerson && !verified && !isInternational && hasHan && !effective.latin && !effective.nameSources.length;
    const displayName = verified ? effective.chineseName : localChineseEntry ? effective.chineseName || bylineName : bylineName;
    const initialsFn = computeInitials || host?.initials || fallbackInitials;
    return {
      ...record,
      ...effective,
      name: displayName,
      bylineName,
      initials: initialsFn(effective.latin || displayName),
      nameStatus: verified ? 'verified' : isInternational ? 'international' : 'pending',
      chineseNameUnverified: !verified && !isInternational,
      isInternational,
      localChineseEntry,
      isLocalAuthor: !isSeedPerson,
      hasLocalOverride: raw !== null && !unreadable,
      nameReviewOrigin: localName ? 'local' : checkedAt ? 'catalog' : null,
      catalogNameReview: reviewedName
    };
  }

  function readAllOverrides() {
    const map = {};
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const storageKey = localStorage.key(i);
        if (!storageKey || !storageKey.startsWith(profilePrefix)) continue;
        const id = storageKey.slice(profilePrefix.length);
        try {
          const parsed = JSON.parse(localStorage.getItem(storageKey));
          if (validateOverride(parsed) && Object.keys(parsed).length) map[id] = parsed;
        } catch {}
      }
    } catch {}
    return map;
  }

  function countOverrides() {
    return Object.keys(readAllOverrides()).length;
  }

  function clearAllOverrides() {
    const keys = [];
    for (let i = 0; i < localStorage.length; i++) {
      const storageKey = localStorage.key(i);
      if (storageKey && storageKey.startsWith(profilePrefix)) keys.push(storageKey);
    }
    for (const k of keys) localStorage.removeItem(k);
  }

  function applyLocalOverrides(map) {
    clearAllOverrides();
    for (const [id, changes] of Object.entries(map || {})) {
      if (validateOverride(changes) && Object.keys(changes).length) {
        localStorage.setItem(profilePrefix + id, JSON.stringify(changes));
      }
    }
  }

  function removeOverride(id) {
    try {
      localStorage.removeItem(profilePrefix + id);
    } catch {}
  }

  function appendProfileLink(container, label = '', url = '') {
    const { html, button } = host;
    const row = html('div', 'profile-link-row');
    const title = html('input', 'form-control');
    const address = html('input', 'form-control');
    title.placeholder = '来源名称';
    title.value = label;
    title.setAttribute('aria-label', '来源名称');
    address.type = 'url';
    address.placeholder = 'https://';
    address.value = url;
    address.setAttribute('aria-label', '来源网址');
    const remove = button('×', 'icon-button', () => row.remove());
    remove.setAttribute('aria-label', '移除' + (label || '链接'));
    row.append(title, address, remove);
    container.append(row);
    return title;
  }

  function readProfileLinks(container) {
    const links = [];
    for (const row of container.children) {
      const [label, address] = [...row.querySelectorAll('input')].map(input => input.value.trim());
      if (!label && !address) continue;
      if (!isWebAddress(address)) throw Error('请为每个来源填写完整的 http 或 https 网址。');
      links.push([label || new URL(address).hostname, address]);
    }
    return links;
  }

  function snapshotForm() {
    const fields = profileForm.elements;
    const readRawLinks = id =>
      [...host.$(id).children].map(row => [...row.querySelectorAll('input')].map(input => input.value.trim()));
    return JSON.stringify({
      chineseName: fields.chineseName.value.trim(),
      latin: fields.latin.value.trim(),
      nameStatus: fields.nameStatus.value,
      affiliations: fields.affiliations.value,
      bio: fields.bio.value,
      nameSources: readRawLinks('edit-name-sources'),
      links: readRawLinks('edit-profile-links')
    });
  }

  function showStatusHint(text = '') {
    const hint = host.$('name-status-hint');
    if (!hint) return;
    hint.textContent = text;
    hint.hidden = !text;
  }

  function openEditor(person) {
    const { $ } = host;
    editingProfile = person.id;
    profileForm.reset();
    $('edit-byline').textContent = '论文署名 · ' + person.bylineName;
    $('profile-error').textContent = '';
    showStatusHint('');
    statusAutoSwitched = false;
    initialNameMeta = {
      chineseName: person.chineseName || '',
      nameStatus: person.nameStatus
    };
    const fields = profileForm.elements;
    for (const key of ['chineseName', 'latin', 'nameStatus', 'bio']) fields[key].value = person[key] || '';
    fields.affiliations.value = person.affiliations.join('\n');
    for (const [id, links] of [
      ['edit-name-sources', person.nameSources],
      ['edit-profile-links', person.links]
    ]) {
      const container = $(id);
      container.replaceChildren();
      for (const [label, url] of links) appendProfileLink(container, label, url);
    }
    initialSnapshot = snapshotForm();
    profileDialog.showModal();
    fields.chineseName.focus();
  }

  function isDirty() {
    return Boolean(profileDialog?.open && snapshotForm() !== initialSnapshot);
  }

  function profileDraft(id) {
    const { $, getPerson } = host;
    const fields = profileForm.elements;
    const base = profileBases.get(id);
    const person = getPerson(id);
    const draft = {
      chineseName: fields.chineseName.value.trim(),
      latin: fields.latin.value.trim(),
      nameStatus: fields.nameStatus.value,
      nameSources: readProfileLinks($('edit-name-sources')),
      bio: fields.bio.value.trim(),
      affiliations: fields.affiliations.value
        .split(/\r?\n/)
        .map(line => line.trim())
        .filter(Boolean),
      links: readProfileLinks($('edit-profile-links'))
    };
    if (draft.nameStatus === 'verified' && (!draft.chineseName || !draft.nameSources.length)) {
      throw Error('标为已核实需要中文姓名及至少一条姓名依据，也可以先保存为待核实。');
    }
    const differs = (key, other) => JSON.stringify(draft[key]) !== JSON.stringify(other[key]);
    const changes = {};
    if (nameFields.some(key => differs(key, base))) {
      for (const key of nameFields) changes[key] = draft[key];
      changes.nameCheckedAt = nameFields.some(key => differs(key, person))
        ? new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Shanghai' })
        : person.nameCheckedAt;
    }
    for (const key of ['latin', 'affiliations', 'bio', 'links']) {
      if (differs(key, base)) changes[key] = draft[key];
    }
    return changes;
  }

  function init(context) {
    host = context;
    const { $, onSaved, notify, bindDialogBackdrop } = host;
    profileDialog = $('profile-dialog');
    profileForm = $('profile-form');

    profileForm.querySelectorAll('[data-profile-close]').forEach(b => {
      b.onclick = () => profileDialog.close();
    });
    profileForm.querySelectorAll('[data-add-link]').forEach(b => {
      b.onclick = () => appendProfileLink($(b.dataset.addLink)).focus();
    });

    bindDialogBackdrop(profileDialog, isDirty, () => {
      $('profile-error').textContent = '档案有未保存的修改，请点击「保存」或「取消」。';
      $('profile-error').scrollIntoView({ block: 'nearest' });
    });

    profileForm.elements.chineseName.addEventListener('input', () => {
      if (!initialNameMeta) return;
      const current = profileForm.elements.chineseName.value.trim();
      const statusEl = profileForm.elements.nameStatus;
      if (initialNameMeta.nameStatus === 'verified') {
        if (current !== initialNameMeta.chineseName) {
          if (statusEl.value === 'verified') {
            statusEl.value = 'pending';
            statusAutoSwitched = true;
            showStatusHint('中文姓名已变更，状态已自动切回「待核实」；确认依据后可重新改为「已核实」。');
          }
        } else if (statusAutoSwitched) {
          statusEl.value = 'verified';
          statusAutoSwitched = false;
          showStatusHint('已恢复原核实姓名，状态已自动还原为「已核实」。');
        }
      }
    });

    profileForm.elements.nameStatus.addEventListener('change', () => {
      statusAutoSwitched = false;
      showStatusHint('');
    });

    profileForm.addEventListener('submit', async event => {
      event.preventDefault();
      const id = editingProfile;
      const revision = profileRevisions.get(id);
      const key = profilePrefix + id;
      const submit = profileForm.querySelector('[type=submit]');
      submit.disabled = true;
      try {
        const changes = profileDraft(id);
        const persist = () => {
          if (revision.unreadable) {
            throw Error('浏览器无法读取原档案，请检查本地存储。输入内容已保留。');
          }
          if (localStorage.getItem(key) !== revision.raw) {
            throw Error('另一标签页已修改这份档案。请复制要保留的内容，再取消并重新打开。');
          }
          if (Object.keys(changes).length) localStorage.setItem(key, JSON.stringify(changes));
          else localStorage.removeItem(key);
        };
        if (navigator.locks) await navigator.locks.request(key, persist);
        else persist();
        profileDialog.close();
        onSaved();
        $('edit-profile')?.focus({ preventScroll: true });
        notify('档案已保存在当前浏览器');
      } catch (error) {
        $('profile-error').textContent =
          error instanceof DOMException
            ? '保存失败，请检查浏览器存储空间或权限。输入内容已保留。'
            : error.message;
        $('profile-error').scrollIntoView({ block: 'nearest' });
      } finally {
        submit.disabled = false;
      }
    });
  }

  Atlas.Profiles = {
    prefix: profilePrefix,
    isWebAddress,
    validLinks,
    validateOverride,
    loadProfile,
    readAllOverrides,
    countOverrides,
    applyLocalOverrides,
    clearAllOverrides,
    removeOverride,
    openEditor,
    init,
    isDialogOpen: () => Boolean(profileDialog?.open),
    getEditingId: () => editingProfile,
    closeDialog: () => {
      if (profileDialog?.open) profileDialog.close();
    },
    onDialogClose: fn => profileDialog?.addEventListener('close', fn)
  };
})();
