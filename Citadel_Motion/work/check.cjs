
const v=document.getElementById('v'),version=document.getElementById('version'),slow=document.getElementById('slow'),shots=[...document.querySelectorAll('article')];
function jumpTo(t){v.currentTime=t;v.play()}
version.onchange=()=>{const p=!v.paused,t=v.currentTime,r=v.playbackRate;v.onloadedmetadata=()=>{v.currentTime=Math.min(t,v.duration);v.playbackRate=r;if(p)v.play()};v.src=version.value}
slow.onclick=()=>{v.playbackRate=v.playbackRate===1?.5:1;slow.textContent=v.playbackRate===1?'半速检查':'正常速度'};
v.ontimeupdate=()=>shots.forEach((s,i)=>s.classList.toggle('focus',i===Math.min(26,Math.floor(v.currentTime/10))));
