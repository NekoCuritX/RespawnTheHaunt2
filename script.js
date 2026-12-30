"use strict";
const stage = document.querySelector('#stage');
const truth = x => x !== undefined && x !== false && x !== null;
const results = (...xs) => xs.length === 1 && Array.isArray(xs[0]) ? xs[0] : xs;
const join = (...xs) => xs.join('');
// Corona/Lua 的资源路径保持原样：artPath/gamePath/audioPath 等由游戏脚本拼出完整路径。
// 不做目录重定向、不改文件名，只在浏览器 URL 前加 assets/。
const path = name => {
  const n=String(name).replace(/^\/+/, '');
  return 'assets/' + n;
};
function color(r,g,b,a=255) {
  if (typeof r === 'object') return r.gradient || color(r[1],r[2],r[3],r[4]);
  if (b == null) { a=g??255; b=g=r; }
  return `rgba(${r},${g},${b},${a/255})`;
}
const dirty = new Set(), frames = new Set(), tweens = new Set();
const objects = new WeakMap();
window.addEventListener('game-language',()=>{
  for(const el of stage.querySelectorAll('div')) {
    const o=objects.get(el);
    if(o?.kind==='text') dirty.add(o);
  }
});
let focus, press;
function listen(self,name,handler) {
  if(name==='enterFrame') return frames.add(handler);
  if (!handler) return;
  (self.events[name] ??= new Set()).add(handler);
  self.el.style.pointerEvents='auto';
}
function off(self,name,handler) {
  if(name==='enterFrame') return frames.delete(handler);
  self.events[name]?.delete(handler);
  if (!Object.values(self.events).some(v=>v.size)) self.el.style.pointerEvents='none';
}
function remove(o) {
  if (!o || o.dead) return;
  o.dead=true;
  if(focus===o) focus=null;
  for(const el of [...o.el.children]) remove(objects.get(el));
  o.el.remove(); o.events={}; o.x=o.y=undefined;
  dirty.delete(o);
}
function insert(o,a,b) {
  const child=typeof a==='number'?b:a;
  if(!child?.el || child.dead) return;
  o.el.insertBefore(child.el,typeof a==='number'?o.el.children[a-1]||null:null);
  dirty.add(child);
}
function paint(o) {
  if(o.dead)return;
  let s=o.el.style;
  if(o.kind==='text') {
    let localize=false;
    for(let el=o.el.parentElement;el&&el!==stage;el=el.parentElement) {
      const parent=objects.get(el);
      if(parent===G?.TAPTEXT || parent===G?.INVENTORY) { localize=true; break; }
    }
    const source=String(o.text);
    const renderedText=gameSettings.text(source,localize);
    if(o.el.textContent!==renderedText) o.el.textContent=renderedText;
    s.fontSize=o.size+'px';
  }
  s.visibility=o.isVisible?'':'hidden';
  // Keep inactive poses loaded so their first fade doesn't wait for a download.
  s.display=o.isVisible && (o.alpha>0 || o.crossfadePose)?'':'none';
  if(o.kind==='group'){
    // Fade the bubble as one layer, not its text, arrow and backdrop separately.
    if(o.compositeAlpha)s.opacity=o.alpha;
    for(const el of o.el.children)dirty.add(objects.get(el));
    return;
  }
  let alpha=o.alpha, transform='', additive=o.blendMode==='add';
  for(let el=o.el.parentElement;el && el!==stage;el=el.parentElement){
    const group=objects.get(el);
    // Line segments inherit the line's composed transform and opacity in CSS.
    if(group?.kind!=='group')break;
    if(!group.compositeAlpha)alpha*=group.alpha;
    additive ||= group.blendMode==='add';
    transform=`translate(${group.x}px,${group.y}px) rotate(${group.rotation}deg) scale(${group.xScale},${group.yScale}) `+transform;
  }
  if(o.kind==='line')s.setProperty('--stroke',`${o.width||2}px`);
  s.opacity=alpha;
  s.mixBlendMode=additive?'plus-lighter':'normal';
  s.transformOrigin='0 0';
  s.transform=transform+`translate(${o.x}px,${o.y}px) rotate(${o.rotation}deg) scale(${o.xScale},${o.yScale}) translate(${-o.ax}%,${-o.ay}%)`;
  if(o.strokeWidth) s.border=`${o.strokeWidth}px solid ${o.stroke||'white'}`;
}
function node(kind,parent,w=0,h=0) {
  const el=document.createElement('div');
  const obj={el,kind,x:0,y:0,xScale:1,yScale:1,rotation:0,alpha:1,isVisible:true,ax:50,ay:50,events:{},
    insert,removeSelf:remove,addEventListener:listen,removeEventListener:off,
    toFront:o=>o.el.parentNode?.append(o.el),toBack:o=>o.el.parentNode?.prepend(o.el),
    setReferencePoint(o,[x,y]) {o.x+=(x-o.ax)*o.width/100;o.y+=(y-o.ay)*o.height/100;o.ax=x;o.ay=y;},
    setFillColor(o,...v){
      const s=o.el.style;
      if(o.kind==='image'){
        // Opaque JPEGs need no mask.
        if(!/\.jpe?g$/i.test(o.el.dataset.src)){
          s.maskImage=s.backgroundImage;
          s.maskSize='100% 100%';
        }
        s.backgroundColor=color(...v);
        s.backgroundBlendMode='multiply';
      }else s.background=color(...v);
    },
    setStrokeColor(o,...v){o.stroke=color(...v);},
    setTextColor(o,...v){o.el.style.color=color(...v);},
    setColor(o,...v){o.el.style.color=color(...v);},
    // Lua reads explicit dimensions even before a hidden panel is shown.
    get width(){return el.style.width ? parseFloat(el.style.width) : el.offsetWidth;},set width(n){el.style.width=n+'px';},
    get height(){return el.style.height ? parseFloat(el.style.height) : el.offsetHeight;},set height(n){el.style.height=n+'px';}
  };
  const o=new Proxy(obj,{set(a,k,v){a[k]=v;if(!a.dead)dirty.add(o);return true;}});
  objects.set(el,o);el.dataset.kind=kind;
  if(kind!=='text'){o.width=w;o.height=h;}
  (parent?.el||stage).append(el);dirty.add(o);return o;
}
function line(parent,x,y,x2,y2){
  const p=node('segment',{el:parent},Math.hypot(x2-x,y2-y),2);
  p.ax=0;p.x=x;p.y=y;p.rotation=Math.atan2(y2-y,x2-x)*180/Math.PI;
  p.el.style.background='currentColor';
  p.el.style.height='var(--stroke, 2px)';
}
function factory(kind){return (...args)=>{
  const parent=args[0]?.el?args.shift():null;
  const [a,b,c,d,e,f,g]=args;
  if(kind==='image'){
    const o=node(kind,parent,b,c);
    o.el.dataset.src=a;
    o.el.style.backgroundImage=`url("${path(a)}")`;
    return o;
  }
  if(kind==='text'){
    const o=node(kind,parent);o.text=a??'';o.ax=o.ay=0;o.x=b;o.y=c;
    const wrap=typeof d==='number' && f!=null;
    const font=String(wrap?f:d);o.size=(wrap?g:e)||16;
    if(wrap&&d){o.width=d;o.el.style.whiteSpace='pre-wrap';if(e)o.height=e;}
    o.el.style.fontFamily=/sego/i.test(font)?'SegoeScript':/callig/i.test(font)?'Callig':'Arial';
    if(/bold/i.test(font))o.el.style.fontWeight='bold';paint(o);
    o.ax=o.ay=50;o.x+=o.width/2;o.y+=o.height/2;return o;
  }
  if(kind==='line'){
    // Corona positions a line at its first point; width is the stroke thickness.
    const o=node(kind,parent);
    o.ax=o.ay=0;o.x=a;o.y=b;o.lastX=0;o.lastY=0;
    o.append=(self,x,y)=>{
      line(self.el,self.lastX,self.lastY,x-a,y-b);
      self.lastX=x-a;self.lastY=y-b;
    };
    o.append(o,c,d);
    return o;
  }
  const circle=kind==='circle';
  const o=node(kind,parent,circle?2*c:c,circle?2*c:d);
  o.x=circle?a:a+c/2;o.y=circle?b:b+d/2;
  o.el.style.background='white';o.el.style.borderRadius=circle?'50%':(e||0)+'px';return o;
};}
const display={contentWidth:1024,contentHeight:768,newGroup:()=>node('group'),newImageRect:factory('image'),
  newText:factory('text'),newRetinaText:factory('text'),newLine:factory('line'),newRect:factory('rect'),newCircle:factory('circle'),newRoundedRect:factory('rounded'),
  TopLeftReferencePoint:[0,0],BottomRightReferencePoint:[100,100],CenterLeftReferencePoint:[0,50],TopCenterReferencePoint:[50,0],
  getCurrentStage:()=>({setFocus:(_,o)=>focus=o})};
if (navigator.userAgentData?.mobile ||
    (matchMedia('(pointer: coarse)').matches && Math.min(screen.width,screen.height)<600)) {
  document.body.classList.add('phone');
  document.querySelector('#close-rotate-hint').onclick=()=>document.querySelector('#rotate-hint').remove();
}
// Scale only the presentation; game coordinates stay in the original viewport.
function fitStage(){
  const scale=Math.min(document.body.clientWidth/display.contentWidth,
                       document.body.clientHeight/display.contentHeight);
  stage.style.transform=`scale(${scale})`;
}
fitStage();
new ResizeObserver(fitStage).observe(document.body);
function dispatch(o,name,event){
  if(!o||o.dead)return;
  for(const fn of [...(o.events[name]||[])]) if(fn({...event,name,target:o})===true)return true;
}
function pointer(e){
  const r=stage.getBoundingClientRect();
  const x=(e.clientX-r.left)*display.contentWidth/r.width;
  const y=(e.clientY-r.top)*display.contentHeight/r.height;
  const phase={pointerdown:'began',pointerup:'ended',pointermove:'moved',pointercancel:'cancelled'}[e.type];
  if(phase==='began'){
    if(press)return;
    stage.setPointerCapture(e.pointerId);
    const hits=[];
    for(let el of document.elementsFromPoint(e.clientX,e.clientY)) {
      for(;el && el!==stage;el=el.parentElement){
        const o=objects.get(el);
        if(o && !hits.includes(o)) hits.push(o);
      }
    }
    press={id:e.pointerId,xStart:x,yStart:y,taps:hits.filter(o=>o.events.tap?.size),touches:hits.filter(o=>o.events.touch?.size)};
  }
  if(press?.id!==e.pointerId)return;
  const {xStart,yStart,taps,touches}=press, event={x,y,clientX:e.clientX,clientY:e.clientY,xStart,yStart,phase,time:performance.now(),id:e.pointerId};
  if(phase==='ended'||phase==='cancelled')press=null;
  for(const o of focus?[focus]:touches)if(dispatch(o,'touch',event)||focus)break;
  if(!press){focus=null;if(phase==='ended'&&Math.hypot(x-xStart,y-yStart)<16)for(const o of taps)if(dispatch(o,'tap',event))break;}
}
for(const t of ['pointerdown','pointermove','pointerup','pointercancel'])stage.addEventListener(t,pointer);
const easing={inQuad:t=>t*t,outQuad:t=>1-(1-t)**2,inOutQuad:t=>t<.5?2*t*t:1-2*(1-t)**2,
  inExpo:t=>2**(10*t-10),outExpo:t=>1-2**(-10*t),inOutExpo:t=>t<.5?2**(20*t-11):1-2**(9-20*t)};
function tween(o,opts,from=false){
  if(!o||o.dead)return;
  const values=[];
  for(const k of ['x','y','alpha','xScale','yScale','rotation','width','height'])if(opts[k]!=null){
    const start=from?opts[k]:o[k],end=from?o[k]:opts[k];values.push([k,start,end]);if(from)o[k]=start;
  }
  const t={o,values,start:performance.now()+(opts.delay||0),opts};
  // Promote only large scene images, never the group (which would isolate blending).
  if(o===G.currSCENE || o===G.pendSCENE){
    const hint=opts.alpha==null?'transform':opts.xScale==null?'opacity':'transform, opacity';
    t.layers=[];
    for(const el of o.el.querySelectorAll('[data-kind="image"]')){
      const image=objects.get(el);
      if(!image.isVisible || image.alpha<=0 || image.width*image.height<256*256)continue;
      if(t.layers.length>=6)break;
      el.style.willChange=hint;
      t.layers.push(el);
    }
  }
  tweens.add(t);return t;
}
function stopTween(t){
  if(!tweens.delete(t))return;
  if(t.layers)for(const el of t.layers)el.style.willChange='';
}
function frame(now){
  requestAnimationFrame(frame);
  for(const t of [...tweens]){
    const {o,values,start,opts}=t;
    if(o.dead){stopTween(t);continue;}
    if(now<start)continue;
    const f=Math.min(1,(now-start)/Math.max(1,opts.time??500));
    const u=f===1?1:opts.transition?.(f)??f;
    for(const [k,a,b] of values)o[k]=a+(b-a)*u;
    if(f===1){stopTween(t);opts.onComplete?.(o);}
  }
  for(const fn of [...frames])fn({time:now,name:'enterFrame'});
  for(const o of dirty)paint(o);dirty.clear();
}
const timer={performWithDelay(ms,fn,n=1){
  const h={count:0};function fire(){if(h.stop)return;fn({source:h,count:++h.count,time:performance.now()});if(!h.stop&&(!n||h.count<n))h.id=setTimeout(fire,ms);}
  h.id=setTimeout(fire,ms);return h;
},cancel(h){if(h){h.stop=true;clearTimeout(h.id);}}};
const channels=new Map(),volumes=new Map();let reserved=0;
function eachChannel(id,fn){for(const [k,a] of channels)if(!id||id===k)fn(a,k);}
// Channels 2 and 3 alternate during scene music crossfades.
let encounter = null;
function playChannel(id,a){
  if(channels.get(id)!==a || (encounter && (id===2 || id===3)))return;
  a.play().catch(err=>{
    if(err.name==='NotAllowedError')stage.addEventListener('pointerdown',()=>playChannel(id,a),{once:true});
    else if(err.name!=='AbortError')console.warn(a.src,err);
  });
}
const audio={loadSound:path,loadStream:path,reserveChannels:n=>reserved=n,
  play(src,opts={}){
    if(!src)return 0;
    let id=opts.channel||reserved+1;
    if(!opts.channel)while(channels.has(id))id++;
    audio.stop(id);const a=new Audio(src);channels.set(id,a);a.loop=opts.loops===-1;a.volume=volumes.get(id)??1;
    a.onended=()=>{if(channels.get(id)===a){channels.delete(id);opts.onComplete?.({channel:id,completed:true});}};
    playChannel(id,a);return id;
  },
  beginEncounter(){
    const token=encounter={};
    for(const id of [2,3])channels.get(id)?.pause();
    return ()=>{
      if(encounter!==token)return;
      encounter=null;
      for(const id of [2,3])if(channels.has(id))playChannel(id,channels.get(id));
    };
  },isChannelPlaying:id=>channels.has(id),stop:id=>eachChannel(id,(a,k)=>{a.pause();channels.delete(k);}),
  rewind:id=>eachChannel(id,a=>a.currentTime=0),setVolume(v,{channel}={}){v=Math.max(0,Math.min(1,v));if(channel)volumes.set(channel,v);eachChannel(channel,a=>a.volume=v);},
  fadeOut({channel,time}){eachChannel(channel,(a,k)=>{const start=performance.now(),v=a.volume;function fade(){if(channels.get(k)!==a)return;const u=(performance.now()-start)/time;if(u>=1)audio.stop(k);else{a.volume=v*(1-u);requestAnimationFrame(fade);}}fade();});}
};
const key='theHaunt2.config',loaded=new Set();
function lengthOf(t){let i=0;while(t[i+1]!=null)i++;return i;}
Object.assign(display,{BottomCenterReferencePoint:[50,100],BottomLeftReferencePoint:[0,100],CenterReferencePoint:[50,50],CenterRightReferencePoint:[100,50],setStatusBar(){}});
// Use save.lua's new-game branch for all defaults, then overlay typed browser data.
function installSave(){
  const defaults=G.loadData;
  G.loadData=()=>{
    let data;
    try {data=JSON.parse(localStorage.getItem(key));} catch {}
    const save=G.saveData;
    G.saveData=()=>{};
    try {defaults();} finally {G.saveData=save;}
    if(Number.isInteger(data?.ACTIVESCENE)&&data.ACTIVESCENE>=1&&data.ACTIVESCENE<=51){
      for(const [name,value] of Object.entries(data)){
        if(/^[\w-]+$/.test(name)&&(Number.isFinite(value)||typeof value==='string'||typeof value==='boolean'))G.configTable[name]=value;
      }
    }
    G.saveData();
  };
  G.saveData=()=>{try{localStorage.setItem(key,JSON.stringify(G.configTable));}catch(e){console.warn(e);}};
}
const G={display,audio,easing,timer,table:{insert(t,v){if(arguments.length===2)t.push(v);else t.splice(v-1,0,arguments[2]);},sort(t,fn){t.sort(fn);},remove(t,i){return t.splice(i-1,1)[0];}},package:{seeall(){}},module(){},io:{open(){return undefined;}},
  Runtime:{addEventListener:listen,removeEventListener:off,events:{}}, 
  transition:{to:tween,from:(o,p)=>tween(o,p,true),cancel:stopTween},
  // Generated Lua calls pad a single nested result with undefined values.
  math:Object.assign(Object.create(Math),{
    min:(...xs)=>Math.min(...xs.filter(x=>x!==undefined)),
    max:(...xs)=>Math.max(...xs.filter(x=>x!==undefined)),
    deg:x=>x*180/Math.PI,random:(a,b)=>a==null?Math.random():b==null?1+Math.floor(Math.random()*a):a+Math.floor(Math.random()*(1+b-a))}),
  tonumber:v=>v==null||Number.isNaN(+v)?undefined:+v,print:()=>{},
  graphics:{newGradient:(a,b)=>({gradient:`linear-gradient(${color(a)},${color(b)})`})},
  native:{systemFont:'Arial',systemFontBold:'Arial Bold',setActivityIndicator(){}},system:{vibrate:()=>navigator.vibrate?.(80),openURL:()=>false,pathForFile:(name)=>name,DocumentsDirectory:'documents'},
  require(name){
    if(loaded.has(name))return;
    loaded.add(name);
    modules[name](G);
    if(name==='save')installSave();
  }
};
requestAnimationFrame(frame);
G.require('main');
