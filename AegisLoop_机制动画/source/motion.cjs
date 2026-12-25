// AegisLoop · Night Shift — 32 s / 30 fps. Original procedural motion graphics.
const {createCanvas,Path2D}=require('@napi-rs/canvas');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {spawn}=require('node:child_process'),{once}=require('node:events');
const work=process.env.AEGIS_WORK||path.join(os.tmpdir(),'AegisLoop_Motion011');
fs.mkdirSync(work,{recursive:true});
const W=1920,H=1080,fps=30,sec=32,TAU=Math.PI*2,{cos,sin,PI,abs,sqrt,min,max,exp,pow}=Math;
let frame=createCanvas(W,H),g=frame.getContext('2d'),t=0;
const mint='#51f4bf',blue='#61d8ff',ink='#081426',soft='#aec7d7',white='#f4fbff',red='#ff566a',gold='#ffc16b',grey='#7090ac',mono='Cascadia Mono',sans='Segoe UI';
let seed=92803;function rand(){seed=seed*16807%2147483647;return seed/2147483647}
const clamp=x=>min(1,max(0,x)),mix=(a,b,p)=>a+(b-a)*p,norm=(a,b,v=t)=>clamp((v-a)/(b-a)),smooth=x=>x*x*(3-2*x),s=(a,b,v=t)=>smooth(norm(a,b,v)),out=(a,b,v=t)=>1-(1-norm(a,b,v))**3,frac=v=>v-Math.floor(v),bell=(a,w)=>exp(-((t-a)**2)/(w*w)),inout=(a,b,d=.32)=>s(a,a+d)*(1-s(b-d,b));
const col=(c,a)=>c.slice(0,7)+Math.round(255*clamp(a)).toString(16).padStart(2,'0');
function grad(x,y,X,Y,cs){const e=g.createLinearGradient(x,y,X,Y);cs.forEach((k,i)=>e.addColorStop(i/(cs.length-1),k));return e}
function block(x,y,w,h,c){g.fillStyle=c;g.fillRect(x,y,w,h)}
function paint(f,k,w=1){if(f){g.fillStyle=f;g.fill()}if(k&&w>0){g.strokeStyle=k;g.lineWidth=w;g.stroke()}}
function rect(x,y,w,h,r,f,k,l){g.beginPath();g.roundRect(x,y,w,h,r);paint(f,k,l)}
function poly(p,f,k,l,closed=true){g.beginPath();g.moveTo(...p[0]);for(let i=1;i<p.length;i++)g.lineTo(...p[i]);if(closed)g.closePath();paint(f,k,l)}
function line(p,k,w=1){poly(p,null,k,w,false)}
function ell(x,y,rx,ry,f,k,w=1,a=0,b=TAU){g.beginPath();g.ellipse(x,y,rx,ry,0,a,b);paint(f,k,w)}
function dot(x,y,r,k){ell(x,y,r,r,k)}
function plus(x,y,r,k,w){line([[x-r,y],[x+r,y]],k,w);line([[x,y-r],[x,y+r]],k,w)}
function fade(a,fn){if(a<.001)return;g.save();g.globalAlpha*=clamp(a);fn();g.restore()}
function tr(x,y,sc,fn,rot=0,sy=sc){g.save();g.translate(x,y);if(rot)g.rotate(rot);g.scale(sc,sy);fn();g.restore()}
function haze(x,y,rx,ry,c,op=.4){if(op<=0)return;tr(x,y,rx,()=>{const q=g.createRadialGradient(0,0,0,0,0,1);q.addColorStop(0,col(c,op));q.addColorStop(.44,col(c,op*.45));q.addColorStop(1,col(c,0));block(-1,-1,2,2,q)},0,ry)}
function bulb(x,y,c,r=12){haze(x,y,r*2,r*2,c,.45);haze(x,y,r,r,c,.75);dot(x,y,r*.22,white)}
function laser(x,y,c,R=180,A=1){fade(A,()=>{haze(x,y,R,R*.056,c,.58);haze(x,y,R*.78,2.5,c,.9);haze(x,y,R*.12,R*.12,c,.55);haze(x,y,R*.45,1.3,white,.86)})}
function txt(v,x,y,size,k=white,align='left',wt=600,font=sans,ls=0){
 g.font=wt+' '+size+'px "'+font+'"';g.textBaseline='alphabetic';g.textAlign=align;g.fillStyle=k;g.letterSpacing=ls+'px';g.fillText(v,x,y);return g.measureText(v).width
}
function tag(v,x,y,k=soft,align='left',size=23,ls=2){return txt(v,x,y,size,k,align,400,mono,ls)}
function phrase(parts,x,y,size=76,align='center'){
 g.font='700 '+size+'px "'+sans+'"';g.letterSpacing=(-size*.036)+'px';let total=parts.reduce((a,p)=>a+g.measureText(p[0]).width,0);
 if(align==='center')x-=total/2;
 for(let [str,k] of parts)x+=txt(str,x,y,size,k||white,'left',700,sans,-size*.036)
}
function title(a,b,pre,parts,x=960,y=233,align='center',size=76,k=mint){
 let alpha=inout(a,b,.3);fade(alpha,()=>{let dy=20*(1-out(a,a+.48))-13*s(b-.35,b);tag(pre,x,y-88+dy,k,align,23,3.2);phrase(parts,x,y+dy,size,align)})}
function points(fn,a=0,b=1,n=48){let r=[];for(let j=0;j<=n;j++)r.push(fn(mix(a,b,j/n)));return r}
function beam(p,c,w=3,a=1){if(a<.002)return;line(p,col(c,.063*a),w*7);line(p,col(c,.17*a),w*3);line(p,col(c,a),w)}
function pulse(fn,u,c,len=.17,r=1,a=1){if(u<0||u>1.01)return;
 let [x,y]=fn(u),v=max(0,u-len),[X,Y]=fn(v);
 if(u>.001){let p=points(fn,v,u,19);line(p,grad(X,Y,x,y,[col(c,0),col(c,.22*a)]),18*r);line(p,grad(X,Y,x,y,[col(c,0),col(c,a*.82)]),6*r);line(p,grad(X,Y,x,y,[col(c,0),col(white,a)]),2.3*r)}
 fade(a,()=>{bulb(x,y,c,22*r);laser(x,y,c,105*r,.8)})}
function tick(x,y,r,c,w=5,p=1){if(p<=0)return;let pts=[[x-r*.87,y],[x-r*.26,y+r*.58],[x+r*.93,y-r*.61]];
 if(p<.36)pts=[pts[0],pts[0].map((a,i)=>mix(a,pts[1][i],p/.36))];else pts[2]=pts[1].map((a,i)=>mix(a,pts[2][i],(p-.36)/.64));line(pts,c,w)}
function shield(x,y,r,c,check=1){
 tr(x,y,r/50,()=>{g.beginPath();g.moveTo(0,-53);g.lineTo(44,-37);g.lineTo(43,-4);g.quadraticCurveTo(41,28,0,53);g.quadraticCurveTo(-41,28,-43,-4);g.lineTo(-44,-37);g.closePath();paint(grad(-30,-50,30,60,[col(c,.40),'#0a2736',col(c,.5)]),c,4);tick(0,0,21,white,6,check)})}
function person(x,y,r,c){tr(x,y,r/26,()=>{ell(0,-10,9,10,null,c,3.5);g.beginPath();g.moveTo(-19,18);g.bezierCurveTo(-18,-3,18,-3,19,18);g.strokeStyle=c;g.lineWidth=3.5;g.stroke()})}
function bolt(x,y,r,c){tr(x,y,r/27,()=>{poly([[0,-24],[24,18],[-24,18]],null,c,3.4);line([[0,-7],[0,5]],c,4);dot(0,12,2.3,c)})}
function lock(x,y,r,c){tr(x,y,r/26,()=>{rect(-18,-4,36,28,5,null,c,3.5);ell(0,-5,12,16,null,c,4,PI,TAU);line([[0,6],[0,13]],c,4)})}
function emblem(x,y,scale=1){tr(x,y,scale,()=>{
 let A=grad(-22,22,16,-24,[blue,mint]);line([[-8,12],[-18,12],[-27,-3],[-16,-23],[7,-23],[15,-9]],A,6);line([[7,-12],[18,-12],[27,4],[16,24],[-6,24],[-15,8]],A,6);line([[-9,10],[0,-7],[9,10]],white,4.4)
})}
function brand(){
 emblem(108,78,.88);txt('AegisLoop',149,91,40,white,'left',700,sans,-1.4);
 ell(1619,79,6,6,null,col(mint,.85),2);dot(1619,79,2.5+1.3*sin(TAU*t*.65),mint);tag('CONCEPT DEMO',1832,87,'#a8c1d6','right',22,2.6)
}
let dust=Array.from({length:128},()=>[rand()*W,rand()*H,rand()*1.6+.32,rand(),rand()]);
function texture(w,h,draw){const c=createCanvas(w,h);let old=g;g=c.getContext('2d');draw();g=old;return c}
let sky=texture(W,H,()=>{
 block(0,0,W,H,grad(0,0,0,H,['#040b16','#0b2039','#08182c','#030913']));
 haze(1030,560,1220,690,'#153e68',.54);haze(1380,552,900,460,'#036676',.19);
 for(let n=0;n<870;n++){let x=rand()*W,y=rand()*652,r=rand();block(x,y,1.2*r+.27,1.2*r+.27,col('#afdeff',rand()*.35))}
 const px=g.getImageData(0,0,W,H);for(let i=0;i<px.data.length;i+=4){let d=rand()*3.2-1.6;for(let j=0;j<3;j++)px.data[i+j]+=d}g.putImageData(px,0,0);
});
let city=texture(2160,660,()=>{
 for(let k=0;k<3;k++){
 let x=0,bottom=631+12*k;while(x<2160){
 let w=20+rand()*89,h=(35+rand()**2*228)*(1-k*.2);
 let y=bottom-h,c=['#163451','#102842','#091d33'][k];block(x,y,w,h,c);
 if(rand()<.35){block(x+w/4,y-14,w/2,14,c);block(x+.6*w,y-44,2,34,c);dot(x+.6*w+1,y-45,1.8,col(gold,.5))}
 for(let i=x+5;i<x+w-4;i+=8)for(let j=y+8;j<bottom;j+=11)if(rand()<.23)block(i,j,4,3,col(rand()<.3?gold:blue,rand()*.33));
 if(rand()<.14)block(x,y,1.5,h,col(blue,.4));x+=w+rand()*11
 }}
 block(0,506,2160,154,grad(0,506,0,660,[col('#0b1d32',0),'#0a1b30']));
});
let floor=texture(W,H,()=>{
 for(let i=-30;i<=30;i++)line([[960+i*64,575],[960+i*391,1100]],grad(0,575,0,1100,[col(blue,0),col(blue,.095),col(blue,0)]),1.25);
 for(let i=0;i<16;i++){let y=600+1.83*i*i;line([[0,y],[W,y]],col(blue,.09*sin(i*PI/16)),1.4)}
 for(let i=0;i<400;i++){let x=rand()*W,y=648+rand()*340;plus(x,y,rand()*2.6,col(blue,rand()*.24),1.15)}
});
let vignette=texture(W,H,()=>{
 let b=g.createRadialGradient(990,510,330,990,510,1150);b.addColorStop(0,'#02071000');b.addColorStop(1,'#01040c3d');block(0,0,W,H,b);
 block(0,888,W,192,grad(0,888,0,1080,['#01071500','#030914e6']));
});
function bg(citylight=0){
 g.drawImage(sky,0,0);fade(citylight,()=>g.drawImage(city,-99+sin(t*.2)*65,0));g.drawImage(floor,0,0);
 for(let [x,y,r,l,q] of dust){x=(x+t*(l*5+1))%W;y=H-((y+t*(q*12+3))%H);let a=.17+.13*sin(t*1.32+x);dot(x,y,r,col(q>.25?blue:white,a));if(q<.14)plus(x,y,r*2.3,col(blue,a),1.2)}
}
function burst(x,y,start,c,n=37,r=210,ang=0,spread=TAU){
 let u=(t-start)/.86;if(u<0||u>1)return;
 let p=1-(1-u)**2;haze(x,y,r,r,c,.54*(1-u)**3);ell(x,y,7+r*p,7+r*p,null,col(c,.64*(1-u)**4),3);
 for(let i=0;i<n;i++){let phi=ang+spread*(frac(i*.618)-.5),d=(.43+.82*frac(i*.25483))*r,dx=d*cos(phi),dy=d*sin(phi);
 let a=(1-u)**2;line([[x+dx*p,y+dy*p],[x+dx*(p+.12*a),y+dy*(p+.12*a)]],col(i%4?c:white,a),1.3+2.6*frac(i*.5656))}
}
// A rack has its own parallax orbits, short front LED strips and cooling slots.
function orbit(x,y,rx,ry,c,phase=0,intense=1){
 ell(x,y,rx,ry,null,col(c,.23*intense),1.4);
 for(let j=0;j<3;j++){let a=phase+j*2.09+t*(j===1?.32:.52);ell(x,y,rx,ry,null,col(c,.58*intense),2.6,a,a+.57);let X=x+rx*cos(a+.57),Y=y+ry*sin(a+.57);bulb(X,Y,c,8*intense)}
}
function deck(y,c,strength=1,n=0){
 tr(0,y,1,()=>{
 let body=[[-264,-7],[-21,-103],[21,-103],[264,-7],[264,7],[21,103],[-21,103],[-264,7]];
 let face=[[-264,7],[-21,103],[21,103],[264,7],[264,41],[21,137],[-21,137],[-264,41]];
 let edge=grad(-264,0,264,0,['#295877','#142d43','#0e2031','#224a5d','#132c45']);
 poly(face,edge,col(blue,.58),1.5);
 poly([[-264,33],[-21,129],[21,129],[264,33],[264,41],[21,137],[-21,137],[-264,41]],'#07172b');
 beam([[-259,39],[-21,133],[21,133],[259,39]],c,2.7,.86*strength);
 poly(body,grad(-143,-96,107,100,['#345576','#1b3852','#102b43','#1a3e59']),col(c,.72*strength),2);
 poly(body.map(([x,y])=>[.935*x,.935*y]),grad(-190,-48,164,53,['#10283d','#0b2031','#173b53']),col(blue,.5),1.3);
 for(let i=0;i<22;i++){let x=48+8.7*i;line([[x,103-(x-21)*.395+8],[x,103-(x-21)*.395+19]],'#061525',4.4)}
 for(let i=0;i<6;i++){let x=229-i*18;let yy=117-(x-21)*.395;let k=i<3?c:'#69a5bc';dot(-x,yy,4,col(k,.56));if(i<3&&sin(3*t+i*1.7+n)>-.4)bulb(-x,yy,k,11)}
 for(let i=0;i<4;i++){let x=76-i*12;line([[-x,117-(x-21)*.395],[-x+5,119-(x-21)*.395]],col(c,.58),2)}
 if(n===0){
  for(let side of [-1,1])for(let j=0;j<5;j++){let u=120+j*17;line([[side*u,(-1)**j*25],[side*(u-36),(-1)**j*11],[side*(u-51),(-1)**j*11]],col(c,.24),1.3)}
  for(let i=0;i<4;i++)ell(0,1,103+i*12,42+i*4,null,col(c,i===3?.64:.2),i===3?2:1.4);
  haze(0,0,197,71,c,.31);laser(0,-2,c,181,.8)
 }
 })
}
function rack(x,y,scale,c=blue,strength=1,space=0){
 tr(x,y,scale,()=>{
 haze(0,124,514,218,c,.20*strength);haze(0,151,308,100,'#040811',.95);
 orbit(0,126,337,139,c,.4,strength);orbit(0,126,378,157,c,-2,.57*strength);
 for(let i=2;i>=0;i--)deck(i*(53+space),c,strength,i);
 for(let j=0;j<26;j++){let x=(frac(j*.6183)*2-1)*173,u=frac(t*.28+j*.2644),h=-245*u+9;line([[x,h],[x,h-10]],col(c,.45*sin(u*PI)*strength),1.55)}
 })
}
// Original parcel with moving foil band, label & bars mapped to its faces
function box(x,y,sc,angle=.77){
 tr(x,y,sc,()=>{
 let z=sin(angle),w=cos(angle),P=(a,b,h)=>[100*(a*w-b*z),41*(a*z+b*w)-91*h];
 let face=(coords,f,k,l)=>poly(coords.map(u=>P(...u)),f,k,l);
 let left=(a,b,d,e,k)=>face([[a,1,b],[d,1,b],[d,1,e],[a,1,e]],k);
 let right=(a,b,d,e,k)=>face([[1,a,b],[1,d,b],[1,d,e],[1,a,e]],k);
 haze(0,10,232,208,gold,.17);
 face([[-1,1,1],[1,1,1],[1,1,-1],[-1,1,-1]],grad(-128,-40,0,133,['#ffc487','#d69354','#a7673f']),'#ffc984',2);
 face([[1,-1,1],[1,1,1],[1,1,-1],[1,-1,-1]],grad(0,90,134,-70,['#9f603c','#ae6c40','#dd9351']),'#ffbc75',2);
 for(let i=0;i<43;i++){let a=i/22-.99;left(a,-.98,a+.008,.99,'#dda36932');right(a,-.98,a+.008,.99,'#f8c0891a')}
 face([[-1,-1,1],[1,-1,1],[1,1,1],[-1,1,1]],grad(-36,-162,57,-28,['#fff1c4','#ffd194','#ffbb74']),'#ffe3ac',2.4);
 face([[-.16,-1,1],[.16,-1,1],[.16,1,1],[-.16,1,1]],'#fff1c9');
 line([P(0,-1,1),P(0,1,1)],'#cc8a5680',1.6);left(-.16,.56,.16,1,'#f6da9d');left(-.16,-1,.16,-.87,'#eec28b');
 left(-.69,-.62,.42,.19,'#fff6d5');left(-.57,-.05,.18,.02,'#49392d');left(-.57,-.19,-.12,-.14,'#927452');
 for(let i=0;i<19;i++){let a=-.57+i*.045;left(a,-.51,a+.013+.022*frac(i*.376),-.29,'#251d19')}
 for(let a of [.16,.5]){line([P(1,a,-.59),P(1,a,-.16)],'#72412e',4);line([P(1,a-.089,-.29),P(1,a,-.12),P(1,a+.089,-.29)],'#72412e',4)}
 line([P(1,.03,-.69),P(1,.65,-.69)],'#72412e',4);
 })
}
function storehouse(x,y,sc,c=blue,active=1){
 tr(x,y,sc,()=>{
 haze(0,-86,445,455,c,.14);rack(0,0,1,c,active);
 let float=sin(t*2.25)*11;
 ell(0,-7,100,39,'#060d1999');haze(0,-20,126,46,gold,.24);
 box(0,-222+float,.98,.8+.17*sin(t*.87));
 })
}
function chip(x,y,sc,c,angle=0,check=0){
 tr(x,y,sc,()=>{
 haze(0,0,152,152,c,.35);
 for(let i=-3;i<=3;i++)for(let d of [-1,1]){
  line([[i*17,d*65],[i*17,d*84]],c,5);line([[d*65,i*17],[d*84,i*17]],c,5)}
 rect(-71,-71,142,142,19,grad(-64,-64,60,66,['#23546a','#0b1929','#113144']),c,3.5);
 rect(-60,-60,120,120,13,col(c,.09),col(c,.54),1.5);
 if(check>0)shield(0,0,43,c,check);
 else{line([[-19,-17],[-38,0],[-19,17]],white,6);line([[19,-17],[38,0],[19,17]],white,6);line([[-9,27],[9,-27]],c,6)}
 },angle)
}
function arcPath(fn,c,strength,offset=0){
 let p=points(fn);line(p,col(c,.09),16);line(p,col(c,.42),2.2);
 for(let j=0;j<14;j++){let u=frac(j/14+t*.13+offset);let [x,y]=fn(u);dot(x,y,j%3?1.7:2.8,col(c,.63*strength))}
}
function camera(x,y,zoom,dx,dy,fn){tr(x+dx,y+dy,zoom,()=>{g.translate(-x,-y);fn()})}
function first(){
 bg(.69);haze(1410,435,675,549,blue,.21);
 const hit=5.85,enter=bell(6.6,.38);
 camera(1450,576,.86+.14*out(-.12,1.4)+t*.005+.67*norm(7.58,8)**3,0,10*(1-s(0,1)),()=>{
 let st=172,en=1402;const lane=(off)=>u=>[mix(st,en,u),off+(612-off)*s(.42,.93,u)];
 let upper=lane(468),lower=lane(743),stop=.609;
 let endU=s(5.2,5.76);
 for(let i=0;i<2;i++){
  let c=i===1?red:mint,fn=i?lower:upper,wait=i?-.3:-.32;
  fade(s(wait-.15,wait+.3)*(1-s(7.55,7.79)),()=>{
   arcPath(i?u=>fn(u*mix(1,stop,endU)):fn,c,1,.4*i);
   let x=st,y=fn(0)[1];haze(x,y,112,112,c,.23);
   ell(x,y,51,51,'#0b2132',col(c,.9),2.3);ell(x,y,61,61,null,col(c,.23),1.3);
   (i?bolt:person)(x,y,32,c);
   let label=i?'SQL injection attempt':'Customer';
   txt(label,x+89,y-29,37,c,'left',600,sans,-.7);
   for(let j=0;j<3;j++){let yy=y+19;line([[x+95+j*19,yy-5],[x+100+j*19,yy],[x+95+j*19,yy+5]],col(c,.62),2)}
  })
 }
 let redU=t<3.3?.13+.36*s(.25,3.32):.49+.119*norm(5.25,hit)**1.45;
 if(t<hit){
  pulse(lower,redU,red,.17,1.14,1);
  const [x,y]=lower(redU);
  tr(x,y,1,()=>{let q=s(2.9,3.35)*(1-s(5.2,5.53));let r=19+q*4;fade(1,()=>{poly([[0,-r],[r,0],[0,r],[-r,0]],'#ff5969',white,2.2);line([[0,-9],[0,2]],ink,3.2);dot(0,8,2.1,ink)});
   fade(q,()=>{for(let j=0;j<4;j++){let a=j*PI/2+t*1.8;ell(0,0,53,53,null,red,2.9,a,a+.98)}
    let yy=65*sin(t*4.35);laser(0,yy,red,142);let b=frac(t*1.05);ell(0,0,52+b*65,52+b*65,null,col(red,.74*(1-b)),2.1)})
  })
 }
 let greenU=.17+.34*s(-.58,3.37)+.49*norm(5.46,6.84)**1.55;
 if(t<6.69) {
  pulse(upper,greenU,mint,.21,1.27,1);
  let [gx,gy]=upper(greenU);let u=frac(t*.85);
  ell(gx,gy,12+u*28,12+u*28,null,col(mint,.7*(1-u)),2.3);
 }
 if(t>=6.61) pulse(u=>upper(.87-.87*u),norm(6.61,7.53),mint,.31,.94,1-s(7.53,7.7));
 let [xx,yy]=lower(stop);
 let active=s(5.23,5.76);
 fade(active,()=>{
  tr(xx,yy,active,()=>{
   haze(0,0,121,176,red,.23);
   for(let j=-1;j<=1;j++)beam([[j*10,-103],[j*10,103]],red,j?1.4:4.5,j?.46:1);
   let ht=13;for(let j of [-1,1])line([[-14,97*j],[0,111*j],[14,97*j]],red,3);
   tr(0,0,.7+.3*active,()=>{ell(0,0,40,40,'#311724',red,3.4);for(let k of [-1,1])line([[-13,-13*k],[13,13*k]],white,5.4)})
  });
  burst(xx-12,yy,hit,red,55,244,PI,PI*.94);
  fade(s(5.97,6.29),()=>tag('BLOCKED',xx,yy+159,red,'center',24,3))
 });
 storehouse(1456,576,1.04,enter>.42||t>=6.6?mint:blue);
 burst(1210,586,6.58,mint,31,132);
 fade(s(6.38,6.73),()=>{
  tr(1660,405,.7+.3*out(6.45,6.9),()=>{haze(0,0,129,129,mint,.42);shield(0,0,66,mint,s(6.57,6.89))})
 });
 });
 fade(1-s(7.53,7.97),()=>{
 title(-.54,3.24,'02:00 AM   /   ORDER TRACKING',[['Two requests. '],['One store.',mint]],112,286,'left',80);
 title(3.14,5.49,'LOGS  +  SOURCE CODE  +  RETEST',[['Flaw '],['confirmed.',gold]],112,286,'left',80,gold);
 title(5.39,8.2,'TEMPORARY FIREWALL RULE',[['Block the threat, '],['not the store.',mint]],112,286,'left',72)
 })
}
function second(){
 bg(.13);
 let load=s(8.22,8.8),back=s(9.03,9.41),prog=s(9.3,10.55),patch=s(11.18,12.53);
 let X=458,Y=618,F=1462;
 let enlarge=norm(13.63,14)**3;
 camera(F,448,1+enlarge*1.58+.06*(1-out(8,9)),0,0,()=>{
 let route=u=>[mix(X,F,u),567-82*Math.sin(PI*u)];
 let srcX=X+892*(1-out(7.98,8.87));
 fade(load,()=>{arcPath(route,blue,1);for(let a=0;a<2;a++)pulse(route,frac(t*.68+a*.5),blue,.15,.74,.6)});
 storehouse(srcX,Y,.8+.3*(1-out(8,8.91)),blue);
 fade(load,()=>{
  haze(F,Y-42,448,359,blue,.12);
  // architectural wireframe with floating containment planes
  for(let j=0;j<3;j++){
   let w=203,h=304,py=Y+76-36*j;
   line([[F-w,py],[F,py-h*.27],[F+w,py],[F,py+h*.27],[F-w,py]],col(blue,.36),2)
  }
  let top=Y-270;for(let j of [-1,1]){let x=F+j*240;line([[x,Y+73],[x,top],[F,top-64]],col(blue,.46),1.7);plus(x,top,7,blue,2.1);plus(x,Y+73,6,blue,2)}
  block(F-240,top,480,326,grad(F,top,F,Y+50,[col(blue,0),col(blue,.075),col(blue,0)]));
 });
 fade(s(9.05,9.39)*(1-s(10.42,10.72)),()=>{
  let [x,y]=route(prog);tr(x,y-16-33*sin(prog*PI),.45+.15*sin(prog*PI),()=>{deck(0,blue);deck(-46,blue)})
 });
 fade(s(10.14,10.64),()=>{
  rack(F,Y+25,.78,patch>.55?mint:blue,1,7*bell(11.44,.51));
  let scan=s(10.76,12.62);
  let cx=F,cy=442+sin(t*2.2)*8;let sc=1.05+.14*bell(12.55,.3);
  fade(s(10.29,10.74),()=>{
   chip(cx,cy,sc,blue,.03*sin(t*3));
   g.save();g.beginPath();g.rect(cx-200,cy-120,400,scan*252);g.clip();
   chip(cx,cy,sc,mint,.03*sin(t*3),.01+.99*s(11.8,12.42));g.restore();
   let sy=cy-120+252*scan;haze(cx,sy,200,72,mint,.26*sin(scan*PI));
   fade(inout(10.69,12.72),()=>{beam([[cx-148,sy],[cx+148,sy]],mint,2,.85);laser(cx,sy,mint,285)});
   burst(cx,cy,12.47,mint,37,188);
  })
 });
 fade(s(8.8,9.22),()=>{
  let dest=960;
  fade(1-s(10.49,10.88),()=>{tag('BACKUP',dest,310,blue,'center',24,2);
   let wide=252;rect(dest-wide/2,337,wide,8,4,'#284861');rect(dest-wide/2,337,wide*s(8.8,9.45),8,4,mint)});
  fade(s(10.59,10.96),()=>{
   ell(dest,484,55,55,'#0a2330',mint,2);lock(dest,482,26,mint);
   txt('Backup saved',dest,610,35,mint,'center',600,sans,-.5)
  })
 })
 });
 fade((1-s(13.63,13.95))*s(8.45,8.84),()=>{
  txt('Live store',X,889,42,white,'center',600,sans,-1);
  txt('Isolated copy',F,889,42,white,'center',600,sans,-1)
 });
 title(8.17,10.79,'BEFORE ANY CHANGE',[['Back up ' ,blue],['the original.']]);
 title(10.66,13.89,'PARAMETERIZED QUERIES  +  ORDER OWNERSHIP',[['AI patches '],['an isolated copy.',mint]],960,233,'center',74)
}
function gate(x,y,k,front){
 let start=15.5+2*k,p=s(start-.1,start+.21),a=bell(start,.18),c=p>.45?mint:'#6dbedc';
 let rx=106,ry=212;
 let begin=front?-.5*PI:.5*PI,end=begin+PI,light=front?1:.6;
 let make=(i=0,expand=1)=>points(u=>[x+i+rx*expand*cos(u),y+ry*expand*sin(u)],begin,end,74);
 if(!front){
  haze(x,y,319,329,c,.06+.065*p+.21*a);haze(x,y+221,212,43,c,.22+p*.3);
  ell(x,y+229,136,25,'#062035',col(c,.33),1.5);ell(x,y+225,92,14,null,col(c,.65),1.5);
  for(let i=0;i<5;i++)line(make(-13+6*i),'#193652',6);
  ell(x,y,rx-4,ry-9,grad(x-rx,y,x+rx,y,[col(c,.14),col(c,p*.13+.02),col(c,.22)]));
  for(let j=-6;j<=6;j++){
   let yc=y+j*26,xc=rx*sqrt(1-((yc-y)/ry)**2);
   line([[x-xc,yc],[x+xc,yc]],col(c,.21),1.2)
  }
 }else{
  for(let i=0;i<7;i++)line(make(-12+4*i),i===5?'#417286':'#102539',5);
 }
 line(make(-14),col(c,.85*light),2);
 beam(make(9),c,2.4+2*p,light*(.6+.4*p));line(make(17,1.04),col(c,.42),1.25);
 for(let j=0;j<31;j++){let angle=begin+j/30*PI,d=j%5===0?17:7;
 let f=e=>[x+4+(rx+e)*cos(angle),y+(ry+e)*sin(angle)];
 line([f(12),f(12+d)],col(c,j%5===0?.95:.44),j%5===0?2.5:1.25)}
 if(front){
  let pc=frac(t*.34+.26*k);let phi=begin+pc*PI;bulb(x+9+rx*cos(phi),y+ry*sin(phi),c,13);
  burst(x,y,start,mint,49,278);
  let q=out(start+.29,start+.65);
  fade(q,()=>{
   tr(x,y,.67+.33*q,()=>{haze(0,0,120,120,mint,.41);ell(0,0,58,58,'#073730',mint,3.6);tick(0,0,29,white,8,s(start+.36,start+.63))})
  });
  fade(1-s(start-.59,start-.34),()=>{txt('0'+(k+1),x,y+19,59,col(white,.84),'center',600,mono,-1)});
  let op=s(14.02+k*.1,14.44+k*.1);
  fade(op,()=>{
   let label=['Static checks','Sandbox tests','Attack replay'][k];
   txt(label,x,862,43,p>.5?mint:white,'center',600,sans,-.95);
  })
 }
}
function third(){
 bg(0);
 let t0=t-14,v=norm(14,21);
 let xx=960+(t-17.5)*280;
 camera(960,538,1.06-.08*v+norm(20.65,21)**3*.34,0,0,()=>{
 for(let j=0;j<54;j++){
  let pos=frac(t*.124+.256482*j)*2580-330;let y=320+frac(j*.2874)*414;
  let len=26+59*frac(j*.7145);let c=j%3?blue:mint;
  line([[pos-len,y],[pos,y]],grad(pos-len,y,pos,y,[col(c,0),col(c,.33)]),1.26)
 }
 let lineY=532;
 for(let j=0;j<3;j++)gate(400+560*j,lineY,j,false);
 let across=u=>[u*2260-170,lineY];
 line([[-210,lineY],[2220,lineY]],col(blue,.24),2.5);
 for(let j of [-1,1])line([[-210,lineY+15*j],[2220,lineY+15*j]],col(blue,.1),1.5);
 let q=clamp((xx+170)/2260);beam([[-210,lineY],[xx,lineY]],mint,2.5,.65);
 pulse(across,q,mint,.18,1);
 for(let j=0;j<3;j++)if(t>15.78+2*j)gate(400+560*j,lineY,j,true);
 tr(xx,lineY,1,()=>{laser(0,0,mint,218,.72);chip(0,0,.79+.07*cos(TAU*t),mint,.065*sin(TAU*t*.5),1)});
 for(let j=0;j<3;j++)if(t<=15.78+2*j)gate(400+560*j,lineY,j,true)
 let target=1613;
 if(t>18.05&&t<=19.5){
   let m=norm(18.05,19.5);
   let attack=u=>[mix(2035,target,u),414+6*sin(PI*u*2)];
   let [x,y]=attack(m);pulse(attack,m,red,.51,1.02,.95);
   tr(x,y,1,()=>{poly([[0,-19],[19,0],[0,19],[-19,0]],red,white,2);line([[0,-8],[0,2]],ink,3.4);dot(0,7,2,ink)})
 }
 burst(target,414,19.5,red,36,197,0,PI*.88);
 fade(inout(19.48,21.11,.17),()=>{
  ell(target,414,28,28,'#331925',red,3);
  for(let j of [-1,1])line([[target-9,414-9*j],[target+9,414+9*j]],white,3.5)
 });
 });
 title(14.01,19.46,'ONE FAILED TEST SENDS THE PATCH BACK',[['Three checks. '],['All must pass.',mint]]);
 title(19.27,21.08,'ATTACK REPLAY',[['Same request. '],['Access denied.',mint]],960,233,'center',74,mint)
}
function fourth(){
 bg(.12);let switchAt=23.5,a=s(22.34,22.81),b=s(23.17,23.75),hp=s(24,24.4),old=426,nn=1494;
 camera(960,600,.94+.06*out(21,21.95)+.036*s(21,26.9),0,0,()=>{
 let cable=j=>u=>[960+j*u*532,617-131*Math.sin(u*PI)];
 for(let j of [-1,1]){
  let fn=cable(j),k=j===1?mint:blue,active=j<0?1-b:b;
  arcPath(fn,k,.65);
  fade(active,()=>{
   beam(points(fn),k,2.6,.8);
   for(let i=0;i<2;i++)pulse(fn,frac((t-21)*.95+i*.5),k,.22,.78,.91)
  });
  let x=j===1?nn:old;
  let amt=.43+.57*active;
  fade(.61+.39*amt,()=>{
   rack(x,585,.82,k,amt);
   chip(x,409+6*sin(t*2.21+j),.82,k,.06*sin(t*1.2+j),j===1?1:0)
  });
  burst(x,475,23.59,j===1?mint:blue,j===1?44:16,j===1?244:83);
  fade(s(21.15,21.59),()=>{
   tag(j===1?'VERSION B':'VERSION A',x,854,k,'center',23,2.6);
   for(let i=0;i<2;i++){
    let str=j===1?['Verified','Live'][i]:['Live','Rollback ready'][i];
    fade(i?s(23.52,23.84):1-s(23.2,23.52),()=>txt(str,x,910,41,white,'center',600,sans,-.8))
   }
  })
 }
 let yy=547+56*hp;
 let c=a<.6?gold:mint;
 haze(960,yy,304,237,c,.13);ell(960,yy,142,142,'#091a2a',col(c,.15),1.4);
 ell(960,yy,126,126,null,col(c,.2),1.7);ell(960,yy,126,126,null,c,2.6,-PI/2,-PI/2+(t<22.68?.2+.8*norm(21,22.68):1)*TAU);
 for(let i=0;i<60;i++){let m=i*TAU/60;line([[960+140*cos(m),yy+140*sin(m)],[960+148*cos(m),yy+148*sin(m)]],col(c,.53),1.4)}
 fade(1-hp,()=>{
  // a deliberate human approval
  rect(869,yy-46,182,92,46,'#102739',c,2.5);
  let slide=916+88*a;
  dot(slide,yy,37,c);fade(1-a,()=>person(slide,yy,25,ink));fade(a,()=>tick(slide,yy,17,ink,5));
  let mouse=s(21.62,22.51);
  fade(inout(21.5,23.33,.37),()=>{
   tr(932+148*(1-mouse)+88*a,yy+24+136*(1-mouse)+80*s(22.78,23.27),1-bell(22.54,.09)*.2,()=>{
    poly([[0,0],[6,52],[19,40],[31,61],[43,54],[30,34],[50,31]],white,ink,3.5)
   })
  });
  fade(1-s(22.3,22.69),()=>tag('AWAITING APPROVAL',960,766,gold,'center',25,1.8));
  fade(s(22.51,22.86),()=>tag('APPROVED',960,766,mint,'center',25,2.9));
  burst(960,yy,22.58,mint,26,158);
 });
 fade(hp,()=>{
  let signal=u=>{let x=norm(0,1,u),v=frac(x*1.32-.18);let D=(cent,d)=>exp(-(((v-cent)/d)**2));
   return[960+(x-.5)*199,yy-16*D(.22,.048)+18*D(.36,.033)-54*D(.434,.034)+32*D(.50,.036)-15*D(.69,.065)]};
  beam(points(signal,0,1,140),mint,3.7,.87);let p=frac((t-24.15)*1.13);
  pulse(signal,p,mint,.15,.55);haze(960,yy,151,129,mint,.16+.21*bell(25.48,.15));
  txt('Health check',960,411,37,white,'center',600,sans,-.8);
  fade(s(25.27,25.63),()=>{tag('PASSED',960,815,mint,'center',29,3);tick(960,yy-88,12,mint,4)})
 });
 });
 title(21.02,23.94,'HIGH-RISK RELEASE',[['Switch '],['after approval.',gold]],960,233,'center',76,gold);
 title(23.83,27.01,'AUTO-ROLLBACK ON FAILURE',[['Check the '],['new version.',mint]],960,233,'center',74)
}
function last(){
 bg(.86);
 let v=s(27,31.7),a=s(28.12,28.57);
 haze(1427,513,775,519,'#24968b',.35);haze(1571,602,720,255,gold,.09+.19*v);
 camera(1410,554,1.3-.33*out(26.88,27.97)+v*.06,0,0,()=>{
  let X=1397,Y=579;
  tr(X,Y-94,1,()=>{
   for(let i=0;i<3;i++){let u=frac((t-27)*.275+i/3);
    ell(0,0,343+u*126,302+u*118,null,col(mint,.31*(1-u)**2),2)}
   for(let i=0;i<90;i++){
    let an=i*TAU/90,sz=i%5?5:14;line([[369*cos(an),335*sin(an)],[(369+sz)*cos(an),(335+sz)*sin(an)]],col(mint,i%5?.21:.5),1.8)}
   let head=-.83+(t-27)*1.04;
   for(let j=0;j<44;j++){let an=head-j*.021;
    poly([[0,0],[359*cos(an),326*sin(an)],[359*cos(an+.022),326*sin(an+.022)]],col(mint,.23*(1-j/44)))}
   beam([[0,0],[359*cos(head),326*sin(head)]],mint,1.6,.46);bulb(359*cos(head),326*sin(head),mint,18)
  });
  storehouse(X,Y,.95,mint);
  fade(a,()=>{let ax=X+189,ay=418;tr(ax,ay,.68+.32*out(28.15,28.67),()=>{
   haze(0,0,160,160,mint,.36);shield(0,0,70,mint,s(28.23,28.56))});
   burst(ax,ay,28.4,mint,33,203)
  })
 });
 let u=out(27.03,27.95),x=129-(1-u)*80;
 fade(u,()=>{
  tag('ORDER  #2048',x,326,soft,'left',31,3);
  phrase([['In transit.',mint]],x-7,464,128,'left');
  let pts=i=>[x+9+598*i,542];
  let p=.51*out(27.35,28.47);
  line([pts(0),pts(1)],'#31546a',5);beam([pts(0),pts(p)],mint,5);
  for(let a of [0,.51,1]){let [X,Y]=pts(a);dot(X,Y,12,a<=p?mint:'#497089');if(a<=p)dot(X,Y,5,'#074037')}
  pulse(pts,p,mint,.13,.75,1-s(28.36,28.53));
  let [X,Y]=pts(.51);fade(a,()=>{let q=frac((t-28.48)*.83);ell(X,Y,15+23*q,15+23*q,null,col(mint,.75*(1-q)),2.4);bulb(X,Y,mint,22)})
 });
 fade(s(28.48,29.13),()=>{
  phrase([['Protect the order.']],x,689,65,'left');
  phrase([['Keep the store open.']],x,765,65,'left')
 });
 fade(s(29.43,30),()=>{
  let p=frac((t-29.74)*.89);dot(x+10,850,5.9,mint);ell(x+10,850,7+14*p,7+14*p,null,col(mint,1-p),1.8);
  tag('PATROL RESUMED',x+42,858,mint,'left',25,2)
 })
}
function draw(time){
 t=time;g.save();g.lineJoin='round';g.lineCap='round';
 if(t<8)first();else if(t<14)second();else if(t<21)third();else if(t<27)fourth();else last();
 g.drawImage(vignette,0,0);
 // a lens streak at the editorial cuts
 for(let cut of [8,14,21,27]){
  let d=t-cut,u=norm(-.31,.32,d);
  if(abs(d)<.33){
   let c=cut===8?blue:mint;let a=bell(cut,.098);haze(1110,541,1490,843,c,a*.27);laser(960,532,c,1210,a*.78);
   for(let i=0;i<21;i++){let x=u*3150-528+370*sin(i*1.84),y=300+frac(i*.63267)*516;
    line([[x-556,y],[x,y]],grad(x-556,y,x,y,[col(c,0),col(c,.45*a)]),i%4?1.6:3)}
  }
 }
 brand();fade(s(31.48,32),()=>block(0,0,W,H,'#020710'));
 g.restore()
}
async function render(){
 let args=process.argv.slice(2);
 if(args[0]!=='film'){
  for(let x of args){draw(+x);fs.writeFileSync(path.join(work,'test'+x+'.jpg'),frame.toBuffer('image/jpeg',94))}
  return
 }
 let ff=spawn('ffmpeg',['-y','-hide_banner','-loglevel','error','-f','rawvideo','-pix_fmt','rgba','-s:v',W+'x'+H,'-r','30','-i','pipe:0','-i',path.join(work,'score.wav'),'-map','0:v:0','-map','1:a:0','-pix_fmt','yuv420p','-c:v','libx264','-preset','veryfast','-threads','5','-crf','15','-vf','scale=out_color_matrix=bt709:out_range=tv,format=yuv420p','-colorspace','bt709','-color_primaries','bt709','-color_trc','bt709','-c:a','aac','-b:a','224k','-ar','48000','-movflags','+faststart','-metadata','title=AegisLoop | Night Shift (Concept Demo)',path.join(work,'master.mp4')],{windowsHide:true,stdio:['pipe','inherit','inherit']});
 let stamp=Date.now();
 for(let i=0;i<fps*sec;i++){
  draw(i/fps);
  let buf=Buffer.from(frame.data());
  if(!ff.stdin.write(buf))await once(ff.stdin,'drain');
  if(i%120===0)console.log(i+'/'+(fps*sec), Math.round((Date.now()-stamp)/1000)+'s',Math.round(process.memoryUsage().rss/1000000)+'MB');
 }
 ff.stdin.end();let [code]=await once(ff,'exit');if(code)throw Error('video writer '+code);console.log('DONE', (Date.now()-stamp)/1000)
}
render().catch(e=>{console.error(e);process.exitCode=1})
