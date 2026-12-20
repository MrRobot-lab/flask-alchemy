// All coordinates are logical canvas pixels. No DOM access at import time.
export const LIQUID_PALETTE = [
  ['Ruby','f42245','ff8292','ff3950','9d032b','ffd6d8','circle'],
  ['Cyan','00cfee','7cffff','12e2ff','007999','daffff','diamond'],
  ['Sunflower','ffd317','fff991','ffe338','d48600','fffdd9','triangle'],
  ['Amethyst','9336e9','db94ff','ac51ff','54139e','f4dcff','star'],
  ['Emerald','00af68','68ffb4','12c97b','006342','d2ffe0','crescent'],
  ['Tangerine','ff7514','ffbb67','ff8720','c13c04','ffebcb','drop'],
  ['Cobalt','2852ed','809eff','416aff','14279a','dbe9ff','hex'],
  ['Orchid','f349bc','ffa9ea','ff63ce','af147d','ffe2fc','cross'],
  ['Lime','96da18','daff78','a9ed27','538805','f4ffd6','wave'],
  ['Pearl','eee8dd','ffffff','fffdf0','aea5b4','ffffff','leaf'],
  ['Mahogany','96452d','db8960','ad5733','592022','ffdac1','bolt'],
  ['Obsidian','30334c','757995','444963','141328','c8d2f3','ring'],
  ['Teal','007f82','56eee6','069b9e','004952','c6fffb','hourglass'],
  ['Coral','ff6e7f','ffc4cb','ff8694','b8344f','ffe8eb','heart'],
  ['Gold','d49818','ffe382','e2aa28','7a4f04','fff4c2','crown'],
  ['Periwinkle','8d98ff','d6ddff','a4aeff','4851ab','eef1ff','spiral'],
].map(([name,base,top,mid,deep,rim,symbol],id) => ({
  id,name,base:'#'+base,top:'#'+top,mid:'#'+mid,deep:'#'+deep,rim:'#'+rim,
  glow:'rgba('+base.match(/../g).map(v=>parseInt(v,16)).join(',')+',0.38)',symbol
}))

export const THEMES = [
  ['sunlit','Sunlit Apothecary','#462038','#81413b','#24132d','#ffbd57','#bc6936','#723320','#301326','#ffcc71','#ffe6a0'],
  ['twilight','Twilight Observatory','#17173c','#423773','#140f2f','#aa99ff','#855478','#502845','#150f2d','#efbc86','#ffe1af'],
  ['emerald','Emerald Conservatory','#0c343b','#226155','#112433','#a7ef98','#947142','#563926','#082328','#efcf79','#fff5a2']
].map(([id,name,bgTop,bgMid,bgBottom,rayColor,shelfTop,shelfFront,shelfShadow,brassAccent,dustColor])=>({
  id,name,bgTop,bgMid,bgBottom,rayColor,shelfTop,shelfFront,shelfShadow,brassAccent,dustColor,
  cssVars:{'--bg-accent':bgBottom,'--surface':bgBottom+'bd','--surface-strong':bgBottom+'ed',
    '--gold':brassAccent,'--accent-primary':brassAccent,'--surface-border':brassAccent+'45'}
}))

export function getThemeForLevel(levelNumber=1) {
  return THEMES[Math.floor(Math.max(0,levelNumber-1)/5)%THEMES.length]
}

const tau = Math.PI*2
const unit = n => Math.min(1,Math.max(0,n))
function gradient(c,x,y,u,v,...colors) {
  const g=c.createLinearGradient(x,y,u,v)
  colors.forEach((color,i)=>g.addColorStop(i/(colors.length-1),color))
  return g
}
function oval(c,x,y,w,h,fill,stroke,line=1) {
  c.beginPath()
  c.ellipse(x,y,w,h,0,0,tau)
  if(fill){c.fillStyle=fill; c.fill()}
  if(stroke){c.strokeStyle=stroke; c.lineWidth=line; c.stroke()}
}
function halo(c,x,y,w,h,color) {
  c.save()
  c.translate(x,y)
  c.scale(w,h)
  const g=c.createRadialGradient(0,0,0,0,0,1)
  g.addColorStop(0,color)
  g.addColorStop(1,'transparent')
  c.fillStyle=g
  c.fillRect(-1,-1,2,2)
  c.restore()
}
function studio(c,w,h,t) {
  c.fillStyle=gradient(c,0,0,0,h,t.bgTop,t.bgMid,t.bgBottom)
  c.fillRect(0,0,w,h)
  const r=Math.min(w*.23,h*.32)
  c.save()
  c.globalAlpha=.4
  halo(c,w*.34,h*.29,w*.69,h*.71,t.rayColor)
  c.globalAlpha=.17
  for(let i=-1;i<=1;i++){
    const x=w*.5+i*r*2.24, y=h*.11+r
    c.beginPath()
    c.arc(x,y,r,Math.PI,tau)
    c.lineTo(x+r,h)
    c.lineTo(x-r,h)
    c.closePath()
    c.fillStyle=i?t.bgBottom:t.rayColor
    c.fill()
    c.lineWidth=r*.1
    c.strokeStyle=t.bgBottom
    c.stroke()
    c.fillStyle=t.bgBottom
    c.fillRect(x-r*.025,y-r,r*.05,h)
    c.fillRect(x-r,y,2*r,r*.055)
    for(let j=0;j<7;j++){
      const bx=x+(j-3)*r*.27, by=h*.72, size=r*(.06+.04*Math.sin(j*4)**2)
      oval(c,bx,by-size,size,size*1.2,t.bgBottom)
      c.fillRect(bx-size*.35,by-size*3,size*.7,size*2)
    }
    c.fillRect(x-r,h*.72,2*r,r*.09)
  }
  c.transform(1,0,-.46,1,0,0)
  for(const x of [.34,.48,.54,.87]){
    c.fillStyle=gradient(c,w*x,0,w*x+r*.55,0,'transparent',t.rayColor,'transparent')
    c.fillRect(w*x,0,r*.55,h)
  }
  c.restore()
  c.fillStyle=gradient(c,0,0,0,h,'#160d2600','#18092152','#11092499')
  c.fillRect(0,0,w,h)
  for(let i=0;i<30;i++){
    const a=r*(.025+i%5*.013)
    halo(c,w*((i*.618)%1),h*((i*.317)%1),a,a,t.dustColor+'29')
  }
}

// Cache scenery per drawing context, keeping only the current size and theme.
const scenery = new WeakMap()
export function drawBackground(c,w,h,timeSec=0,t=THEMES[0],shelfYs=[]) {
  if(w<=0||h<=0)return
  c.save()
  let cache=scenery.get(c)
  if(!cache || cache.t!==t || cache.w!==w || cache.h!==h){
    const layer=typeof OffscreenCanvas!=='undefined'?new OffscreenCanvas(w,h):c.canvas?.ownerDocument?.createElement('canvas')
    if(layer){
      layer.width=Math.ceil(w)
      layer.height=Math.ceil(h)
      studio(layer.getContext('2d'),w,h,t)
      cache={layer,w,h,t}
      scenery.set(c,cache)
    }
  }
  if(cache)c.drawImage(cache.layer,0,0,w,h)
  else studio(c,w,h,t)
  for(let i=0;i<45;i++){
    const p=(i*.731+timeSec*(.009+i%4*.003))%1
    c.globalAlpha=Math.sin(Math.PI*p)**2*.6
    const a=.55+i%4*.28
    oval(c,w*((i*.618)%1)+8*Math.sin(timeSec*.42+i),h*(1-p),a,a,t.dustColor)
  }
  c.globalAlpha=1
  const d=Math.max(9,Math.min(17,w*.024))
  for(const {y,left,right} of shelfYs){
    const span=right-left
    c.fillStyle=gradient(c,0,y,0,y+d*3,t.shelfShadow,'transparent')
    c.fillRect(left,y,span,d*3)
    c.fillStyle=gradient(c,0,y-d*.55,0,y+d,t.shelfFront,t.shelfTop,t.shelfFront,t.shelfShadow)
    c.beginPath()
    c.roundRect(left,y-d*.55,span,d*1.55,d*.35)
    c.fill()
    for(let i=1;i<24;i++){
      c.fillStyle=i%2?'#ffd69827':'#24091e38'
      c.fillRect(left+span*(i*.618%1)*.8,y+d*(i%9-4)*.103,span*(.05+.05*(i%4)),.7)
    }
    c.fillStyle=gradient(c,left,0,right,0,t.shelfFront,t.brassAccent,t.shelfTop,t.brassAccent,t.shelfFront)
    c.fillRect(left,y+d*.32,span,1.6)
    for(const x of [left+d,right-d])oval(c,x,y+d*.37,d*.19,d*.19,t.brassAccent,t.shelfShadow)
  }
  c.restore()
}

export function createFlaskGeometry(cx,cy,w,h) {
  const left=cx-w/2,right=cx+w/2,top=cy-h/2,bottom=cy+h/2
  const lipHeight=Math.min(w*.18,h*.08),neckHeight=lipHeight*1.9
  const innerTop=top+neckHeight,innerBottom=bottom-w*.1,innerW=w*.78
  return {cx,cy,w,h,left,right,top,bottom,innerLeft:cx-innerW/2,innerRight:cx+innerW/2,
    innerTop,innerBottom,innerW,innerH:innerBottom-innerTop,neckHeight,lipHeight,cornerRadius:w*.45}
}

function vessel(c,x,y,w,b) {
  c.beginPath()
  c.moveTo(x,y)
  c.lineTo(x,b-w/2)
  c.arc(x+w/2,b-w/2,w/2,Math.PI,0,true)
  c.lineTo(x+w,y)
}
export function clipFlaskInner(c,g) {
  vessel(c,g.innerLeft,g.top+g.lipHeight*.55,g.innerW,g.innerBottom)
  c.closePath()
  c.clip()
}
function body(c,g) {
  vessel(c,g.cx-g.cornerRadius,g.top+g.lipHeight*.55,g.cornerRadius*2,g.bottom)
}
export function drawFlaskShadow(c,g,liftAmount=0) {
  const p=unit(liftAmount)
  halo(c,g.cx,g.bottom,g.w*(.84-.29*p),g.w*(.14+.03*p),'rgba(16,4,24,'+(.85-.59*p)+')')
}
export function drawFlaskBack(c,g,state={}) {
  const {cx,cy,w,h,left,right,top,lipHeight:l}=g
  c.save()
  if(state.selected||state.completed||state.isValidTarget||state.pulse>0.01){
    const pulseAmt=unit(state.pulse||0)
    const a=pulseAmt>0.01
      ? .68*pulseAmt
      : state.completed ? .44+.1*Math.sin((state.timeSec||0)*4) : state.selected ? .54 : .3
    c.globalAlpha=a
    halo(c,cx,cy,w*(1.23+pulseAmt*.28),h*(.85+pulseAmt*.12),pulseAmt>0.01?'#7dffda':state.completed?'#ffbe19':state.selected?'#ffdf83':'#5fffe0')
    body(c,g)
    c.strokeStyle=pulseAmt>0.01?'#8effdf':state.isValidTarget&&!state.selected?'#78ffef':'#ffda70'
    c.lineWidth=w*(.085+pulseAmt*.06)
    c.stroke()
    c.globalAlpha=1
  }
  body(c,g)
  c.fillStyle=gradient(c,left,0,right,0,'#9edfff66','#ffeefe19','#c2ddff0d','#acbaff26','#ffe6ba66')
  c.fill()
  oval(c,cx,top+l*.42,w*.48,l*.4,'#140d285e','#fff1dada',w*.022)
  c.restore()
}

const motifs={
  circle:'M9 0A9 9 0 1 1-9 0A9 9 0 1 1 9 0',
  diamond:'M0-10 8 0 0 10-8 0Z',
  triangle:'M0-10 10 8-10 8Z',
  star:'M0-10 3-3 10-3 5 2 6 9 0 5-6 9-5 2-10-3-3-3Z',
  crescent:'M4-9A9.6 9.6 0 1 0 9 4Q-5 6 4-9',
  drop:'M0-11Q8-2 8 2A8 8 0 0 1-8 2Q-8-2 0-11',
  hex:'M-5-8H5L10 0 5 8H-5L-10 0Z M-3 0H3V2H-3Z',
  cross:'M-3-9H3V-3H9V3H3V9H-3V3H-9V-3H-3Z',
  wave:'M-10-4Q-5-10 0-5T10-6V-2Q5 3 0-1T-10 0Z M-10 4Q-5-2 0 3T10 2V6Q5 11 0 7T-10 8Z',
  leaf:'M-7 7Q-13-7 9-9Q10 11-5 9L4-4Z',
  bolt:'M1-10H9L2-2H8L-6 11-2 2H-9Z',
  ring:'M9 0A9 9 0 1 1-9 0A9 9 0 1 1 9 0M5 0A5 5 0 1 1-5 0A5 5 0 1 1 5 0',
  hourglass:'M-7-9H7L2 0L7 9H-7L-2 0Z',
  heart:'M0 9C-10 2-10-8-4-9C-1-9 0-6 0-5C0-6 1-9 4-9C10-8 10 2 0 9Z',
  crown:'M-9 7V-4L-4 1L0-8L4 1L9-4V7Z',
  spiral:'M0-9A9 9 0 1 1-8 4H-4A5 5 0 1 0 0-5A2.8 2.8 0 1 1-2.5 1.5H0Z'
}
const paths=new Map()
export const MYSTERY_COLOR = {
  id: -1,
  name: 'Mystery',
  base: '#2b2042',
  top: '#524074',
  mid: '#392b58',
  deep: '#19112b',
  rim: '#a991d4',
  glow: 'rgba(145, 114, 214, 0.32)',
  symbol: 'question',
};

export function drawLiquidSegment(c,x,y,w,h,color,options={}) {
  if(h<=0||w<=0)return
  c.save()
  c.fillStyle=gradient(c,x,0,x+w,0,color.deep,color.base,color.mid,color.base,color.deep)
  c.fillRect(x,y,w,h+.45)
  c.fillStyle=gradient(c,0,y,0,y+h,'#ffffff38','#ffffff00','#1605301f',color.top+'55')
  c.fillRect(x,y,w,h)
  c.fillStyle=color.rim+'94'
  c.fillRect(x,y,w,Math.min(h,.85))
  if(options.isMystery){
    // Subtle shimmering question mark(s) for concealed mystery layers
    const unitCount=Math.max(1,Math.round(options.units||1))
    const unitH=h/unitCount
    const fontSize=Math.max(9.5,Math.min(w*.52,unitH*.68))
    c.font=`900 ${fontSize}px 'Segoe UI', system-ui, sans-serif`
    c.textAlign='center'
    c.textBaseline='middle'
    for(let u=0;u<unitCount;u++){
      const cy=y+unitH*(u+0.5)
      c.fillStyle='rgba(12,6,24,0.55)'
      c.fillText('?',x+w/2+1,cy+1.2)
      c.fillStyle='#ffe28a'
      c.fillText('?',x+w/2,cy)
    }
    c.restore()
    return
  }
  const {seed=0,timeSec=0}=options
  for(let i=0;i<3;i++){
    const p=(timeSec*.16+i*.38+Math.abs(seed)*.173)%1
    const r=Math.min(w,h)*(.019+.013*i)*Math.sin(Math.PI*p)
    if(r>.3)oval(c,x+w*(i===1?.22:.75+.075*Math.sin(i+seed+p*3)),y+h*(1-p),r,r,'#ffffff28','#ffffff94',.65)
  }
  if(options.showSymbol && h>=8){
    const key=color.symbol
    if(!paths.has(key))paths.set(key,new Path2D(motifs[key]))
    const unitCount=Math.max(1,Math.round(options.units||1))
    const unitH=h/unitCount
    const isLight=[1,2,4,5,7,8,9,13,14,15].includes(color.id)
    const s=Math.min(w*.4,unitH*.48)/20
    for(let u=0;u<unitCount;u++){
      c.save()
      c.translate(x+w/2,y+unitH*(u+0.5))
      c.scale(s,s)
      c.lineWidth=2.6
      c.strokeStyle=isLight?'rgba(255,255,255,0.45)':'rgba(18,8,30,0.55)'
      c.stroke(paths.get(key))
      c.fillStyle=isLight?'#221130d9':'#fffaf0eb'
      c.fill(paths.get(key),'evenodd')
      c.restore()
    }
  }
  c.restore()
}
export function drawLiquidMeniscus(c,cx,y,w,color,options={}) {
  c.save()
  const ripple=unit(options.ripple||0), r=w*(.077+.017*ripple*Math.sin((options.timeSec||0)*18))
  oval(c,cx,y,w*.5,r,gradient(c,0,y-r,0,y+r,color.base,color.top,color.mid),color.rim,w*.019)
  oval(c,cx-w*.19,y-r*.18,w*.145,r*.22,'#ffffffce')
  if(ripple){
    c.globalAlpha=ripple
    oval(c,cx,y,w*(.44-.31*ripple),r*.64,null,color.rim,1)
  }
  c.restore()
}

export function drawFlaskFront(c,g,state={}) {
  const {cx,cy,w,h,left,right,top,bottom,lipHeight:l,innerH,innerBottom}=g
  const hasFilter=typeof state.filterColor==='number' && state.filterColor>=0
  const filterDef=hasFilter?LIQUID_PALETTE[state.filterColor%LIQUID_PALETTE.length]:null
  c.save()
  c.lineCap='round'
  body(c,g)
  c.strokeStyle=state.sealed?'#9ad8ff':filterDef?filterDef.top:gradient(c,left,0,right,0,'#fff3dd','#aadfffaa','#fffef8','#b6dcffd9','#ffda9a')
  c.lineWidth=w*(state.sealed||filterDef?.042:.028)
  c.stroke()
  if(filterDef){
    // Crystalline color-filter collar & center gem emblem (only accepts filterColor!)
    c.save()
    c.beginPath()
    c.roundRect(left-w*.03,top+l*1.08,w*1.06,l*.62,l*.31)
    c.fillStyle=gradient(c,left,0,right,0,filterDef.deep,filterDef.top,filterDef.mid,filterDef.deep)
    c.fill()
    c.strokeStyle=filterDef.rim
    c.lineWidth=Math.max(1.2,w*.022)
    c.stroke()
    if(state.isEmpty){
      const r=Math.max(9,w*.25)
      oval(c,cx,cy,r*1.12,r*1.12,'rgba(18, 12, 34, 0.78)',filterDef.top,1.8)
      c.save()
      c.translate(cx,cy)
      if(state.showSymbols){
        const key=filterDef.symbol
        if(!paths.has(key))paths.set(key,new Path2D(motifs[key]))
        const s=(r*.68)/10
        c.scale(s,s)
        c.fillStyle=filterDef.top
        c.fill(paths.get(key),'evenodd')
        c.strokeStyle=filterDef.rim
        c.lineWidth=1.5
        c.stroke(paths.get(key))
      } else {
        c.beginPath()
        c.moveTo(0,-r*.68); c.lineTo(r*.58,0); c.lineTo(0,r*.68); c.lineTo(-r*.58,0); c.closePath()
        c.fillStyle=gradient(c,0,-r*.68,0,r*.68,filterDef.rim,filterDef.top,filterDef.base,filterDef.deep)
        c.fill()
        c.strokeStyle=filterDef.rim
        c.lineWidth=1.2
        c.stroke()
      }
      c.restore()
    }
    c.restore()
  }
  if(state.sealed){
    // Frosted rune seal overlay on locked flask (Levels 81-100 sealed_flask / master_trial)
    c.save()
    clipFlaskInner(c,g)
    c.fillStyle='rgba(120, 195, 255, 0.22)'
    c.fillRect(left,top,w,h)
    c.strokeStyle='rgba(200, 238, 255, 0.45)'
    c.lineWidth=1.4
    c.beginPath()
    c.moveTo(left+w*.18,cy-h*.18); c.lineTo(right-w*.18,cy+h*.18)
    c.moveTo(right-w*.18,cy-h*.18); c.lineTo(left+w*.18,cy+h*.18)
    c.stroke()
    c.restore()
    // Crisp golden padlock badge in center
    const r=Math.max(10,w*.26)
    oval(c,cx,cy,r*1.12,r*1.12,'rgba(19, 27, 48, 0.88)','#8fd9ff',1.8)
    c.strokeStyle='#ffe28a'
    c.lineWidth=Math.max(1.8,r*.19)
    c.beginPath()
    c.arc(cx,cy-r*.22,r*.36,Math.PI,0)
    c.stroke()
    c.fillStyle='#ffe28a'
    c.beginPath()
    c.roundRect(cx-r*.48,cy-r*.16,r*.96,r*.72,r*.18)
    c.fill()
  }
  const y=top+l
  c.fillStyle=gradient(c,0,y,0,bottom,'#ffffffb0','#ffffff49','#ffffff22','#ffffff74')
  c.beginPath()
  c.moveTo(left+w*.15,y)
  c.lineTo(left+w*.235,y)
  c.quadraticCurveTo(left+w*.18,bottom-w*.39,left+w*.27,bottom-w*.2)
  c.quadraticCurveTo(left+w*.14,bottom-w*.32,left+w*.15,bottom-w*.58)
  c.fill()
  c.fillStyle=gradient(c,0,y,0,bottom,'#fff8d6b8','#fff6df22','#fffbdb9c')
  c.fillRect(right-w*.135,y,w*.028,bottom-y-w*.43)
  c.beginPath()
  c.arc(cx,bottom-w*.45,w*.38,.24*Math.PI,.67*Math.PI)
  c.strokeStyle='#efffffad'
  c.lineWidth=w*.036
  c.stroke()
  const cap=Math.max(4,Math.round(state.capacity||4))
  const midTick=Math.round(cap/2)
  for(let i=1;i<cap;i++){
    c.fillStyle=i===midTick?'#fffce2cc':'#fffce288'
    c.fillRect(right-w*(i===midTick?.28:.22),innerBottom-innerH*i/cap,w*(i===midTick?.15:.1),1.1)
  }
  c.beginPath()
  c.roundRect(left,top+l*.21,w,l*.82,l*.4)
  c.fillStyle=gradient(c,left,0,right,0,'#ffdc90bb','#ffffffa6','#aabbff2b','#eacdff52','#fff4c0cf')
  c.fill()
  c.strokeStyle=state.completed?'#ffcf52':'#ffead5ce'
  c.lineWidth=w*.021
  c.stroke()
  oval(c,cx,top+l*.42,w*.479,l*.375,null,'#fff9ec',w*.024)
  oval(c,left+w*.21,top+l*.64,w*.086,l*.132,'white')
  oval(c,right-w*.14,top+l*.28,w*.054,l*.115,'white')
  c.restore()
}

export function drawCork(c,g,progress=1) {
  const p=unit(progress)
  if(!p)return
  const {w,cx,top}=g
  c.save()
  c.globalAlpha*=unit(p*4)
  c.translate(cx,top-w*(.21+.94*(1-p)**3-.08*Math.sin(p*Math.PI*3)*(1-p)))
  c.scale(w,w)
  c.beginPath()
  c.moveTo(-.39,0)
  c.lineTo(.39,0)
  c.lineTo(.33,.38)
  c.quadraticCurveTo(0,.46,-.33,.38)
  c.closePath()
  c.fillStyle=gradient(c,-.39,0,.39,0,'#7f381a','#ffbc68','#d8863b','#9f5024','#602415')
  c.fill()
  for(let i=0;i<36;i++){
    oval(c,(i*.613%1-.5)*.64,.055+.31*(i*.373%1),.009+i%3*.005,.009,i%4?'#58220885':'#ffd599')
  }
  oval(c,0,0,.39,.083,gradient(c,0,-.08,0,.08,'#d38245','#ffcb79'),'#ffdf9a',.018)
  c.beginPath()
  c.moveTo(-.33,.37)
  c.quadraticCurveTo(0,.46,.33,.37)
  c.strokeStyle='#fff9e5ab'
  c.lineWidth=.036
  c.stroke()
  c.restore()
}

export function drawPourStream(c,x,y,u,v,color,thickness,timeSec=0) {
  if(thickness<=0)return
  const d=thickness
  c.save()
  c.lineCap='round'
  c.beginPath()
  c.moveTo(x,y)
  c.bezierCurveTo(u,y+(v-y)*.08,u,v-(v-y)*.68,u,v)
  for(const [width,ink] of [[1.55,color.glow],[0.92,color.mid],[.46,color.top],[.14,color.rim]]){
    c.lineWidth=d*width
    c.strokeStyle=ink
    c.stroke()
  }
  c.setLineDash([d*1.6,d*4.2])
  c.lineDashOffset=-timeSec*d*19
  c.lineWidth=d*.24
  c.strokeStyle='rgba(255,255,255,0.85)'
  c.stroke()
  c.setLineDash([])
  oval(c,u,v,d*1.15,d*.28,color.top,color.rim,.8)
  for(let i=0;i<5;i++){
    const p=(timeSec*1.9+i*.271)%1
    const r=d*.19*(1-p)
    oval(c,u+(i%2?1:-1)*d*(.38+1.6*p),v-d*(.9+i%3*.5)*3.8*p*(1-p),r,r*1.3,color.rim)
  }
  c.restore()
}

const glyphs={
  undo:'M9 5 3 11l6 6M3 11h11q7 0 7 8',
  extraTube:'M3 3h10M5 3v14a3 3 0 0 0 6 0V3M5 11h6m4 0h7m-3.5-3.5v7',
  skip:'M5 5v14l11-7ZM19 5v14',
  restart:'M4 4v6h6M4 10a8.5 8.5 0 1 1 1 7',
  soundOn:'M3 9h4l5-5v16l-5-5H3ZM16 8q4 4 0 8M19 5q6 7 0 14',
  soundOff:'M3 9h4l5-5v16l-5-5H3ZM16 9l6 6m0-6-6 6',
  symbols:'M3 7a4 4 0 1 0 8 0 4 4 0 1 0-8 0ZM17 3l5 8H12ZM12 13l5 4.5-5 4.5-5-4.5Z',
  sparkles:'M10 4Q11 12 18 13Q11 14 10 22Q9 14 2 13Q9 12 10 4ZM19 2v6m-3-3h6',
  trophy:'M6 3h12v5q0 7-6 7T6 8ZM6 5H2q0 7 5 7M18 5h4q0 7-5 7M12 15v5m-5 1h10',
  ad:'M5 4h14q3 0 3 3v10q0 3-3 3H5q-3 0-3-3V7q0-3 3-3ZM10 8l6 4-6 4Z',
  lang:'M2 12a10 10 0 1 0 20 0 10 10 0 1 0-20 0ZM2 12h20M12 2q-8 10 0 20 8-10 0-20Z',
  warning:'M10.3 4a2 2 0 0 1 3.4 0l8 14a2 2 0 0 1-1.7 3H4a2 2 0 0 1-1.7-3ZM12 9v5m0 3v.1',
  menu:'M4 6h16M4 12h16M4 18h16',
  musicOn:'M9 18V5l12-2v13M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0ZM21 16a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z',
  musicOff:'M9 18V5l12-2v13M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0ZM3 3l18 18',
  musicNext:'M5 5l9 7-9 7ZM16 5v14'
}
export const UI_ICONS=Object.fromEntries(Object.entries(glyphs).map(([name,d])=>[
  name,`<svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`
]))
