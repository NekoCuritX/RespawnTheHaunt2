'use strict';
const gameSettings = (() => {
  const root=document.querySelector('#settings');
  const ball=root.querySelector('#settings-ball');
  const easy=root.querySelector('#easy-puzzle');
  const locale=root.querySelector('#locale');
  const options=root.querySelector('#options');
  const languages=root.querySelector('#languages');
  const status=root.querySelector('output');
  const key='theHaunt.preferences';
  let saved;
  try { saved=JSON.parse(localStorage.getItem(key)); } catch {}
  const hints=root.querySelector('#unlimited-hints');
  let unlimitedHints=saved?.unlimitedHints===true;
  let easyPuzzle=saved?.easyPuzzle===true;
  let language=saved?.locale==='zh_cn'?'zh_cn':'en_us';
  let drag, moved, dictionaries;
  const translations=new Map();
  const story=new Map();
  const clamp=(n,max)=>Math.max(0,Math.min(n,max));
  function place(el,x,y) {
    el.style.left=clamp(x,innerWidth-el.offsetWidth)+'px';
    el.style.top=clamp(y,innerHeight-el.offsetHeight)+'px';
  }
  function layout() {
    if (options.hidden) return;
    const side=(anchor,panel)=>{
      const left=anchor.offsetLeft-panel.offsetWidth-7;
      const right=anchor.offsetLeft+anchor.offsetWidth+7;
      if(left>=0) return left;
      if(right+panel.offsetWidth<=innerWidth) return right;
      return null;
    };
    const x=side(ball,options);
    place(options,x??ball.offsetLeft,x===null && ball.offsetTop>innerHeight/2 ? ball.offsetTop-options.offsetHeight-6 : ball.offsetTop+(x===null?56:0));
    if(languages.hidden) return;
    const left=side(options,languages);
    let top=locale.getBoundingClientRect().top;
    if(left===null) {
      top=options.offsetTop+options.offsetHeight+6;
      if(top+languages.offsetHeight>innerHeight) top=options.offsetTop-languages.offsetHeight-6;
    }
    place(languages,left??options.offsetLeft,top);
  }
  function toggle(button,panel,open) {
    panel.hidden=!open;
    button.setAttribute('aria-expanded',open);
    layout();
  }
  function close() {
    toggle(locale,languages,false);
    toggle(ball,options,false);
  }
  function render(save=false) {
    const ui=dictionaries[language].settings;
    root.lang=language==='zh_cn'?'zh-CN':'en';
    ball.title=ui.title;
    ball.setAttribute('aria-label',ui.title);
    hints.textContent=ui.unlimitedHints;
    hints.setAttribute('aria-pressed',unlimitedHints);
    easy.textContent=ui.easy;
    easy.setAttribute('aria-pressed',easyPuzzle);
    locale.textContent=ui.language;
    root.querySelector('#reload').textContent=ui.reload;
    root.querySelector('#reset').textContent=ui.reset;
    fullscreen.textContent=ui.fullscreen;
    syncFullscreen();
    root.querySelector('#hide-ball').textContent=ui.hide;
    for(const button of languages.children) button.setAttribute('aria-pressed',button.dataset.locale===language);
    status.textContent='';
    if(save) {
      try { localStorage.setItem(key,JSON.stringify({easyPuzzle,unlimitedHints,locale:language})); }
      catch { status.textContent=ui.saveError; }
    }
    layout();
  }
  root.querySelector('#reload').onclick=()=>location.reload();
  root.querySelector('#reset').onclick=()=>{
    const ui=dictionaries[language].settings;
    if(!confirm(ui.confirmReset)) return;
    try { localStorage.removeItem('theHaunt2.config'); }
    catch { status.textContent=ui.resetError; return; }
    location.reload();
  };
  const fullscreen=root.querySelector('#fullscreen');
  const isFullscreen=()=>!!(document.fullscreenElement || document.webkitFullscreenElement);
  function syncFullscreen() {
    fullscreen.setAttribute('aria-pressed',isFullscreen());
  }
  document.addEventListener('fullscreenchange',syncFullscreen);
  document.addEventListener('webkitfullscreenchange',syncFullscreen);
  fullscreen.onclick=async ()=>{
    status.textContent='';
    const page=document.documentElement;
    try {
      if(document.fullscreenElement) await document.exitFullscreen();
      else if(document.webkitFullscreenElement) await document.webkitExitFullscreen();
      else if(page.requestFullscreen) await page.requestFullscreen({navigationUI:'hide'});
      else await page.webkitRequestFullscreen();
      close();
    } catch {
      status.textContent=dictionaries[language].settings.fullscreenError;
      status.scrollIntoView({block:'nearest'});
    }
  };
  root.querySelector('#hide-ball').onclick=()=>{ close(); root.hidden=true; };
  hints.onclick=()=>{ unlimitedHints=!unlimitedHints; render(true); };
  easy.onclick=()=>{ easyPuzzle=!easyPuzzle; render(true); };
  locale.onclick=()=>toggle(locale,languages,languages.hidden);
  for(const button of languages.children) button.onclick=()=>{
    language=button.dataset.locale;
    render(true);
    window.dispatchEvent(new Event('game-language'));
  };
  ball.onpointerdown=e=>{
    if(!e.isPrimary || e.button!==0) return;
    ball.setPointerCapture(e.pointerId);
    moved=false;
    drag={x:e.clientX,y:e.clientY,left:ball.offsetLeft,top:ball.offsetTop};
  };
  ball.onpointermove=e=>{
    if(!drag || !ball.hasPointerCapture(e.pointerId)) return;
    const dx=e.clientX-drag.x,dy=e.clientY-drag.y;
    if(!moved && Math.hypot(dx,dy)>5) { moved=true; close(); }
    if(moved) place(ball,drag.left+dx,drag.top+dy);
  };
  ball.onlostpointercapture=()=>{ drag=null; };
  ball.onclick=e=>{
    if(moved && e.detail) return;
    if(options.hidden) toggle(ball,options,true); else close();
  };
  addEventListener('resize',()=>{
    if(ball.style.left) place(ball,ball.offsetLeft,ball.offsetTop);
    layout();
  });
  addEventListener('pointerdown',e=>{ if(!root.contains(e.target)) close(); });
  addEventListener('keydown',e=>{
    if(e.key!=='Escape'||options.hidden) return;
    if(languages.hidden) { close(); ball.focus(); }
    else { toggle(locale,languages,false); locale.focus(); }
  });
  async function load(name) {
    const response=await fetch(`assets/i18n/${name}.json`);
    if(!response.ok) throw new Error(name);
    return response.json();
  }
  Promise.all([load('en_us'),load('zh_cn')]).then(([en_us,zh_cn])=>{
    for(const section of ['items','messages','story']) {
      if(en_us[section].length!==zh_cn[section].length) throw new Error(section);
      const target=section==='story' ? story : translations;
      en_us[section].forEach((text,i)=>target.set(text,zh_cn[section][i]));
    }
    dictionaries={en_us,zh_cn};
    render();
    root.hidden=false;
    window.dispatchEvent(new Event('game-language'));
  }).catch(error=>{
    console.error(error);
    root.hidden=false;
    ball.title='Language files unavailable / 语言文件加载失败';
    status.textContent=ball.title;
    easy.hidden=locale.hidden=true;
  });
  return {
    get easyPuzzle(){return easyPuzzle;},
    get unlimitedHints(){return unlimitedHints;},
    get version(){return 'Neo1.0';},
    text(value,localize=false){
      if(language!=='zh_cn') return value;
      return story.get(value) ?? (localize ? translations.get(value) : undefined) ?? value;
    }
  };
})();
