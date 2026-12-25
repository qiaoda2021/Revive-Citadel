from pathlib import Path
from reportlab.pdfgen.canvas import Canvas
from reportlab.pdfbase import pdfmetrics as pm
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.lib.utils import simpleSplit
from reportlab.lib.colors import HexColor
import json,zipfile,pypdfium2 as pdf
from PIL import Image
for name,f in [('cn','msyh.ttc'),('en','segoeui.ttf'),('bold','segoeuib.ttf'),('mono','consola.ttf')]:pm.registerFont(TTFont(name,'C:/Windows/Fonts/'+f))
def tm(i):return f'{i//12:02}:{i%12*5:02}'
s=[]
for i,b in enumerate(Path('Citadel.srt').read_text(encoding='utf-8-sig').strip().split('\n\n')):
 k,t,l=b.splitlines()
 assert t==f'00:{tm(i)},000 --> 00:{tm(i+1)},000'
 s.append(l)
assert s==[e for line in Path('shots.txt').read_text(encoding='utf-8-sig').splitlines() for e in line.split('|')[3:5]]
cuts=[0,14,28,40,54]
theme=['小店的难题与 Citadel 的方案','巡检、隔离修复与结账测试','重修、验证、上线与回滚','项目进度、验证计划与商业模式']
tips=['开头像讲故事。00:15 用疑问语气；SSH 逐个字母读。','042 读作 zero four two。最后一句 This version fails. 短促收尾。','强调版本 A 和 B。回滚后放慢语速，说明问题仍未解决。','强调 targets，别把目标说成实测。04:25 的最后一句提前练熟。']
cues='小店开张|一张收据，两位访客|谁来修复？|介绍 Citadel|限定授权范围|追踪顾客路径|临时防护|首次检查与巡检|核对告警|复现订单问题|隔离测试副本|检查订单归属|第一关：检查代码|第二关：结账失败|退回重修|第三关：重放验证|人工授权|切到版本 B|自动回滚到 A|保存记录，继续修复|真实进度|30 个测试站点|三组对照与盲评|目标，不是结果|招募试点工作室|拟定收费|回到小店，点题'.split('|')
p=Path('四人配音稿');p.mkdir(exist_ok=True)
c=Canvas(str(p/'Citadel_四人英文讲稿.pdf'),pagesize=(595,842))
c.setTitle('Citadel | Four speakers | 04:30')
def put(x,y,t,f='en',z=12,col='#11233C'):
 c.setFillColor(HexColor(col));c.setFont(f,z);c.drawString(x,842-y,t)
for j,(a,b) in enumerate(zip(cuts,cuts[1:])):
 head=f'成员 {j+1}  /  {theme[j]}'
 sub=f'{tm(a)} – {tm(b)}    |    {(b-a)*5} 秒'
 print(head,sub,sum(len(x.split()) for x in s[a:b]))
 lines=[head,sub,tips[j],'只读英文。每行时间为该句起点。','']
 put(38,39,'CITADEL     /     VOICE SCRIPT                                      0'+str(j+1)+'    /    04','bold',12,'#007465')
 put(38,78,head,'cn',20)
 put(38,105,sub+'    |    只读英文，时间为每句起点','cn',11,'#47617A')
 for i in range(a,b,2):
  y=141+90*((i-a)//2)
  c.setStrokeColor(HexColor('#CBD9DF'));c.line(38,842-y+18,556,842-y+18)
  put(38,y,f'{i//2+1:02}   '+cues[i//2],'cn',10,'#007465')
  lines.append(cues[i//2])
  for k in (i,i+1):
   yy=y+20+(k-i)*30
   put(39,yy,tm(k),'mono',11,'#47617A')
   txt=s[k]
   z=12.4
   while pm.stringWidth(txt,'en',z)>463 and z>11:z-=.2
   pieces=simpleSplit(txt,'en',z,463)
   assert len(pieces)<=2
   for m,part in enumerate(pieces):put(91,yy+m*14,part,'en',z)
   lines.append(f'{tm(k)}    {txt}')
  lines.append('')
 put(38,786,tips[j],'cn',10.5,'#007465')
 tail=f'{tm(b)}  '+(f'交给成员 {j+2}  /  接句：{s[b]}' if j<3 else '全片结束，不另加谢幕词。')
 put(38,811,tail,'cn',10)
 lines.append(tail)
 (p/f'成员{j+1}.txt').write_text('\n'.join(lines),encoding='utf-8-sig')
 c.showPage()
c.save()
doc=pdf.PdfDocument(str(p/'Citadel_四人英文讲稿.pdf'))
assert len(doc)==4
im=Image.new('RGB',(1192,843),'white')
for i,page in enumerate(doc):
 bm=page.render(scale=.5);im.paste(bm.to_pil(),(298*i,0))
 bm=page.render(scale=.5);im.paste(bm.to_pil(),(298*i,421))
im.crop((0,0,1192,421)).save('work/script.jpg',quality=94)
h="""<!doctype html><html lang=zh><meta charset=utf-8><meta name=viewport content="width=device-width, initial-scale=1"><title>Citadel 四人同步提词</title>
<style>body{background:#091426;color:#ecf4ff;font:16px/1.55 "Segoe UI","Microsoft YaHei",sans-serif;margin:3vw}h1{font-size:25px}main{display:grid;grid-template-columns:54% 1fr;gap:3vw}video{width:100%;border-radius:10px}button{background:#19324e;color:white;padding:9px 14px;border:0;border-radius:6px;font:inherit;cursor:pointer;margin:4px}button.on,button:hover{background:#68ecc6;color:#08162a}h3,span,a{color:#68ecc6}#now{font-size:clamp(26px,2.7vw,48px);font-weight:600;margin:.4em 0}#next{font-size:22px;color:#acc5df}small{color:#acc5df}progress{width:100%;accent-color:#68ecc6} @media(max-width:760px){main{display:block}}</style>
<h1>Citadel　/　四人同步提词</h1><main><section><video controls muted playsinline id="film" src="../Citadel_clean_60fps.mp4" poster="../thumb/01.jpg"></video>
<div id="people"></div><small>点击成员从该段开始，默认连续播放。只读大号英文。</small><p><label><input type="checkbox" id="solo"> 本人段落结束时暂停</label>　<a href="Citadel_四人英文讲稿.pdf">打印讲稿</a></p></section>
<section><h3 id="who"></h3><span id="time"></span><progress max="5" id="bar"></progress><div id="now"></div><small id="cue"></small><p id="next"></p><hr><small id="tip"></small></section></main>
<script>const [s,cuts,theme,tips]=DATA;
const $=id=>document.getElementById(id),v=$('film'),tm=x=>[Math.floor(x/60),Math.floor(x%60)].map(a=>String(a).padStart(2,'0')).join(':');
let stop=270,last=-1;
function person(i){return cuts.slice(1).findIndex(a=>i<a)}
function go(x){stop=cuts[person(x)+1]*5;v.currentTime=x*5;v.play()}
theme.forEach((_,j)=>{const b=document.createElement('button');b.textContent='成员 '+(j+1)+' · '+tm(cuts[j]*5);b.onclick=()=>go(cuts[j]);$('people').appendChild(b)})
v.onplay=()=>stop=cuts[person(Math.min(v.currentTime/5,53))+1]*5;
function paint(){let t=v.currentTime;if($('solo').checked&&!v.paused&&t>=stop){v.pause();v.currentTime=stop-.01;t=stop-.01}
let i=Math.min(53,Math.floor(t/5)),j=person(i);$('bar').value=t-5*i;
if(last!==i){last=i;$('who').textContent='成员 '+(j+1)+'  /  '+theme[j];$('time').textContent=tm(5*i)+' – '+tm(5*i+5);$('now').textContent=s[i];$('tip').textContent=tips[j];$('cue').textContent=i===53?'全片结束':i+1===cuts[j+1]?'下一句换成员 '+(j+2):'下一句';$('next').textContent=s[i+1]||'';[...$('people').children].forEach((b,k)=>b.classList.toggle('on',k===j))}requestAnimationFrame(paint)}paint()</script></html>""".replace('DATA',json.dumps([s,cuts,theme,tips],ensure_ascii=False))
(p/'同步提词.html').write_text(h,encoding='utf8')
Path('work/prompt.js').write_text(h.split('<script>')[1].split('</script>')[0],encoding='utf8')
with zipfile.ZipFile('四人讲稿.zip','w',zipfile.ZIP_DEFLATED) as z:
 for f in [*p.glob('*.txt'),*p.glob('*.pdf')]:z.write(f,f.name)
with zipfile.ZipFile('四人讲稿.zip') as z:assert len(z.namelist())==5 and not z.testzip()
