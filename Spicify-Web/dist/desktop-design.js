(() => {
  const text = (fr,en) => uiLanguage === 'en' ? en : fr;
  const top = document.querySelector('.top');
  const phone = matchMedia('(max-width:760px), (pointer:coarse) and (max-width:900px), (pointer:coarse) and (max-height:520px)');
  const syncLayout = () => document.body.classList.toggle('web-desktop',!phone.matches);
  phone.addEventListener('change',syncLayout);
  syncLayout();
  const home = element('nav','desktop-quick','');
  home.setAttribute('aria-label',text('Accès rapides','Quick access'));
  for (const [view,label] of [['all',text('Tous les titres','All songs')],['favorites',text('Favoris','Favorites')],['albums','Albums'],['artists',text('Artistes','Artists')]]) {
    const target = document.querySelector('[data-view="'+view+'"]');
    const button = element('button','',label);
    button.type = 'button';
    button.onclick = () => target.click();
    home.append(button);
  }
  document.querySelector('.collection-head > div').append(home);

  const account = $('account-menu');
  const profile = $('account-menu-name');
  const avatar = $('account-menu-trigger');
  const profileImage = element('img','desktop-avatar-image','');
  profileImage.alt = '';
  profileImage.hidden = true;
  profileImage.addEventListener('error',() => { profileImage.hidden = true; });
  const initials = element('span','desktop-avatar-initials','');
  initials.setAttribute('aria-hidden','true');
  avatar.replaceChildren(initials,profileImage);
  const tour = $('ultimate-tour-entry');
  if (tour) account.querySelector('.account-menu-items').append(tour);
  const command = element('button','',text('Palette de commandes','Command palette'));
  command.type = 'button';
  command.onclick = () => { account.open = false; $('command-open').click(); };
  account.querySelector('.account-menu-items').append(command);
  function showName() {
    const name = profile.textContent.trim();
    const personalized = name && name !== 'Spicify';
    initials.textContent = personalized ? name.split(/\s+/).slice(0,2).map(part => [...part][0]).join('').toLocaleUpperCase() : 'S';
    if (!window.spicifyConnectActive) {
      avatarRequest++;
      profileImage.hidden = true;
    }
    const title = $('collection-title');
    if (home.hidden) return;
    const hour = new Date().getHours();
    title.textContent = (hour < 12 ? text('Bonjour','Good morning') : hour < 18 ? text('Bon après-midi','Good afternoon') : text('Bonsoir','Good evening')) + (personalized ? ', '+name : '');
  }
  let avatarRequest = 0;
  async function showAvatar() {
    const request = ++avatarRequest;
    profileImage.hidden = true;
    if (!window.spicifyConnectActive) return;
    try {
      const {profile:person} = await window.spicifySocialRequest('me',{});
      if (request !== avatarRequest || !/^data:image\/(?:png|jpeg|webp);base64,[a-z0-9+/=]+$/i.test(person?.avatar || '')) return;
      profileImage.src = person.avatar;
      profileImage.hidden = false;
    } catch { /* Initials remain available if the profile cannot be loaded. */ }
  }
  new MutationObserver(showName).observe(profile,{childList:true});
  for (const event of ['spicify:connect-signed-in','spicify:connect-signed-out','spicify:desktop-profile-updated']) window.addEventListener(event,showAvatar);
  void showAvatar();
  function updateHome() {
    home.hidden = view !== 'home' || Boolean($('search').value.trim());
    document.querySelector('.collection').classList.toggle('desktop-home',!home.hidden);
    showName();
  }
  window.addEventListener('spicify:premium-render',updateHome);
  updateHome();

  const library = $('library-panel');
  const sideNav = library.querySelector('nav');
  const discovery = element('nav','desktop-discover','');
  discovery.setAttribute('aria-label',text('Découverte et activité','Discovery and activity'));
  for (const id of ['surprise','open-intelligence','open-recap','manage-library']) discovery.append($(id));
  sideNav.after(discovery);
  $('playlist-empty').textContent = text('Crée une playlist pour retrouver tes titres ensemble.','Create a playlist to keep your songs together.');
  const create = $('new-playlist');
  create.title = create.textContent.replace('＋','').trim();
  create.setAttribute('aria-label',create.title);
  create.textContent = '+';

  const paths = {
    left:'m14 6-6 6 6 6', right:'m10 6 6 6-6 6', close:'m6 6 12 12M18 6 6 18',
    volume:'M3 9h4l5-4v14l-5-4H3zm12 0a4 4 0 0 1 0 6m2-9a8 8 0 0 1 0 12',
    silent:'M3 9h4l5-4v14l-5-4H3zm13 1 5 5m0-5-5 5',
    more:'M5 12h.01M12 12h.01M19 12h.01'
  };
  function icon(name) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg','svg');
    const shape = document.createElementNS(svg.namespaceURI,'path');
    for (const [key,value] of Object.entries({viewBox:'0 0 24 24',fill:'none',stroke:'currentColor','stroke-width':name==='more'?'3.4':'1.8','stroke-linecap':'round','stroke-linejoin':'round','aria-hidden':'true'})) svg.setAttribute(key,value);
    shape.setAttribute('d',paths[name]);
    svg.append(shape);
    return svg;
  }
  for (const [id,name] of [['nav-back','left'],['nav-forward','right'],['close-now','close']]) $(id).replaceChildren(icon(name));
  $('close-now').setAttribute('aria-label',text('Fermer le panneau de lecture','Close Now Playing'));
  $('close-now').title = $('close-now').getAttribute('aria-label');
  const mute = $('mute');
  const volume = $('volume');
  const updateVolume = () => {
    const silent = Number(volume.value) === 0;
    mute.replaceChildren(icon(silent ? 'silent' : 'volume'));
    mute.title = silent ? text('Rétablir le son','Unmute') : text('Couper le son','Mute');
    mute.setAttribute('aria-label',mute.title);
    volume.style.setProperty('--volume-fill',Number(volume.value)*100+'%');
  };
  new MutationObserver(updateVolume).observe($('volume-percent'),{childList:true,subtree:true,characterData:true});
  volume.addEventListener('input',updateVolume);
  mute.addEventListener('click',updateVolume);
  updateVolume();
  for (const button of document.querySelectorAll('.transport > button[aria-label]')) {
    if (!button.title) button.title = button.getAttribute('aria-label');
  }
  new MutationObserver(() => { $('play').title = $('play').getAttribute('aria-label'); })
    .observe($('play'),{attributes:true,attributeFilter:['aria-label']});

  const more = element('details','desktop-player-menu','');
  const trigger = element('summary','','');
  trigger.title = text('Options du lecteur','Player options');
  trigger.setAttribute('aria-label',trigger.title);
  trigger.append(icon('more'));
  const actions = element('div','desktop-player-actions','');
  more.append(trigger,actions);
  const shortcuts = document.querySelector('footer .player-extra');
  const controls = [...shortcuts.querySelectorAll('button')];
  const panel = controls.pop();
  shortcuts.append(panel,more);
  for (const control of controls) {
    control.append(element('span','',control.title));
    actions.append(control);
  }
  more.addEventListener('click',event => {
    if (event.target.closest('button')) more.open = false;
  });
  document.addEventListener('pointerdown',event => { if (!more.contains(event.target)) more.open = false; });
  more.addEventListener('keydown',event => {
    if (event.key === 'Escape' && more.open) { more.open = false; trigger.focus(); }
  });
  top.classList.add('desktop-toolbar');
})();
