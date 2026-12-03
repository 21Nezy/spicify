((root) => {
  const sections = ['resume', 'pinned', 'recent', 'mixes', 'discover', 'recommend'];
  const colors = ['bg', 'panel', 'raised', 'ink', 'muted', 'accent'];
  const fonts = ['system', 'humanist', 'rounded'];
  const shortcutActions = ['play','next','prev','quieter','louder','search','favorite','queue','lyrics','fullscreen','mini','studio','layout'];
  const visualModes=['spectrum','wave','circle','pulse','particles','aurora','tunnel','vinyl','minimal','ambient','neon','galaxy'];
  const effects=Object.freeze({
    smoothing:[0,95,57], intensity:[30,180,100], particles:[12,80,56], speed:[0,150,100],
    scale:[50,120,100], opacity:[20,100,100], bass:[0,150,100], mids:[0,150,100], treble:[0,150,100]
  });
  const keys = ['studio-active', 'studio-themes', 'studio-layout', 'studio-layout-mobile',
    'studio-layout-profiles', 'studio-visualizer', 'studio-visualizer-profiles', 'studio-shortcuts', 'studio-pinned-groups', 'studio-widgets'];
  const record = value => Boolean(value && typeof value === 'object' && !Array.isArray(value));
  const integer = (value, min, max) => Number.isInteger(value) && value >= min && value <= max;
  const hex = value => typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value);
  const exact = (value, names) => record(value) && Object.keys(value).length === names.length &&
    names.every(name => Object.hasOwn(value, name));
  function theme(value) {
    const fields=[...colors, 'font', 'radius', 'scale'];
    const styled=record(value)&&Object.hasOwn(value,'finish');
    if (!exact(value,styled?[...fields,'finish','dynamic']:fields) || !colors.every(key => hex(value[key])) ||
        !fonts.includes(value.font) || !integer(value.radius, 0, 28) || !integer(value.scale, 90, 115)) return;
    const result=Object.fromEntries(fields.map(key=>[key,value[key]]));
    if(styled){
      if(!['matte','glass','adaptive'].includes(value.finish)||!integer(value.dynamic,0,45))return;
      Object.assign(result,{finish:value.finish,dynamic:value.dynamic});
    }
    return result;
  }
  function layout(value) {
    const fields=['order', 'hidden', 'left', 'right'];
    const hasDisplay=record(value)&&Object.hasOwn(value,'display');
    if (!exact(value,hasDisplay?[...fields,'display']:fields)) return;
    for (const list of [value.order, value.hidden]) {
      if (!Array.isArray(list) || list.length > sections.length || new Set(list).size !== list.length ||
          !list.every(id => sections.includes(id))) return;
    }
    if (value.order.length !== sections.length || (value.left !== 0 && !integer(value.left, 150, 380)) ||
        (value.right !== 0 && !integer(value.right, 185, 420))) return;
    const result={order: value.order.slice(), hidden: sections.filter(id => value.hidden.includes(id)), left: value.left, right: value.right};
    if(hasDisplay){
      const {display}=value;
      if(!exact(display,['density','player','covers']) ||
         !['default','compact','spacious'].includes(display.density) ||
         !['default','small','large'].includes(display.player) ||
         !['default','small','large'].includes(display.covers))return;
      result.display={density:display.density,player:display.player,covers:display.covers};
    }
    return result;
  }
  function visualizer(value) {
    const fields=['mode', 'tint', 'customTint', 'sensitivity', 'fps'];
    const tuned=record(value)&&Object.hasOwn(value,'effects');
    if (!exact(value,tuned?[...fields,'effects']:fields) ||
        !visualModes.includes(value.mode) || !hex(value.tint) ||
        typeof value.customTint !== 'boolean' || !integer(value.sensitivity, 50, 150) || ![15, 30, 60].includes(value.fps)) return;
    const result={mode: value.mode, tint: value.tint, customTint: value.customTint, sensitivity: value.sensitivity, fps: value.fps};
    if(tuned){
      if(!exact(value.effects,Object.keys(effects))||!Object.entries(effects).every(([name,[min,max]])=>
        integer(value.effects[name],min,max)))return;
      result.effects=Object.fromEntries(Object.keys(effects).map(key=>[key,value.effects[key]]));
    }
    return result;
  }
  function profiles(value, field, check, limit, maxName) {
    if (!Array.isArray(value) || value.length > limit) return;
    const entries = [];
    for (const entry of value) {
      if (!exact(entry, ['name', field]) || typeof entry.name !== 'string' ||
          !entry.name.trim() || entry.name.length > maxName) return;
      const settings = check(entry[field]);
      if (!settings) return;
      entries.push({name: entry.name, [field]: settings});
    }
    return entries;
  }
  function validate(key, value) {
    if (!keys.includes(key)) return;
    if (value === null) return null;
    if (key === 'studio-active') return theme(value);
    if (key === 'studio-themes') return profiles(value, 'theme', theme, 24, 48);
    if (key === 'studio-layout-profiles') return profiles(value, 'layout', layout, 12, 40);
    if (key === 'studio-visualizer') return visualizer(value);
    if (key === 'studio-visualizer-profiles') return profiles(value, 'visualizer', visualizer, 12, 40);
    if (key === 'studio-widgets') {
      if(!Array.isArray(value)||value.length>3||new Set(value).size!==value.length||
         !value.every(id=>['current','recent','downloads','time'].includes(id)))return;
      return value.slice();
    }
    if (key === 'studio-pinned-groups') {
      if (!Array.isArray(value) || value.length>24 || !value.every(entry=>
        exact(entry,['kind','id']) && ['albums','artists'].includes(entry.kind) &&
        typeof entry.id==='string' && entry.id.length>0 && entry.id.length<=240)) return;
      if(new Set(value.map(entry=>JSON.stringify([entry.kind,entry.id]))).size!==value.length)return;
      return value.map(({kind,id})=>({kind,id}));
    }
    if (key === 'studio-shortcuts') {
      if (!record(value)) return;
      const entries=Object.entries(value);
      if (!entries.every(([action,code])=>shortcutActions.includes(action)&&typeof code==='string'&&/^Key[A-Z]$/.test(code)) ||
          new Set(entries.map(([,code])=>code)).size!==entries.length) return;
      return Object.fromEntries(shortcutActions.filter(action=>Object.hasOwn(value,action)).map(action=>[action,value[action]]));
    }
    return layout(value);
  }
  const api = Object.freeze({keys: Object.freeze(keys), visualizerEffects:Object.freeze(Object.fromEntries(
    Object.entries(effects).map(([name,range])=>[name,Object.freeze(range)]))), validate});
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.spicifyStudioPreferences = api;
})(globalThis);
