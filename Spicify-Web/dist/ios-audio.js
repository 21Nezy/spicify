const spicifyIOS = /iPhone|iPad|iPod/.test(navigator.userAgent) ||
  navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1;
function iosDirectAudio(){
  return spicifyIOS && (window.spicifyForceDirect || read('ios-direct-audio',true));
}
(() => {
  if(!spicifyIOS)return;
  const session=navigator.audioSession;
  function configureSession(){try{if(session&&session.type!=='playback')session.type='playback';}catch{}}
  configureSession();
  function refresh(){
    if(!document.hidden){configureSession();updateControls();}
  }
  document.addEventListener('visibilitychange',refresh);
  window.addEventListener('pageshow',refresh);
  window.addEventListener('online',refresh);
  session?.addEventListener?.('statechange',()=>updateControls());
  window.addEventListener('spicify:audio-state',()=>updateControls());
})();
