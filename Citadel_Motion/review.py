from pathlib import Path
import json,subprocess as sp,re,html
from PIL import Image
from hashlib import sha256
from concurrent.futures import ThreadPoolExecutor
def cmd(*argv):
 p=sp.run(argv,capture_output=True,encoding='utf-8')
 if p.returncode:raise RuntimeError((argv,p.stderr))
 return p.stdout
def probe(file,frames):
 v=json.loads(cmd('ffprobe','-v','error','-select_streams','v:0','-show_entries','stream=codec_name,width,height,duration,avg_frame_rate,nb_frames,start_time','-of','json',file))['streams'][0]
 assert int(v['nb_frames'])==frames and v['avg_frame_rate']=='60/1' and abs(float(v['duration'])-frames/60)<.001,(file,v)
 return [str(file),v]
def tm(t):return f'{t//60:02}:{t%60:02}'
def digest(f):return sha256(Path(f).read_bytes()).hexdigest()
for h in json.loads(Path('original.json').read_text(encoding='utf-8-sig')):
 assert h['Hash'].lower()==digest(h['Path'])
S=[s.split('|') for s in Path('shots.txt').read_text(encoding='utf-8-sig').splitlines() if s]
js=Path('film.cjs').read_text(encoding='utf-8-sig')
titles=re.search(r'const topics=\[(.*?)\]',js)[1].replace("'","").split(',')[1:]
assert len(titles)==len(S)==27
master='Citadel_60fps.mp4';clean='Citadel_clean_60fps.mp4';sample='Preview_20s.mp4';light='Citadel_720p60.mp4'
checks=[probe(master,16200),probe(clean,16200),probe(sample,1200),probe(light,16200)]
with ThreadPoolExecutor(max_workers=3) as pool:
 checks+=list(pool.map(lambda i:probe(f'clips/{i:02d}.mp4',600),range(1,28)))
for filename in [master,clean]:
 s=json.loads(Path('motion.json' if filename==master else 'clean.json').read_text(encoding='utf-8'))['summary']
 assert s['decoded_frames']==16200 and s['sha256']==digest(filename)
assert '00:04:30,000' in Path('Citadel.srt').read_text(encoding='utf-8-sig')
h="""<!DOCTYPE html><html lang="zh"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Citadel · 动画审片</title>
<style>
*{box-sizing:border-box}body{background:#091424;color:#ecf5ff;font:15px/1.6 "Segoe UI","Microsoft YaHei",sans-serif;margin:3vw auto;padding:0 3vw;max-width:1900px}
main{display:grid;grid-template-columns:55% 1fr;gap:3vw}aside{position:sticky;top:3vh;align-self:start}
h1{letter-spacing:-1px;margin:0 0 14px;display:flex;align-items:baseline;gap:1em}small{color:#b2c7de;font-size:14px;letter-spacing:0;font-weight:400}
video{width:100%;background:#071121;box-shadow:0 12px 42px #0003;border-radius:10px}nav{display:flex;gap:.6em;flex-wrap:wrap;margin:1em 0}
a{color:#78eac6;text-decoration:none}a:hover{text-decoration:underline}
article{padding:20px 12px 16px;border-top:1px solid #304864}article.focus{border-color:#69efc6;background:#12283c}
b{font-size:19px}article img{float:right;width:34%;margin:0 0 8px 12px;border-radius:5px}
button,select{font:inherit;cursor:pointer;background:#1c3653;color:white;border:1px solid #30516b;padding:5px 11px;border-radius:6px}button:hover,button.hot{color:#071121;background:#69efc6}
article button{border:none;padding:1px 6px;background:#153454;color:#90dbff;font:15px Consolas}p{margin:12px 0 4px}
em{font:16px/1.45 'Segoe UI';color:#ffda9c}footer{color:#b2c7de;font-size:14px;margin-top:20px}
@media(max-width:880px){main{display:block}aside{position:static}article img{max-width:40%}}
</style>
<main><aside><h1>Citadel <small>动画审片　/　04:30　/　无声</small></h1>
<video id="v" preload="metadata" muted controls playsinline src="Citadel_60fps.mp4" poster="thumb/01.jpg"></video>
<nav><select id="version" aria-label="版本">
<option value="Citadel_60fps.mp4">新版 · 1080p60</option><option value="Citadel_720p60.mp4">轻量版 · 720p60</option>
<option value="Citadel_clean_60fps.mp4">剪辑版 · 无底字幕</option><option value="../Citadel_Demo/Citadel.mp4">原版 · 720p24</option></select>
<button onclick="jumpTo(0)">开场</button><button onclick="jumpTo(50)">路径动画</button><button class="hot" onclick="jumpTo(170)">版本切换与回滚</button>
<button id="slow">半速检查</button></nav>
<p>切换版本会保留当前时间。右侧每条蓝色时间码均可定位，英文为原旁白参考。剪辑版保留片名和场景内的英文标识，底部留给自行配音和字幕。</p>
<p><a href="Preview_20s.mp4">20 秒预览</a>　·　<a href="Citadel.srt">英文 SRT</a>　·　<a href="clips/">27 段独立动画</a></p>
<footer>模型演示，不代表实测或已上线。目标与价格均为方案假设。<br>分镜依据：Citadel 工具完整方案、2026–2027 Conrad Challenge China Student Guide 创新视频章节。正式提交前请依指南据实注明 AI 辅助创作。</footer></aside><section>"""
Path('thumb').mkdir(exist_ok=True)
for i,row in enumerate(S):
 n=i+1
 file=f'thumb/{n:02d}.jpg'
 im=Image.open(f'frames/{n:02d}_8.7.jpg')
 im.thumbnail((640,360));im.save(file,quality=93)
 h+=f'<article><img loading="lazy" src="{file}"><b>{n:02}　{titles[i].replace("/"," ").replace("  "," ")}</b><br><a href="clips/{n:02}.mp4">独立素材 ↗</a>'
 if n==1:row[5]='从咖啡杯推近到订单 042，收据浮入画面'
 if n==8:row[5]='雷达旋转，标出首次检查、巡检与事件触发'
 if n==12:row[6]='强调二者需要同时成立，线上版本不动'
 if n==17:row[5]='三项通过标志依次亮起，时钟转入高峰时段'
 if n==18:row[6]='流量拨杆由 A 转向 B，两个版本继续显示心跳'
 if n==19:row[5]='承接 B 的心跳，异常后波形变红，出现检查失败提示'
 if n==23:row[5]='三组方案横向并列，使用一致的站点副本'
 if n==25:row[5]='依次展示三至五家工作室及其站点'
 if n==26:row[5]='各档拟定价格依次亮起，以月费作为视觉重点'
 for j in range(2):
  t=i*10+j*5
  h+=f'<p><button onclick="jumpTo({t})">{tm(t)}–{tm(t+5)}</button>　{html.escape(row[5+j])}</p><em>{html.escape(row[3+j])}</em>'
 h+='</article>'
h+="""</section></main><script>
const v=document.getElementById('v'),version=document.getElementById('version'),slow=document.getElementById('slow'),shots=[...document.querySelectorAll('article')];
function jumpTo(t){v.currentTime=t;v.play()}
version.onchange=()=>{const p=!v.paused,t=v.currentTime,r=v.playbackRate;v.onloadedmetadata=()=>{v.currentTime=Math.min(t,v.duration);v.playbackRate=r;if(p)v.play()};v.src=version.value}
slow.onclick=()=>{v.playbackRate=v.playbackRate===1?.5:1;slow.textContent=v.playbackRate===1?'半速检查':'正常速度'};
v.ontimeupdate=()=>shots.forEach((s,i)=>s.classList.toggle('focus',i===Math.min(26,Math.floor(v.currentTime/10))));
</script></html>"""
Path('审片与分镜.html').write_text(h,encoding='utf8')
assert Path('审片与分镜.html').read_text(encoding='utf8').count('<article>')==27
Path('checked.json').write_text(json.dumps(checks,indent=2),encoding='utf8')
print('Validated',len(checks),'videos; originals unchanged; 27 chapters.')

