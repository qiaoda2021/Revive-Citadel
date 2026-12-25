function helix(el){
 const pen=el.getContext('2d'),TAU=2*Math.PI;
 let w,h,pixel,angle=.23,speed=0,prev=0,holding=false,px=0,distance=0,frame,paused=matchMedia('(prefers-reduced-motion:reduce)').matches,expand=false;
 let seed=1147;
 function rand(){seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296}
 const dust=Array.from({length:1000},()=>[rand(),rand(),rand(),rand()]);
 const stars=Array.from({length:5800},()=>[rand()*2-1,(rand()+rand()-1)*.34,(rand()+rand()-1)*.3,rand(),rand()]);
 const sprites=['#36f6ed','#52baff','#eefbff','#ffb77a'].map(t=>{
  const a=document.createElement('canvas');a.width=a.height=64;const p=a.getContext('2d'),g=p.createRadialGradient(32,32,0,32,32,32);
  for(const [r,v] of [[0,'#ffffff'],[.09,t],[.18,t+'ae'],[.34,t+'38'],[1,t+'00']])g.addColorStop(r,v);p.fillStyle=g;p.fillRect(0,0,64,64);return a
 });
 function resize(){const rect=el.getBoundingClientRect();w=rect.width;h=rect.height;pixel=Math.min(2,window.devicePixelRatio||1);el.width=w*pixel;el.height=h*pixel;pen.setTransform(pixel,0,0,pixel,0,0);draw()}
 function dot(x,y,r,k,a){pen.globalAlpha=a;pen.drawImage(sprites[k],x-r,y-r,r*2,r*2)}
 function draw(){
  if(!w||!h)return;
  const p=pen,size=Math.min(w,h),L=Math.hypot(w,h)*.62,R=size*(.178+distance*.057),tilt=-.74,ct=Math.cos(tilt),st=Math.sin(tilt),ox=w*.55,oy=h*.465;
  const loc=(u,k,dr=0,phase=0)=>{
   const t=u*L/size*6.4+angle+Math.PI*k+phase,z=Math.sin(t),a=u*L,b=(R+size*dr)*Math.cos(t)+distance*size*.08*(k?1:-1);
   return [ox+a*ct-b*st,oy+a*st+b*ct,z]
  };
  function fade(u){return Math.max(0,Math.min(1,(.92-Math.abs(u))*3))}
  p.clearRect(0,0,w,h);p.globalCompositeOperation='lighter';
  for(const [x,y,r,v] of dust)dot(x*w,y*h,1+v*4,r<.6?1:0,.08+r*.42);
  for(let u=-.91;u<.93;u+=.023){
   let a=loc(u,0),b=loc(u,1);p.globalAlpha=fade(u)*.36*(1-distance*.9);p.strokeStyle='#64d9ff';p.lineWidth=1;p.beginPath();p.moveTo(a[0],a[1]);p.lineTo(b[0],b[1]);p.stroke();
   for(let i=1;i<18;i++){const f=i/18;dot(a[0]+(b[0]-a[0])*f,a[1]+(b[1]-a[1])*f,2.8,(i%2),fade(u)*.56*(1-distance*.9))}
  }
  for(let k=0;k<2;k++){
   for(let j=0;j<20;j++){
    let last;
    for(let i=-130;i<=130;i++){
     const u=i/140,n=loc(u,k,Math.sin(j*43+u*9)*(.007+j*.00125),Math.cos(u*12+j*14)*.155);
     if(last){p.strokeStyle=k?'#379cff':'#41f9ec';p.lineWidth=j<3?1.5:.68;p.globalAlpha=(j<3?.22:.135)*fade(u)*(.65+.35*n[2]);p.beginPath();p.moveTo(last[0],last[1]);p.lineTo(n[0],n[1]);p.stroke()}
     last=n
    }
   }
   for(let i=k;i<stars.length;i+=2){
    let [u,r,f,m,v]=stars[i];let q=loc(u,k,r*(m>.92?.6:.125),f);
    dot(q[0],q[1],(1.7+Math.pow(v,4)*6.9)*(.88+.27*q[2]),m>.87?2:k,fade(u)*(.62+q[2]*.3))
   }
   for(let i=-24;i<=24;i++){
    const u=i*.034,n=loc(u,k);
    dot(n[0],n[1],size*.115,k,fade(u)*.17);dot(n[0],n[1],(i%4===0?23:8),k,fade(u)*.84)
   }
  }
  p.globalCompositeOperation='source-over';
  const labels=[[.32,1,t('Identity','身份边界'),.42,.124],[-.02,0,t('Business rules','业务规则'),.75,.445],[-.345,1,memory.length?t('Tests saved','已存记录')+' · '+memory.length:t('Repair memory','修复记忆'),.36,.805]];
  for(const [u,k,label,tx,ty] of labels){
   const [x,y]=loc(u,k),X=tx*w,Y=ty*h,amber=ty>.7,color=amber?'#ffc076':'#83fff1';
   if(x<0||x>w||y<0||y>h)continue;
   p.globalAlpha=1;dot(x,y,34,amber?3:k,.99);p.strokeStyle=color;p.lineWidth=1;p.globalAlpha=.87;p.beginPath();p.arc(x,y,8,0,TAU);p.stroke();
   p.font=(w<540?12:14)+'px Consolas,monospace';
   const width=p.measureText(label).width+20,l=Math.max(8,Math.min(X-width/2,w-width-14));
   p.beginPath();p.moveTo(x,y);p.lineTo(X,Y);p.strokeStyle=color+'80';p.stroke();
   p.beginPath();p.roundRect(l,Y-14,width,28,6);p.fillStyle='#091a29';p.fill();p.stroke();p.fillStyle=color;p.fillText(label,l+10,Y+4.5)
  }
  p.globalAlpha=1;
 }
 function anim(time){if(time-prev>40){let dt=Math.min(70,time-prev);prev=time;if(!paused&&!holding)angle+=dt*.000135;distance+=((expand?1:0)-distance)*.14;if(!paused||Math.abs(distance-(expand?1:0))>.001)draw()}frame=requestAnimationFrame(anim)}
 el.addEventListener('saved-rule',draw);const observer=new ResizeObserver(resize);observer.observe(el);
 const vis=new IntersectionObserver(([entry])=>{cancelAnimationFrame(frame);if(entry.isIntersecting)frame=requestAnimationFrame(anim)});vis.observe(el);
 el.onpointerdown=e=>{holding=true;px=e.clientX;el.setPointerCapture(e.pointerId)};
 el.onpointermove=e=>{if(holding){angle+=(e.clientX-px)*.013;px=e.clientX;draw()}};
 el.onlostpointercapture=()=>holding=false;
 el.onkeydown=e=>{if(e.key==='ArrowRight'||e.key==='ArrowLeft'){angle+=e.key==='ArrowRight'?.25:-.25;draw()}};
 function buttons(){$('pause').textContent=paused?'▶':'Ⅱ';$('pause').setAttribute('aria-label',paused?t('Play','播放'):t('Pause','暂停'));$('split').textContent=expand?t('Rejoin strands','合并双链'):t('Split strands','拆开双链')}
 $('pause').onclick=()=>{paused=!paused;buttons()};$('split').onclick=()=>{expand=!expand;if(paused){distance=+expand;draw()}buttons()};buttons();resize();
 return ()=>{observer.disconnect();vis.disconnect();cancelAnimationFrame(frame)}
}
