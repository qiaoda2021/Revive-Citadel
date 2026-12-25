// Citadel — motion edition. Canvas units: 1600×900. All timings in seconds.
const {createCanvas,Path2D,GlobalFonts}=require('@napi-rs/canvas')
const fs=require('fs'),cp=require('child_process'),{once}=require('events')
const shots=fs.readFileSync('shots.txt','utf8').trim().split(/\r?\n/).map(l=>l.split('|'))
const W=1920,H=1080,rate=60,film=createCanvas(W,H),ctx=film.getContext('2d')
let g=ctx
const pi=Math.PI,T=2*pi,{sin,cos,abs,max,min,sqrt,pow}=Math
const ink='#070f20',ice='#eff7ff',mint='#69efc6',blue='#83b5ff',gold='#ffce83',red='#ff8d7d',fog='#adc2d8',line='#38506d',paper='#fff5de',brown='#8b4424',navy='#0c1b31',muted='#7395b3'
const clamp=x=>min(1,max(0,x)), lerp=(a,b,v)=>a+(b-a)*v,fr=x=>x-Math.floor(x)
function sm(t,start=0,d=1){let v=clamp((t-start)/d);return v*v*(3-2*v)}
function ease(t,start=0,d=1){let v=clamp((t-start)/d);return v<.5?4*v*v*v:1-4*(1-v)**3}
function out(t,start=0,d=1){return 1-(1-clamp((t-start)/d))**3}
function a(c,v){return c.slice(0,7)+Math.round(clamp(v)*255).toString(16).padStart(2,'0')}
function grad(x,y,X,Y,...colors){let z=g.createLinearGradient(x,y,X,Y);colors.forEach((c,i)=>z.addColorStop(i/(colors.length-1),c));return z}
function group(x,y,o,s,r,f){if(o<.001||s<.001)return;g.save();g.translate(x,y);if(s!==1)g.scale(s,s);if(r)g.rotate(r);g.globalAlpha*=clamp(o);f();g.restore()}
function at(x,y,f){group(x,y,1,1,0,f)}
function fade(o,f){group(0,0,o,1,0,f)}
function shape(c,b,w=1.5){if(c){g.fillStyle=c;g.fill()}if(b){g.strokeStyle=b;g.lineWidth=w;g.stroke()}}
function box(x,y,w,h,r,c,b,d){if(w<=0||h<=0)return;g.beginPath();g.roundRect(x,y,w,h,min(w/2,h/2,r));shape(c,b,d)}
function ell(x,y,w,h,c,b,d){if(w<=0||h<=0)return;g.beginPath();g.ellipse(x,y,w,h,0,0,T);shape(c,b,d)}
function dot(x,y,r,c,b,d){ell(x,y,r,r,c,b,d)}
function arc(x,y,r,start,end,c,d=2){g.beginPath();g.arc(x,y,r,start,end);shape(null,c,d)}
function stroke(x,y,X,Y,c,w=2){g.beginPath();g.moveTo(x,y);g.lineTo(X,Y);shape(null,c,w)}
function poly(p,c,b,w){g.beginPath();for(let i=0;i<p.length;i+=2)g.lineTo(p[i],p[i+1]);if(c)g.closePath();shape(c,b,w)}
function path(p,c,b,w=2){let pa=new Path2D(p);if(c){g.fillStyle=c;g.fill(pa)}if(b){g.strokeStyle=b;g.lineWidth=w;g.stroke(pa)}}
function glow(x,y,r,c,o){let z=g.createRadialGradient(x,y,0,x,y,r);z.addColorStop(0,a(c,o));z.addColorStop(.38,a(c,o*.46));z.addColorStop(1,a(c,0));dot(x,y,r,z)}
let cache=new Map()
// Cache glyphs on transparent textures so animated layers move with subpixel sampling.
function txt(x,y,str,size=24,c=ice,align='center',weight=600,maxW=1400,family='Segoe UI'){
 if(!str)return
 let key=[str,size,c,weight,maxW,family].join('~'),v=cache.get(key)
 if(!v){
  const ratio=1.2, font=weight+' '+(size*ratio)+'px "'+family+'"'
  let h=createCanvas(1,1).getContext('2d');h.font=font
  const met=h.measureText(str),w=met.width,k=min(1,maxW*ratio/w),pad=Math.ceil(size*.28),bh=Math.ceil(size*ratio*1.9)
  let img=createCanvas(Math.ceil(w*k)+pad*2,bh);h=img.getContext('2d');h.font=font;h.fillStyle=c;h.scale(k,1)
  h.fillText(str,pad/k,bh/2+size*ratio*.345)
  v={img,w:w*k/ratio,pad:pad/ratio};cache.set(key,v)
 }
 let {img,w,pad}=v;g.drawImage(img,x-pad-(align=='center'?w/2:align=='right'?w:0),y-img.height/2.4,img.width/1.2,img.height/1.2)
}
function mono(x,y,s,size,c,align='center',mw=900){txt(x,y,s,size,c,align,600,mw,'Consolas')}
function brand(x,y,s,c){
 group(x,y,1,s,0,()=>{path('M-26 -24 L-15 -24 L-15 -14 L-6 -14 L-6 -28 L6 -28 L6 -14 L15 -14 L15 -24 L26 -24 L26 2 Q24 19 0 31 Q-24 19 -26 2 Z',c)
 path('M-6 10 L-6 0 Q0 -10 6 0 L6 10 L0 15 Z',ink)})
}
function mark(type,x,y,s,c){group(x,y,1,s,0,()=>{
 switch(type){
 case 'tick':poly([-10,0,-3,7,11,-8],null,c,3.6);break
 case 'x':stroke(-7,-7,7,7,c,3);stroke(-7,7,7,-7,c,3);break
 case 'person':dot(0,-6,5,null,c,2.5);path('M-10 9 C-10 -2 10 -2 10 9Z',null,c,2.5);break
 case 'shop':path('M-9 0V10H9V0 M-12 -2L-8 -10H8L12 -2Q8 4 4 -2Q0 4 -4 -2Q-8 4 -12 -2Z M-3 10V4H3V10',null,c,2.2);break
 case 'file':path('M-8 11 V-11H3L8 -6V11Z M-4 -1 H4 M-4 4H2',null,c,2.1);break
 case 'code':poly([-6,-6,-12,0,-6,6],null,c,2.5);poly([6,-6,12,0,6,6],null,c,2.5);stroke(-3,10,3,-10,c,2.4);break
 case 'search':dot(-2,-2,8,null,c,2.6);stroke(4,4,11,11,c,3.4);break
 case 'lock':box(-9,-1,18,13,3,null,c,2.5);arc(0,-2,6,pi,T,c,2.6);dot(0,5,2,c);break
 case 'clock':dot(0,0,10,null,c,2.5);poly([0,-6,0,0,4,2],null,c,2.3);break
 case 'shield':path('M-10 -7L0 -11L10 -7V1Q9 8 0 12Q-9 8 -10 1Z',null,c,2.3);mark('tick',0,0,.5,c);break
 case 'sync':arc(0,0,10,-.6,pi*1.43,c,2.5);poly([-7,-11,0,-10,-3,-4],null,c,2.5);break
 case 'cart':path('M-12 -9H-9L-6 4H7L11 -5H-8',null,c,2.3);dot(-5,9,2,c);dot(6,9,2,c);break
 case 'pulse':poly([-12,0,-6,0,-2,-9,2,10,6,0,12,0],null,c,2.5);break
 case 'copy':box(-5,-5,15,16,2,null,c,2.2);path('M-10 5V-10H4',null,c,2.2);break
 case 'alert':poly([-11,9,0,-11,11,9,-11,9],null,c,2.2);stroke(0,-3,0,1,c,2);dot(0,5,1.4,c);break
 default:brand(0,0,.4,c)
 }
})}
function pulse(x,y,t,c,r=6){let v=fr(t);dot(x,y,r+v*r*3,null,a(c,.65*(1-v)),2);dot(x,y,r,c)}
function badge(x,y,w,s,c,ic){box(x-w/2,y-23,w,46,23,a(c,.105),a(c,.35),1.3);if(ic)mark(ic,x-w/2+26,y,1,c);mono(x+(ic?12:0),y,s,20,c,'center',w-(ic?55:24))}
// Packets travel along the visible path between edges, not between hidden centers.
function flow(x,y,X,Y,v,c,t,speed=.55){
 let p=clamp(v);stroke(x,y,X,Y,a(fog,.27),2.2)
 if(p<=0)return
 stroke(x,y,lerp(x,X,p),lerp(y,Y,p),a(c,.68),3)
 for(let i=0;i<2;i++){let u=fr(t*speed+i*.5);if(u>p)continue
 let q=max(0,u-.18),ex=lerp(x,X,u),ey=lerp(y,Y,u),sx=lerp(x,X,q),sy=lerp(y,Y,q)
 let o=sm(u,0,.09)*(1-sm(u,p-.1,.1));stroke(sx,sy,ex,ey,grad(sx,sy,ex,ey,a(c,0),a(c,o)),6);dot(ex,ey,4.5*o,c)}
 if(p<1)dot(lerp(x,X,p),lerp(y,Y,p),5,c)
}
function orbit(x,y,r,t,c=blue,op=1){
 fade(op,()=>{dot(x,y,r,null,a(c,.22),1.3)
 for(let i=0;i<3;i++){let b=i*T/3+t*.32;arc(x,y,r,b-.42,b,a(c,.58),2.4);dot(x+r*cos(b),y+r*sin(b),4,c)}
 })
}
const layer=createCanvas(W,H),lg=layer.getContext('2d'),bg=createCanvas(W,H)
function background(){
 g=bg.getContext('2d');g.scale(1.2,1.2)
 box(0,0,1600,900,0,grad(0,0,1380,800,'#070e1b','#09182c','#061020'))
 glow(1100,326,745,'#2959ac',.41);glow(1560,675,690,'#138477',.21);glow(150,50,500,'#1b5165',.14)
 for(let j=0;j<31;j++){
  g.beginPath();g.moveTo(25*j-370,950);g.bezierCurveTo(730+j*20,780-j*8,1380-j*8,925-j*15,1800,-40+j*24);shape(null,a(blue,.034),1.2)}
 for(let x=48;x<1600;x+=42)for(let y=92;y<818;y+=42)dot(x,y,1,a(fog,.15*sm(x,300,600)))
 // Subtle grain keeps the soft gradient smooth in H.264.
 let im=g.getImageData(0,0,W,H),d=im.data,seed=19
 for(let i=0;i<d.length;i+=4){seed=seed*16807%2147483647;let z=(seed/2147483647-.5)*3;d[i]+=z;d[i+1]+=z;d[i+2]+=z}
 g.putImageData(im,0,0);g=ctx
}
background()
function ambient(t){
 for(let j=0;j<45;j++){
 let h=fr(j*.618+t*(.022+.008*sin(2*j))),x=592+1008*fr(j*.413)+58*sin(j+t*.2),y=780-h*720
 dot(x,y,1+j%4*.44,a(j%2?mint:blue,.34*sin(pi*h)**2))}
}
function card(x,y,w,h,r=28,hi=line,fill=null){
 box(x+2,y+14,w,h,r,a(ink,.21));box(x,y,w,h,r,fill||grad(x,y,x+w,y+h,'#193452','#102540','#0b1e35'),hi,1.7)
}
function dial(x,y,r,t,c,icon){
 dot(x,y,r+12,a(c,.065),a(c,.28),1.4)
 dot(x,y,r,grad(x-r,y-r,x+r,y+r,'#1d3955',navy),a(c,.68),2)
 arc(x,y,r+6,t,t+1.35,c,3.3);mark(icon,x,y,r/21,c)
}
function intro(t,start,fn,d=.95,dx=0,dy=45){let u=out(t,start,d);group((1-u)*dx,(1-u)*dy,sm(t,start,d*.74),1,0,fn)}

function barcode(x,y,w,h,c){
 for(let i=0;i<53;i++){if((i*13)%17<9)box(x+i*w/53,y,w/53*.86,h,0,c)}
}
function receipt(x,y,s,r,t,flag){
 group(x,y,1,s,r,()=>{
 box(-103,-127,216,279,12,a(ink,.32))
 box(-108,-138,216,270,10,paper)
 for(let i=0;i<15;i++)poly([-106+i*14,129,-99+i*14,140,-92+i*14,129],paper)
 mono(0,-104,'CORNER COFFEE',19,brown);stroke(-85,-80,85,-80,a(brown,.38))
 txt(0,-44,'Order 042',32,ink)
 for(let i=0;i<3;i++){box(-82,-8+i*22,[72,102,62][i],7,3,'#e4ccb2');box(52,-8+i*22,29,7,3,'#e4ccb2')}
 barcode(-80,72,160,30,ink)
 if(flag){let y=-117+224*(.5-.5*cos(t*1.7));box(-110,y-18,220,36,1,grad(0,y-18,0,y+18,a(mint,0),a('#20af94',.4),a(mint,0)));stroke(-108,y,108,y,'#17b594',2.3)}
 })
}
function cup(t){
 ell(20,24,123,114,a('#4c1809',.33));dot(0,0,122,grad(-100,-100,110,85,paper,'#ddae79'));dot(0,0,106,null,a(brown,.26),1.6)
 dot(4,9,84,a('#502011',.21))
 group(0,0,1,1,.39,()=>{box(55,-18,64,36,18,paper);box(64,-9,46,18,10,'#cba77d')})
 dot(0,0,82,'#fffcf1');dot(0,0,72,grad(-36,-66,60,63,'#5b2412','#b76536','#e2a25c'))
 arc(0,0,66,t*.4,t*.4+3.9,a(paper,.5),2)
 for(let j=0;j<12;j++){let b=j*2.4;dot(60*cos(b),60*sin(b),.7+j%3*.65,a(paper,.58))}
 group(0,0,1,.95,-.26+.05*sin(t),()=>{
 path('M0 50 C-6 38 -58 8 -45 -12 Q-26 -32 0 9 Q26 -32 45 -12 C58 8 6 38 0 50Z',paper)
 path('M0 36 C-10 15 -38 4 -34 -9 Q-20 -20 0 8 Q20 -20 34 -9 C38 4 10 15 0 36Z','#ba713e')
 path('M0 24 C-8 6 -39 -4 -31 -23 Q-20 -39 0 -15 Q20 -39 31 -23 C39 -4 8 6 0 24Z',paper)
 stroke(0,-12,0,54,paper,3)
 })
 for(let j=0;j<3;j++){
 let q=fr(t*.36+j/3),x=-50+j*46+8*sin(t+j),y=-46-125*q
 group(x,y,.7*sin(pi*q),1,0,()=>path('M0 12 C-20 -8 17 -13 1 -40',null,paper,4))}
}
function store(n,t){
 const fail=n==14,last=n==27,v=sm(t,4.6,.95),co=fail?red:mint
 orbit(0,0,300,t,co,.6);orbit(0,0,330,-.74*t,blue,.4)
 let b=sin(t*.97),u=out(t,.2,1.8)
 group(53+36*u,8+b*9,1,1,.14+.09*u+.02*b,()=>{
 box(-174,-240,348,480,22,'#c07949')
 for(let i=0;i<48;i++)stroke(-160+i*6.7,-222,-160+i*6.7,221,a(paper,.15),2)
 })
 group(-14+10*b,-3+8*cos(t*.98),1,.95+.05*u,-.1+.075*u+.024*sin(t*.8),()=>{
 box(-208,-257,428,531,24,a(ink,.34));box(-213,-268,426,532,22,paper)
 mono(-178,-222,fail?'TEST COPY':'CORNER COFFEE',22,brown,'left');mono(174,-222,'#042',22,brown,'right')
 box(-185,-186,370,275,15,grad(-140,-180,146,87,'#ee9659','#b84624'))
 g.save();g.beginPath();g.rect(-185,-184,370,270);g.clip()
 for(let i=0;i<8;i++)dot(-40+8*b,-48,100+25*i+12*sin(t*.85),null,a(paper,.22),2)
 group(0,-46+9*sin(1.25*t),u,.76+.24*u+.024*sin(t*.98),-.38*(1-u)+.1*cos(t*.69),()=>cup(t))
 g.restore()
 txt(-178,125,'House blend',29,ink,'left',700);mono(174,125,'× 1',22,brown,'right')
 box(-184,164,368,70,13,ink)
 fade(v,()=>box(-184,164,368,70,13,co))
 fade(1-sm(t,4.5,.45),()=>txt(0,198,last?'Private order':'Checkout',26,ice))
 group(0,15*(1-v),sm(t,4.95,.55),1,0,()=>{mark(fail?'x':last?'lock':'tick',-94,199,1.1,ink);txt(19,198,fail?'Test failed':last?'Owner only':'Store live',26,ink)})
 let p=fr((t+.1)*.285)
 if(p<.9){g.save();g.beginPath();g.roundRect(-184,164,368,70,13);g.clip();let x=-276+650*p/.9;box(x-70,159,140,83,1,grad(x-70,0,x+70,0,a(ice,0),a(ice,.2),a(ice,0)));g.restore()}
 })
 let k=out(t,2.6,2)
 group(250+19*sin(t*.75),104+24*cos(t*.92)+70*(1-k),k,.65*k,.24+.04*sin(t),()=>receipt(0,0,1,0,t,false))
 let m=sm(t,4.92,.65)
 group(-223,135+22*sin(t*1.3)-48*m,m,.82+.18*m,0,()=>{dot(0,0,52,a(ink,.34));dot(0,-5,51,co);mark(fail?'x':last?'lock':'tick',0,-5,2.25,ink);arc(0,-5,60,t*1.35,t*1.35+2.5,co,3)})
}
function access(n,t){
 let shop=n==7,deny=shop||n==16
 let xx=-200+8*sin(.91*t)
 orbit(xx,0,171,t,blue,.64)
 if(shop){dial(xx,0,81,.8*t,mint,'shop');txt(xx,128,'Shop',30)}
 else receipt(xx,0,1+.035*sin(t*1.1),-.05+.036*cos(t),t,true)
 for(let i=0;i<2;i++){
  let y=i?142:-142,col=i?red:mint,u=sm(t,i?4.39:.36,1.9),st=sm(t,i?5.92:1.8,.7)
  let end=i&&deny?25:100,beg=xx+106,yy=y*.51
  let startX=lerp(beg,100,(end-beg)/(100-beg)),endY=lerp(yy,y,(end-beg)/(100-beg))
  fade(.23+.77*u,()=>flow(shop?100:beg,shop?y:yy,shop?(i?25:beg):startX,shop?(i?endY:yy):endY,u,col,t+i*.7,.42))
  if(i&&deny){fade(st,()=>{dot(25,endY,26,ink,col,2);mark('x',25,endY,1.35,col);dot(25,endY,30+fr(t*.81)*16,null,a(red,.54*(1-fr(t*.81))),1.7)})}
  let h=out(t,i?3.75:0,1.2)
  group(214+32*(1-h),y,.24+.76*h,1,0,()=>{
   card(-114,-98,250,196,25,a(col,.25+.5*st))
   dial(10,-43,28,t*.8+i,col,shop?(i?'alert':'person'):'person')
   txt(10,17,shop?(i?'Flagged traffic':'Customers'):(i?'Other shopper':'Owner'),24,ice)
   fade(1-st,()=>{for(let j=0;j<3;j++)dot(-5+j*15,59+4*sin(t*4-j),3.4,muted)})
   group(10,60+10*(1-st),st,1,0,()=>{
    mono(0,0,i&&deny?'BLOCKED':shop?'ALLOWED':'VISIBLE',20,col)
   })
  })
 }
}
function ring(n,t){
 let introFilm=n==4,items=introFilm?['Find','Repair','Verify','Monitor']:['First scan','Patrol','Event','Review'],icons=introFilm?['search','code','shield','pulse']:['search','clock','alert','file']
 let r=211+6*sin(t*.99),p= (t-.4)*.64,angle=-pi*.76+p
 dot(0,0,r+56,null,a(blue,.16),1.5)
 for(let j=0;j<84;j++){let b=j*T/84+t*.08,d=r+37;stroke(d*cos(b),d*sin(b),(d+(j%7?5:13))*cos(b),(d+(j%7?5:13))*sin(b),a(blue,.42),1.6)}
 orbit(0,0,r,t*1.25,mint,.83)
 for(let j=0;j<35;j++)arc(0,0,r,angle-j*.036-.04,angle-j*.036,a(mint,1-j/35),4)
 dot(r*cos(angle),r*sin(angle),7,ice)
 glow(0,0,186,mint,.18)
 if(introFilm){group(0,0,1,1+.05*sin(t*1.8),0,()=>{brand(0,0,2.6,mint);orbit(0,0,115,-t,blue)})}
 else{
  for(let j=1;j<=3;j++)dot(0,0,41*j,null,a(mint,.28),1.5)
  stroke(0,-125,0,125,a(mint,.25));stroke(-125,0,125,0,a(mint,.25))
  let b=t*1.37;for(let k=0;k<36;k++){g.beginPath();g.moveTo(0,0);g.arc(0,0,122,b-.029*(k+1),b-.029*k);shape(a(mint,.44*(1-k/36)))}
  stroke(0,0,122*cos(b),122*sin(b),mint,3)
  for(let k=0;k<4;k++){let q=2.4*k+1.1,l=55+13*k;pulse(l*cos(q),l*sin(q),t*.76+k*.3,k==2?gold:mint,5)}
 }
 for(let i=0;i<4;i++){
  let b=-.75*pi+i*pi/2,h=out(t,i*.48,1),y=r*sin(b)
  group(r*cos(b),y,.17+.83*h,.85+.15*h,0,()=>{
  let u=(1+cos(angle-b))*.5,c=i==2&&!introFilm?gold:mint
  dial(0,0,39,t+i,c,icons[i]);txt(0,79,items[i],25,ice)
  dot(0,0,61,null,a(c,.78*u**9),2.4)
  })
 }
}

const sets={
 3:[['Firewall','Block requests','shield',blue],['Scanner','Flag risks','search',gold],['Who repairs it?','Still open','code',red]],
 5:[['Selected site','Corner Coffee','shop',mint],['SSH access','Read only','lock',blue],['Other sites','Excluded','x',red]],
 9:[['Receipt page','Alert','alert',red],['Access log','Compare','file',gold],['Test copy','Reproduce','copy',mint]],
 12:[['Before','Signed in','person',red],['Proposed','Owns order','lock',mint],['Live shop','No change','shop',blue]],
 13:[['Syntax','Pass','code',mint],['Dependencies','Pass','copy',mint],['Risk patterns','Pass','search',mint]],
 17:[['Three checks','Passed','tick',mint],['Peak hours','High risk','clock',gold],['Release','Ask owner','person',gold]],
 20:[['Evidence','Saved','file',blue],['Change','Recorded','code',mint],['Recovery','Rolled back','sync',gold]],
 21:[['Workflow demo','Ready','tick',mint],['Prototype','In progress','code',gold],['Live pilot','Not started','clock',fog]],
 24:[['Recall','≥ 85%','search',mint],['False alarms','≤ 15%','alert',gold],['Rollback success','100%','sync',blue]],
 26:[['Site check','999','shield',blue],['Monthly','299','clock',mint],['Annual','2,999','clock',blue]]}
function ruleEdit(t){
 let u=sm(t,2.2,2.2),live=sm(t,5,1.6)
 orbit(0,0,278,t,blue,.42)
 card(-292,-233,584,411,28)
 mono(-247,-185,'AI PROPOSAL    /    COPY',21,blue,'left')
 mark('code',236,-185,1.5,blue)
 stroke(-246,-143,246,-143,line)
 group(0,40*(1-u),1,1,0,()=>{
  box(-244,-107,488,92,13,a(blue,.087))
  mark('person',-194,-61,1.52,blue);txt(-143,-62,'Signed in',30,ice,'left')
  mark('tick',198,-61,1.3,blue)
 })
 group(0,(1-u)*19,u,1,0,()=>{
  box(-244,24,488,92,13,a(mint,.095),a(mint,.57),1.4)
  mark('lock',-194,70,1.37,mint);txt(-143,69,'Owns this order',30,mint,'left')
  stroke(184,69,212,69,mint,3.7);stroke(198,55,198,83,mint,3.7)
  box(-32,-13,64,34,8,'#245065');mono(0,4,'AND',18,ice)
 })
 let h=fr(t*.22),x=lerp(-225,225,h)
 stroke(-225,147,x,147,a(mint,.35*sin(pi*h)),2);dot(x,147,4.5*sin(pi*h),mint)
 group(0,246-18*live,live,1,0,()=>{badge(0,0,330,'LIVE CODE UNCHANGED',blue,'shop')})
}
function approval(t){
 let u=sm(t,2.75,1.88),w=sm(t,4.72,1.73)
 let R=150
 for(let i=0;i<60;i++){
  let b=i*pi/30,r=i%5===0?R-18:R-7
  stroke(r*cos(b),r*sin(b),R*cos(b),R*sin(b),i%5===0?ice:muted,i%5?1.6:3.5)}
 orbit(0,0,171,t,blue)
 arc(0,0,188,-pi*.5,-pi*.5+2.43*u,gold,7)
 let b=-2.5+t*.23+u*1.25
 stroke(0,0,69*cos(b*.24+2.2),69*sin(b*.24+2.2),ice,9)
 stroke(0,0,104*cos(b),104*sin(b),gold,5)
 dot(0,0,11,gold)
 for(let i=0;i<3;i++){
  let k=out(t,i*.54,1)
  group(-77+i*77,-233+23*(1-k),k,k,0,()=>{dot(0,0,26,mint);mark('tick',0,0,1.25,ink)})
 }
 group(127,113+44*(1-u),u,1,-.08,()=>{box(-114,-34,228,68,14,gold);mono(0,-1,'PEAK HOURS',25,ink)})
 group(0,280-w*42,w,1,0,()=>{badge(0,0,354,'OWNER APPROVAL NEEDED',gold,'person')
  arc(-150,0,19,t*1.2,t*1.2+1.7,gold,2)})
}


function stack(n,t){
 if(n===12)return ruleEdit(t)
 if(n===17)return approval(t)
 let info=sets[n],isFile=n==9||n==20,isNum=n==24||n==26,review=n==13,rule=n==12
 let gaps=isFile?112:144
 if(isFile){
 group(0,0,1,1,-.072+.02*sin(t*.9),()=>box(-289,-245,578,522,34,a(blue,.16),a(blue,.32),1.5))
 card(-297,-267,594,532,28)
 mono(-252,-214,n==9?'ORDER 042   /   REVIEW':'ORDER 042   /   AUDIT',20,fog,'left')
 barcode(151,-231,95,28,fog)
 stroke(-250,-165,250,-165,line,1.5)
 fade(sm(t,6.1,1.1),()=>{pulse(-233,209,t*.78,gold);mono(-207,209,n==9?'VERIFY BEFORE REPAIR':'OPEN   /   RECHECK REQUIRED',19,gold,'left')})
 }else{
  orbit(0,0,281,.88*t,blue,.42)
  if(!isNum)orbit(0,0,252,-t*.64,mint,.33)
  if(n==26)mono(240,-242,'CNY   /   PER SITE',20,fog,'right')
  if(n==24)mono(268,-242,'STUDY TARGETS',20,gold,'right')
 }
 const times=({3:[0,1.9,4.8],5:[0,4.12,6.15],9:[0,3.63,5.93],12:[0,1.95,5],17:[0,3.1,5.74],21:[0,4,6.5],24:[0,4.15,6.49],26:[0,2.2,3.3]})[n]||[0,2.39,5.12]
 const focus=sm(t,times[1]-.2,1.1)+sm(t,times[2]-.22,1.2)-(n==26?sm(t,4.9,1.16):0)
 for(let i=0;i<3;i++){
  let [l,r,ic,c]=info[i],ty=times[i],u=t-ty,v=out(t,i*.23,1.25),p=sm(u,.05,1.08),q=sm(u,review?1.4:.85,.75)
  let sel=1-abs(i-focus);sel=max(0,sel)
  let y=(i-1)*gaps+(isFile?6:0),w=isFile?252:297
  group((1-v)*76+(isFile?0:12-24*sel),y+sin(t*1.25+i)*3,v*(.55+.45*p),1,0,()=>{
   if(isFile)stroke(-w,55,w,55,a(fog,.21),1.2)
   else{
    card(-w,-59,w*2,118,22,a(c,.21+.52*sel),grad(-w,-50,w,55,'#173554','#11263e'))
    box(-w,-26,5,52,2,a(c,.34+sel*.66))
   }
   let cx=-w+(isFile?29:60)
   dot(cx,0,29,a(c,.12))
   mark(ic,cx,0,1.27,c)
   arc(cx,0,35,t*1.44+i,t*1.44+i+.5+2.35*sel,a(c,.4+.52*sel),2.7)
   txt(cx+51,0,l,rule?26:28,ice,'left',600,isFile?202:256)
   let X=w-(isFile?2:35)
   fade((1-q),()=>{
    for(let j=0;j<3;j++)dot(X-8-16*j,5*sin(t*3+j),3.8,c)
   })
   group(25*(1-q),0,q,1,0,()=>{
    if(review){mark('tick',X-86,0,1.05,c)}
    if(n==26)mono(X-114,1,'CNY',17,c,'right')
    txt(X,-1,r,isNum?39:26,c,'right',700,isFile?148:188)
   })
   let wv=sm(u,.05,2.32)
   if(wv>0&&wv<1){
    let x=lerp(-w+16,w-16,wv)
    stroke(-w+16,48,x,48,a(c,.72*sin(pi*wv)),2.4);dot(x,48,4.5*sin(pi*wv),c)}
  })
 }
 let foot=({3:['REPAIR NEEDED','alert',red],5:['LIMITED SCOPE','lock',blue],12:['TEST COPY ONLY','copy',blue],13:['NEXT: CHECKOUT','cart',mint],17:['HUMAN APPROVAL','person',gold],21:['IN DEVELOPMENT','code',gold],24:['NOT MEASURED','file',gold],26:['DEMAND UNTESTED','search',gold]})[n]
 if(foot)intro(t,n==26?6.28:7.56,()=>badge(0,263,246,foot[0],foot[2],foot[1]),1.07,0,21)
}
function route(n,t){
 let isTest=n==23,fail=n==15,items=shots[n-1][2].split(','),icons=({6:['person','cart','file'],11:['shop','copy','lock'],15:['x','code','tick'],23:['code','search','shield']})[n]
 if(isTest)items=['Code only','Code + scan','Full workflow']
 let col=[fail?red:blue,gold,mint]
 let v1=sm(t,1.82,2),v2=sm(t,4.43,2.06)
 const foot=({6:'Baseline for future tests',11:'Live version unchanged',15:'Repeat checks 1 and 2',23:'Blind review of all three approaches'})[n]
 at(800,438,()=>{
  if(!isTest){
   flow(-329,0,-84,0,v1,col[1],t,.42)
   flow(84,0,329,0,v2,col[2],t+.2,.42)
  }else{
   for(let i=0;i<3;i++)flow((i-1)*410,75,(i-1)*410,168,sm(t,4.9+i*.28,1.75),col[i],t,.5)
  }
  for(let i=0;i<3;i++){
   let c=col[i],x=(i-1)*410,b=i==0?0:i==1?2.6:5.33,k=sm(t,b,1.13),v=out(t,.1+i*.25,.9)
   group(x,36*(1-v),v*(.48+.52*k),1,0,()=>{
    let h=1+.07*sin(t*1.4-i)
    dot(0,0,99*h,null,a(c,.14+.22*k),1.5)
    dial(0,0,62,t+i,c,icons[i])
    txt(0,isTest?-124:133,items[i],35,ice)
    if(!isTest)mono(0,-122,'0'+(i+1),22,c)
    else mono(0,205,['A','B','C'][i],23,c)
    let q=sm(t,b+.22,2.5);dot(0,0,82+60*q,null,a(c,.56*sin(pi*q)),2)
   })
  }
  if(isTest){let s=sm(t,5.36,1.74);stroke(-410*s,168,410*s,168,a(fog,.68),2)}
  intro(t,isTest?6.4:6.94,()=>{let y=isTest?258:238;mark(isTest?'search':fail?'sync':'tick',-217,y,1.2,mint);txt(14,y,foot,25,mint,'center',600,399)},1.15,0,18)
 })
}
function matrix(n,t){
 if(n==22){
  let size=60
  for(let i=0;i<30;i++){
   let x= (i%10-4.5)*size,y=(Math.floor(i/10)-1)*size,col=i<20?gold:mint,atime=i<20?.45+i*.185:4.92+(i-20)*.32,u=out(t,atime,.91)
   box(x-24,y-24,48,48,10,a(blue,.07),a(fog,.25))
   group(x,y+13*(1-u),u,.57+.43*u,0,()=>{box(-24,-24,48,48,10,col);mark(i<20?'alert':'tick',0,0,1.18,navy)})
  }
  intro(t,0,()=>{txt(-170,-175,'20',69,gold);txt(-57,-170,'seeded',29,ice)})
  intro(t,4.66,()=>{txt(96,-175,'10',69,mint);txt(202,-170,'clean',29,ice)})
  intro(t,2.55,()=>badge(0,190,279,'8 ISSUE TYPES',gold,'alert'))
 }else{
  orbit(0,-22,263,t,blue,.6)
  for(let j=0;j<5;j++){
   let x=(j-2)*134,r=out(t,.3+j*.41,1.2)
   group(x,-142+32*(1-r),r,.8+.2*r,0,()=>{
    dial(0,0,37,t+j,j<3?mint:blue,'shop')
    let v=sm(t,3+j*.18,1.45)
    flow(0,51,0,121,v,j<3?mint:blue,t+.3*j)
    for(let k=0;k<10;k++){
     let u=sm(t,3.7+.24*k+.21*j,.64)
     box(-32+36*(k%2),129+Math.floor(k/2)*25,28,19,4,a(j<3?mint:blue,.15+.79*u))}
   })
  }
  intro(t,1.2,()=>txt(0,-252,'3–5 studios',32))
  intro(t,3.18,()=>txt(0,166,'10+ sites each',30))
  intro(t,6.8,()=>badge(0,245,256,'COPIES ONLY',gold,'copy'))
 }
}
function versions(s){
 let sel=sm(s,4.8,.78)-sm(s,15.03,.82),bad=sm(s,12.65,1.06)
 let yy=-141+282*sel
 orbit(-205,0,142,s,blue,.52)
 flow(-142,0,-36,0,1,blue,s,.49)
 dial(-205,0,58,s*.5,blue,'pulse')
 txt(-205,106,'Live traffic',27)
 for(let i=0;i<2;i++){
 let y=282*i-141,op=i?sel:1-sel,c=i&&s>13?red:mint
 stroke(-36,0,75,y,a(blue,.17),2)
 fade(op,()=>flow(-36,0,75,y,1,i&&s>13?gold:mint,s,.66))
 let health=i?bad:0
 at(215,y,()=>{
 card(-139,-110,278,220,25,a(i&&s>13?red:mint,.22+.54*max(op,health)))
 txt(-104,-68,'Version '+(i?'B':'A'),29,ice,'left')
 fade(op,()=>pulse(99,-68,s*.79,c,6))
 g.save();g.beginPath();g.rect(-108,-35,216,77);g.clip()
 let phase=s*62+i*80
 for(let j=0;j<2;j++){
 g.beginPath()
 for(let q=-130;q<=128;q+=1.5){let v=fr((q-phase)/93);let p=Math.exp(-((v-.46)**2)/.002)*30-Math.exp(-((v-.55)**2)/.002)*16+5*Math.exp(-((v-.3)**2)/.003)
 let Y=-p*(1-health)+4*sin(q*.11+s*3)*health;g.lineTo(q,Y)}
 shape(null,a(j?red:op>.2?mint:muted,j?health:1-health),3.3)}
 g.restore()
 fade(1-op,()=>mono(0,65,i&&s>13?'OFFLINE':'STANDBY',21,i&&s>13?red:fog))
 fade(op*(1-health),()=>mono(0,65,'LIVE',21,mint))
 fade(op*health,()=>mono(0,65,'CHECK FAILED',21,red))
 })
 }
 dot(-36,0,17,ink,blue,2.4)
 let theta=Math.atan2(yy,111)
 stroke(-36,0,-36+44*cos(theta),44*sin(theta),ice,5);dot(-36,0,6,ice)
 let states=[[.38,4.76,'BACKUP SAVED','copy',blue],[5.18,11.97,'B ONLINE','tick',mint],[12.52,15.45,'CHECK FAILED','alert',red],[15.6,21,'BACK ON A','sync',mint]]
 for(let [b,e,k,ic,c] of states){let v=sm(s,b,.79)*(1-sm(s,e-.5,.5));group(-153,216+(1-v)*12,v,1,0,()=>badge(0,0,248,k,c,ic))}
}

const wide=[6,11,15,23]
const topics=['','Open for /business.','One order./Two viewers.','Who fixes/the code?','Citadel','The owner/sets limits.','Map the customer journey','Protect the/live store.','When does/it check?','An alert is/a clue.','Repeat the/problem.','Keep the live site separate','A smaller/change.','Read the/code.','Test the/checkout.','Back to repair','Replay the/test.','Who can/approve?','Switch/versions.','What if/B fails?','Leave a/record.','Where we/stand.','30 test/sites.','A fair comparison','What counts/as success?','Start with/web studios.','Who pays?','Back to/the shop.']
const stages=['','THE PROBLEM','THE PROBLEM','THE PROBLEM','THE IDEA','SITE PROTECTION','SITE PROTECTION','SITE PROTECTION','SITE PROTECTION','REPAIR LAB','REPAIR LAB','REPAIR LAB','REPAIR LAB','REPAIR LAB','REPAIR LAB','REPAIR LAB','REPAIR LAB','RELEASE','RELEASE','RELEASE','RELEASE','VALIDATION','VALIDATION','VALIDATION','VALIDATION','BUSINESS MODEL','BUSINESS MODEL','VISION']
function title(n,t){
 const isWide=wide.includes(n),isHero=n==4
 let tag=n<4?'SHOP SCENARIO':n<9?'DESIGN MODEL':n<21?'SIMULATION':['PROJECT STATUS','PLANNED STUDY','PLANNED STUDY','TARGETS ONLY','PILOT PLAN','PROPOSED PRICING','DESIGN GOAL'][n-21]
 if([13,14,16].includes(n))tag+='   /   CHECK 0'+({13:1,14:2,16:3})[n]
 let co=n>=21&&n<=26?gold:mint
 let lines=topics[n].split('/'),op=1-sm(t,9.46,.54)
 if(n==27)op=1
 let o=sm(t,.03,.54)*op,x=isWide?800:98,y=isWide?145:256
 if(n==1)o=op
 group(x,y+14*(1-o),o,1,0,()=>{
  if(!isWide){stroke(2,1,47,1,co,3.5);mono(63,0,tag,22,co,'left')}
  else mono(0,0,tag,22,co)
 })
 for(let i=0;i<lines.length;i++){
 let u=out(t,.03+.135*i,.98),exit=sm(t,9.31+i*.09,.60)
 if(n==27)exit=0
 let y0=isWide?217:isHero?391:lines.length==1?416:358+116*i
 let z=isWide?72:isHero?157:105
 let opacity=(n==1?.16+.84*sm(t,.03+i*.125,.57):sm(t,.03+i*.13,.58))*(1-exit)
 group(x+(isWide?0:-42*exit),y0+55*(1-u)-17*exit,opacity,1,0,()=>{
  txt(0,0,lines[i].trim(),z,i?co:ice,isWide?'center':'left',700,isWide?1250:652)
 })
 }
 if(isHero)fade(op,()=>intro(t,.64,()=>txt(99,530,'Website security for small teams',37,ice,'left',400,627),1.23))
 if(n==27)intro(t,5.59,()=>{brand(128,608,.96,mint);txt(177,606,'Citadel',49,ice,'left',700)})
}
function frame(j,caption=true){
 let tm=j/rate,n=1+Math.floor(tm/10),t=tm%10
 g=ctx;g.resetTransform();g.globalAlpha=1;g.drawImage(bg,0,0);g.scale(1.2,1.2);g.lineCap='round';g.lineJoin='round';g.imageSmoothingEnabled=true
 ambient(tm)
 brand(111,65,.68,mint);txt(147,63,'Citadel',32,ice,'left',700)
 let h=stages[n],op=1
 if(n>1&&h!=stages[n-1])op=sm(t,0,.42)
 if(n<27&&h!=stages[n+1])op*=1-sm(t,9.57,.43)
 fade(op,()=>mono(1508,63,h,21,fog,'right'))
 // The playback switch is a single 20 s shot underneath a title change at 03:00.
 let sw=n===18||n===19,ct=n===19?t+10:t,m=sw?20:10
 let u=out(ct,0,1.06),e=sm(ct,m-.53,.53)
 if(n==27)e=0
 let vis=(n==1?.54+.46*sm(ct,0,.72):sm(ct,0,.48))*(1-e)
 let k=1+.027*sin(.6*ct-.7)-.076*(1-u)-.044*e
 let alpha=vis
 if(alpha<1){g=lg;g.resetTransform();g.clearRect(0,0,W,H);g.scale(1.2,1.2);g.lineCap='round';g.lineJoin='round';vis=1}
 if(wide.includes(n)){
  group(0,41*(1-u)-33*e,vis,1,0,()=>route(n,t))
 }else{
  group(1140+74*(1-u)-56*e+10*cos(ct*.74),411+8*sin(ct*.94+.52),vis,k,0,()=>{
   if([1,14,27].includes(n))store(n,t)
   else if([2,7,10,16].includes(n))access(n,t)
   else if(n==4||n==8)ring(n,t)
   else if(sets[n])stack(n,t)
   else if(n===22||n===25)matrix(n,t)
   else if(sw)versions(ct)
  })
 }
 if(alpha<1){g=ctx;g.save();g.resetTransform();g.globalAlpha=alpha;g.drawImage(layer,0,0);g.restore()}
 // A short J-cut lets the next title lead the incoming diagram in the master.
 // Stand-alone inserts instead fade to the clean backdrop.
 let lead=caption?((wide.includes(n)||wide.includes(n+1))&&t>7?.52-.47*sm(t,7,1.55):.52):0
 if(n<27&&t+lead>=10)title(n+1,t+lead-10)
 else if(caption&&n>1&&t<2&&(wide.includes(n)||wide.includes(n-1)))title(n,t+.05+.47*sm(t,0,2))
 else title(n,n===27?Math.min(9.99,t+lead):n===1?t+lead*sm(t,8,1):t+lead)
 // A fine moving edge bridges changes of scene. No flash frames or wipes over the caption.
 let distance=t>5?t-10:t
 if(!(n==1&&t<5||n==27&&t>5||sw&&abs(ct-10)<1)&&abs(distance)<.72){
  let v=sm(distance,-.72,1.44)
  let x=1810-v*2010
  group(x,442,.68*sin(pi*v),1,.17,()=>{
   box(-216,-610,320,1220,0,grad(-216,0,104,0,a(blue,0),a(blue,.14),a(mint,.14),a(blue,0)))
   stroke(-90,-590,-90,610,a(mint,.16),1.3)
  })
 }
 box(0,756,1600,144,0,ink)
 if(caption){
  let s=t%5,i=t<5?3:4,inc=sm(s,0,.28),dec=sm(s,4.76,.24)
  if(n==1&&t<5)inc=1
  if(n==27&&t>5)dec=0
  group(800,821+10*(1-inc)-7*dec,inc*(1-dec),1,0,()=>txt(0,0,shots[n-1][i],37,ice,'center',400,1420))
 }
}
async function encode(a0,b,file,caption=true){
 const args=['-hide_banner','-v','error','-y','-f','rawvideo','-pix_fmt','rgba','-video_size','1920x1080','-framerate','60','-i','pipe:0','-vf','scale=out_color_matrix=bt709:out_range=tv,format=yuv420p','-filter_threads','2','-c:v','libx264','-preset','veryfast','-crf','16','-threads','6','-color_primaries','bt709','-color_trc','bt709','-colorspace','bt709','-g','120','-keyint_min','120','-sc_threshold','0','-movflags','+faststart',file]
 let p=cp.spawn('ffmpeg',args,{stdio:['pipe','ignore','inherit'],windowsHide:true}),done=once(p,'close')
 let start=Date.now()
 for(let j=a0;j<b;j++){
  frame(j,caption)
  if(!p.stdin.write(film.data()))await once(p.stdin,'drain')
  if((j+1)%600===0)console.log('scene',Math.ceil((j+1)/600),'elapsed',(Date.now()-start)/1e3,'s')
 }
 p.stdin.end()
 let code=await done;if(code[0]!==0)throw Error(JSON.stringify(code))
 console.log(file,(Date.now()-start)/1e3)
}
const [mode,...argv]=process.argv.slice(2)
if(mode==='frames'){
 for(let i=0;i<27;i++)for(let time of argv){
 frame(i*600+Math.round(+time*60));fs.writeFileSync('frames/'+String(i+1).padStart(2,'0')+'_'+time+'.jpg',film.toBuffer('image/jpeg',94))
 }
}
if(mode==='video')encode(0,16200,'Citadel_60fps.mp4')
if(mode==='clean')encode(0,16200,'Citadel_clean_60fps.mp4',false)
if(mode==='test')encode(+argv[0],+argv[1],'work/test.mp4')

