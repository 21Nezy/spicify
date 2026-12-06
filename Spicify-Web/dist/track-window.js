function visibleTracks(length, offset, viewport, height, overscan) {
  const first = Math.max(0, Math.min(length, Math.floor(offset / height) - overscan));
  const last = Math.min(length, Math.max(first + 1, Math.ceil((offset + viewport) / height) + overscan));
  return {first,last};
}

function createTrackWindow(list, scroller) {
  let length = 0, build, frame = 0, rendered = '';
  let nodes = new Map(), spacers = new Map();
  const overscan = 10;

  function spacer(start, count, height) {
    let node = spacers.get(start);
    if (!node) {
      node = document.createElement('li');
      node.className = 'track-window-space';
      node.setAttribute('role','presentation');
      node.setAttribute('aria-hidden','true');
    }
    node.style.height = count * height + 'px';
    return node;
  }
  function paint() {
    frame = 0;
    if (!length || !list.dataset.windowed || !list.getClientRects().length) return;
    const height = parseFloat(getComputedStyle(list).getPropertyValue('--track-window-height')) || 62;
    const bounds = scroller.getBoundingClientRect();
    const listBounds = list.getBoundingClientRect();
    const scale = scroller.offsetWidth ? bounds.width / scroller.offsetWidth : 1;
    const {first,last} = visibleTracks(length,(bounds.top-listBounds.top)/scale,scroller.clientHeight,height,overscan);
    const indices = new Set();
    for (let i=first;i<last;i++) indices.add(i);
    for (const [index,row] of nodes) {
      if (row.contains(document.activeElement) || row.hasAttribute('data-track-window-pin')) indices.add(index);
    }
    const sorted = [...indices].sort((a,b)=>a-b);
    const signature = height + ':' + sorted.join(',');
    if (rendered === signature) return;
    rendered = signature;

    const next = new Map(), gaps = new Map(), children = [];
    let end = 0;
    function gap(start, count) {
      const node = spacer(start,count,height);
      gaps.set(start,node);
      children.push(node);
    }
    for (const index of sorted) {
      if (index > end) gap(end,index-end);
      const row = nodes.get(index) || build(index);
      row.setAttribute('aria-posinset',String(index+1));
      row.setAttribute('aria-setsize',String(length));
      next.set(index,row);
      children.push(row);
      end = index+1;
    }
    if (length>end) gap(end,length-end);
    const kept = new Set(children);
    for (const row of [...list.children]) if (!kept.has(row)) row.remove();
    let cursor = list.firstElementChild;
    for (const row of children) {
      if (row===cursor) cursor=cursor.nextElementSibling;
      else list.insertBefore(row,cursor);
    }
    nodes=next;
    spacers=gaps;
  }
  function schedule() {
    if (length && list.dataset.windowed && !frame) frame=requestAnimationFrame(paint);
  }
  scroller.addEventListener('scroll',schedule,{passive:true});
  list.addEventListener('focusin',schedule);
  list.addEventListener('focusout',schedule);
  window.addEventListener('spicify:layout-changed',schedule);
  const resize = new ResizeObserver(schedule);
  resize.observe(scroller);
  return {
    update(count, create, resetScroll) {
      length=count;
      build=create;
      rendered='';
      const oldTop=resetScroll?0:scroller.scrollTop;
      nodes.clear();
      spacers.clear();
      if (count>100) {
        list.dataset.windowed='true';
        const height=parseFloat(getComputedStyle(list).getPropertyValue('--track-window-height'))||62;
        const placeholder=spacer(0,count,height);
        spacers.set(0,placeholder);
        list.replaceChildren(placeholder);
        scroller.scrollTop=oldTop;
        paint();
      } else {
        delete list.dataset.windowed;
        const fragment=document.createDocumentFragment();
        for(let index=0;index<count;index++) fragment.append(build(index));
        list.replaceChildren(fragment);
        scroller.scrollTop=oldTop;
      }
    },
  };
}

if (typeof module !== 'undefined') module.exports={visibleTracks};
