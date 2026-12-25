from pathlib import Path
p=Path('film.cjs')
s=p.read_text(encoding='utf8')
s=s.replace('badge(0,263,246,...foot)','badge(0,263,246,foot[0],foot[2],foot[1])').replace("Try a real/purchase.","Test the/checkout.").replace("pulse(25,endY,t*.8,a(red,0),0)","dot(25,endY,30+fr(t*.81)*16,null,a(red,.54*(1-fr(t*.81))),1.7)")
s=s.replace('function stack(n,t){',Path('extras.tmp').read_text(encoding='utf8')+'\nfunction stack(n,t){\n if(n===12)return ruleEdit(t)\n if(n===17)return approval(t)')
s=s.replace('let u=out(ct,0,1.16),e=sm(ct,m-.76,.76)','let u=out(ct,0,1.06),e=sm(ct,m-.53,.53)').replace('sm(ct,0,.61)','sm(ct,0,.48)')
s=s.replace(' title(n,t)\n // The playback',' title(n,t)\n // The playback')
s=s.replace(' title(n,t)\n // A fine',''' // A short J-cut lets the next title lead the incoming diagram in the master.
 // Stand-alone inserts instead fade to the clean backdrop.
 let lead=caption?.52:0
 if(n<27&&t+lead>=10)title(n+1,t+lead-10)
 else title(n,n===27?Math.min(9.99,t+lead):n===1?t+lead*sm(t,8,1):t+lead)
 // A fine''')
s=s.replace('let z=isWide?72:isHero?157:105','let z=isWide?72:isHero?157:105')
s=s.replace('if(n<27&&t+lead>=10)','if(n<27&&t+lead>=10)')
s=s.replace('sm(t,9.36,.57)','sm(t,9.46,.54)').replace('sm(t,9.29+i*.09,.65)','sm(t,9.31+i*.09,.60)')
s=s.replace('let k=out(t,2.6,2)','let k=out(t,2.6,2)').replace('224+24*sin(t*.75)','250+19*sin(t*.75)')
s=s.replace("if(mode==='video')encode(0,16200,'Citadel_60fps.mp4')","if(mode==='video')encode(0,16200,'Citadel_60fps.mp4')\nif(mode==='clean')encode(0,16200,'Citadel_clean_60fps.mp4',false)")
s=s.replace('if(n===27)e=0','if(n===27)e=0').replace('if(n==27)e=0','if(n==27)e=0')
p.write_text(s,encoding='utf8')
