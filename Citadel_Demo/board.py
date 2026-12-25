from render import *
from pathlib import Path
def tm(t):return f'{t//60:02}:{t%60:02}'
h="""<!doctype html><meta charset=utf-8><title>Citadel · 导演分镜</title><style>
body{margin:3vw;background:#0b1626;color:#edf4ff;font:16px/1.6 'Microsoft YaHei',sans-serif}h1,a,b{color:#65ebc5}main{display:grid;grid-template-columns:42% 1fr;gap:3vw}aside{position:sticky;top:2vh;align-self:start}video{width:100%}article{border-top:1px solid #36516d;padding:18px 0}img{width:32%;float:right;margin:0 0 10px 10px}button{cursor:pointer;background:#65ebc5;border:0;padding:6px;font-weight:bold;border-radius:4px}p{margin:9px 0}small{color:#abc4d7}em{color:#ffd079;font-style:normal}article.active{border-color:#65ebc5}article.active b:before{content:'▶ '}@media(max-width:800px),print{main{display:block}aside{position:static}}@media print{video{display:none}article{break-inside:avoid}*{color:black!important;background:white!important}}
</style><main><aside><h1>Citadel　/　导演分镜</h1><video id="film" src="Citadel.mp4" controls muted></video>
<p>04:30　·　27 镜　·　点击时间码定位前后半镜</p>
<p>主线：谁能看到订单 042？先让观众看见越权，再用同一张收据证明改动的效果。结账失败需重修；上线失败需回滚，两者不能混剪。</p>
<p><a href="Citadel.srt">英文字幕</a>　每镜右侧片段保留英文图示、去掉底部字幕。配音按每镜两句连读，短句留白，长句可提前起声。建议用轻柔提示音标记状态变化，失败处停半拍。样片无音轨。</p>
<small>依据：Citadel-工具完整方案.md §§1–4、10–11；2026–2027 Conrad Challenge China Student Guide 印刷页 13。英文提交，模型需可见；MP4 小于 800 MB，最长 5 分钟，另备可直接访问的 B 站或 YouTube 链接。<br>提交前请核对真实进度、替换可用实拍并按指南注明 AI 辅助。建议据实填写：OpenAI, ChatGPT (Codex), assistance with storyboarding, English copy and motion graphics, 22 Dec 2026, https://chatgpt.com/ 。</small></aside><section>"""
s=''
Path('frames').mkdir(exist_ok=True)
for i,(title,kind,labels,en,en2,cn,cn2) in enumerate(S):
 n=i+1
 pic=f'frames/{n:02}.jpg'
 frame(n,9).resize((480,270)).save(pic,quality=90)
 h+=f'<article><img src="{pic}"><b>{n:02}　{title.replace("/"," ")}</b><br><a href="clips/{n:02}.mp4">无底字幕素材 ↗</a>'
 for j,(e,c) in enumerate([(en,cn),(en2,cn2)]):
  t=i*10+j*5
  s+=f'{t//5+1}\n00:{tm(t)},000 --> 00:{tm(t+5)},000\n{e}\n\n'
  h+=f'<p><button onclick="film.currentTime={t};film.play()">{tm(t)}–{tm(t+5)}</button>　{c}</p><em>{e}</em>'
 h+='</article>'
h+='</section></main><script>film.ontimeupdate=()=>document.querySelectorAll("article").forEach((a,i)=>a.classList.toggle("active",i===Math.floor(film.currentTime/10)))</script>'
Path('分镜.html').write_text(h,encoding='utf8')
Path('Citadel.srt').write_text(s,encoding='utf-8-sig')
assert Path('分镜.html').read_text(encoding='utf8').count('<button')==54
assert '00:04:30,000' in Path('Citadel.srt').read_text(encoding='utf-8-sig')
for n in range(1,28):
 v=subprocess.check_output(['ffprobe','-v','error','-show_entries','stream=nb_frames','-of','csv=p=0',f'clips/{n:02}.mp4'])
 assert int(v)==240,v
print('27 clips x 240 frames, 54 cues OK')
