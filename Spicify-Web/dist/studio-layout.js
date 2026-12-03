(() => {
  const english = uiLanguage === 'en';
  const label = (fr, en) => english ? en : fr;
  const home = $('highlights');
  const workspace = document.querySelector('.workspace');
  const sections = [
    ['resume', label('Reprendre', 'Resume'), ['resume-card']],
    ['pinned', label('Playlists épinglées', 'Pinned playlists'), ['home-pinned']],
    ['recent', label('Playlists récentes', 'Recent playlists'), ['home-recent']],
    ['mixes', label('Mixes', 'Mixes'), ['highlights-title', 'cards']],
    ['discover', label('Découverte', 'Discover'), ['home-discovery']],
    ['recommend', label('Pour toi', 'For you'), ['intelligence-home']]
  ];
  const blocks = new Map();
  for (const [id, title, children] of sections) {
    const nodes = children.map($);
    const block = element('div', 'studio-home-block', '');
    block.dataset.homeSection = id;
    nodes[0].before(block);
    block.append(...nodes);
    blocks.set(id, {block, title});
  }
  const ids = [...blocks.keys()];
  const presets = {
    standard: [0, 0],
    minimal: [172, 205],
    library: [320, 205],
    immersive: [172, 360],
    compact: [150, 185]
  };
  const clampSize = (value, min, max) =>
    Number.isInteger(value) && value >= min && value <= max ? value : 0;
  function normalize(value) {
    const order = Array.isArray(value?.order) ? value.order.filter(id => blocks.has(id)) : [];
    return {
      order: [...new Set([...order, ...ids])],
      hidden: Array.isArray(value?.hidden) ? ids.filter(id => value.hidden.includes(id)) : [],
      left: clampSize(value?.left, 150, 380),
      right: clampSize(value?.right, 185, 420)
    };
  }
  const desktopViewport = matchMedia('(min-width:951px)');
  const preferenceKey = () => desktopViewport.matches ? 'studio-layout' : 'studio-layout-mobile';
  const loadLayout = () => normalize(read(preferenceKey(), read('studio-layout', null)));
  let state = loadLayout();
  const profileLimit = 12;
  const storedProfiles = read('studio-layout-profiles', []);
  const profiles = Array.isArray(storedProfiles) ? storedProfiles
    .filter(entry => typeof entry?.name === 'string' && entry.name.trim() && entry.name.length <= 40)
    .slice(0, profileLimit).map(entry => ({name: entry.name, layout: normalize(entry.layout)})) : [];
  const panel = element('details', 'studio-utility studio-layout', '');
  panel.append(element('summary', '', label('Disposition et accueil', 'Layout and home')));
  $('design-studio').append(panel);
  const sizeFields = element('div', 'studio-fields', '');
  const desktopFields = element('div', 'studio-layout-desktop', '');
  const ranges = {};
  function change(patch) {
    state = normalize({...state, ...patch});
    save(preferenceKey(), state);
    apply();
    refresh();
  }
  for (const [key, title, min, max] of [
    ['left', label('Bibliothèque', 'Library'), 150, 380],
    ['right', label('En cours de lecture', 'Now playing'), 185, 420]
  ]) {
    const field = element('label', 'studio-field', title);
    const range = element('input', '', '');
    range.type = 'range';
    range.min = min;
    range.max = max;
    range.step = 1;
    range.onchange = () => change({[key]: Number(range.value)});
    field.append(range);
    sizeFields.append(field);
    ranges[key] = range;
  }
  const preset = element('select', '', '');
  preset.setAttribute('aria-label', label('Disposition prédéfinie', 'Layout preset'));
  preset.append(new Option(label('Choisir une disposition', 'Choose a layout'), ''));
  for (const [id, title] of [
    ['standard', 'Standard'], ['minimal', 'Minimal'], ['library', label('Bibliothèque', 'Library')],
    ['immersive', label('Immersif', 'Immersive')], ['compact', 'Compact']
  ]) preset.add(new Option(title, id));
  preset.onchange = () => {
    if (!Object.hasOwn(presets, preset.value)) return;
    const [left, right] = presets[preset.value];
    change({left, right});
  };
  const reset = element('button', '', label('Restaurer la disposition et l’accueil', 'Reset layout and home'));
  reset.type = 'button';
  reset.onclick = () => change({left: 0, right: 0, order: ids, hidden: []});
  const list = element('ul', 'studio-home-order', '');
  desktopFields.append(preset, sizeFields);
  panel.append(desktopFields, list, reset);
  const profileTools = element('div', 'studio-toolbar', '');
  const profileSelect = element('select', '', '');
  profileSelect.setAttribute('aria-label', label('Profils de disposition', 'Layout profiles'));
  const profileName = element('input', '', '');
  profileName.maxLength = 40;
  profileName.placeholder = label('Nom du profil', 'Profile name');
  profileName.setAttribute('aria-label', profileName.placeholder);
  const profileStatus = element('p', 'studio-status', '');
  profileStatus.setAttribute('role', 'status');
  const selectedProfile = () => profileSelect.value === '' ? -1 : Number(profileSelect.value);
  const applyProfile = element('button', '', label('Appliquer le profil', 'Apply profile'));
  const saveProfile = element('button', '', label('Enregistrer un profil', 'Save a profile'));
  const deleteProfile = element('button', '', label('Supprimer le profil', 'Delete profile'));
  for (const button of [applyProfile, saveProfile, deleteProfile]) button.type = 'button';
  function refreshProfiles(index = -1) {
    profileSelect.replaceChildren(new Option(label('Choisir un profil', 'Choose a profile'), ''),
      ...profiles.map((profile, i) => new Option(profile.name, String(i))));
    profileSelect.value = index < 0 ? '' : String(index);
    applyProfile.disabled = deleteProfile.disabled = index < 0;
  }
  profileSelect.onchange = () => {
    applyProfile.disabled = deleteProfile.disabled = selectedProfile() < 0;
    profileStatus.textContent = '';
  };
  applyProfile.onclick = () => {
    const profile = profiles[selectedProfile()];
    if (!profile) return;
    change(profile.layout);
    profileStatus.textContent = label('Profil appliqué.', 'Profile applied.');
  };
  saveProfile.onclick = () => {
    const name = profileName.value.trim();
    if (!name || profiles.length >= profileLimit || profiles.some(profile => profile.name.toLowerCase() === name.toLowerCase())) {
      profileStatus.textContent = label('Choisis un nom unique. Limite de 12 profils.', 'Choose a unique name. Limit of 12 profiles.');
      return;
    }
    profiles.push({name, layout: normalize(state)});
    save('studio-layout-profiles', profiles);
    refreshProfiles(profiles.length - 1);
    profileName.value = '';
    profileStatus.textContent = label('Profil enregistré.', 'Profile saved.');
  };
  deleteProfile.onclick = () => {
    const index = selectedProfile();
    if (index < 0 || !confirm(label('Supprimer ce profil ?', 'Delete this profile?'))) return;
    profiles.splice(index, 1);
    save('studio-layout-profiles', profiles);
    refreshProfiles();
    profileStatus.textContent = label('Profil supprimé.', 'Profile deleted.');
  };
  profileTools.append(profileSelect, applyProfile, profileName, saveProfile, deleteProfile);
  panel.append(profileTools, profileStatus);
  refreshProfiles();
  function apply() {
    for (const [property, value] of [['--studio-library-width', state.left], ['--studio-now-width', state.right]]) {
      if (value) workspace.style.setProperty(property, value + 'px');
      else workspace.style.removeProperty(property);
    }
    let cursor = home.firstElementChild;
    for (const id of state.order) {
      const {block} = blocks.get(id);
      block.hidden = state.hidden.includes(id);
      if (block === cursor) cursor = cursor.nextElementSibling;
      else home.insertBefore(block, cursor);
    }
  }
  function refresh(focus) {
    ranges.left.value = state.left || 220;
    ranges.right.value = state.right || 285;
    preset.value = Object.keys(presets).find(key => presets[key][0] === state.left && presets[key][1] === state.right) || '';
    list.replaceChildren(...state.order.map((id, index) => {
      const title = blocks.get(id).title;
      const row = element('li', '', '');
      const visibility = element('label', '', '');
      const checkbox = element('input', '', '');
      checkbox.type = 'checkbox';
      checkbox.checked = !state.hidden.includes(id);
      checkbox.onchange = () => {
        state.hidden = checkbox.checked ? state.hidden.filter(item => item !== id) : [...state.hidden, id];
        save(preferenceKey(), state);
        apply();
      };
      visibility.append(checkbox, title);
      row.append(visibility);
      for (const step of [-1, 1]) {
        const target = index + step;
        const direction = step < 0 ? label('Monter', 'Move up') : label('Descendre', 'Move down');
        const button = element('button', '', step < 0 ? '↑' : '↓');
        button.type = 'button';
        button.setAttribute('aria-label', direction + ' · ' + title);
        button.disabled = target < 0 || target >= ids.length;
        button.onclick = () => {
          const order = state.order.slice();
          [order[index], order[target]] = [order[target], order[index]];
          state.order = order;
          save(preferenceKey(), state);
          apply();
          refresh({id, step});
        };
        if (focus?.id === id && focus.step === step) {
          queueMicrotask(() => (button.disabled ? checkbox : button).focus());
        }
        row.append(button);
      }
      return row;
    }));
  }
  apply();
  refresh();
  desktopViewport.addEventListener('change', () => {
    state = loadLayout();
    apply();
    refresh();
  });
})();
