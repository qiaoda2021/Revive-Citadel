from PIL import Image,ImageDraw,ImageFont
import math,subprocess,functools,sys
S=[s.strip().split('|') for s in open('shots.txt',encoding='utf-8-sig')]
B='#0b1626'; P='#14263b'; W='#f6f4e9'; G='#65ebc5'; R='#ff9078'; Y='#ffd079'; M='#a5b9ce'; L='#324760'
@functools.lru_cache(None)
def font(z,b):return ImageFont.truetype('C:/Windows/Fonts/'+['segoeui','segoeuib','consola'][b]+'.ttf',z)
def txt(x,y,s,z=23,c=W,b=1,a='lm',w=1200):
 while font(z,b).getlength(s)>w:z-=1
 d.text((x,y),s,c,font(z,b),anchor=a)
def mid(x,y,s,z=23,c=W,b=1,w=500):txt(x,y,s,z,c,b,'mm',w)
def box(x,y,h,k,c=P,r=16,o=None):d.rounded_rectangle((x,y,x+h,y+k),r,c,o,2)
def dot(x,y,r,c):d.ellipse((x-r,y-r,x+r,y+r),fill=c)
def line(a,b,c=L,n=3):d.line([a,b],c,n)
def ease(v):
 v=min(1,max(0,v));return v*v*(3-2*v)
def wire(a,b,v,c):
 line(a,b);p=tuple(x+(y-x)*ease(v) for x,y in zip(a,b));line(a,p,c,4)
 if v>0:dot(*p,7,c)
vals={3:['Block','Flag','Fix?'],5:['Allowed','Read only','Excluded'],9:['Receipt','Match','Repeat'],12:['Signed in','Owns order','Unchanged'],13:['Pass','Pass','Pass'],17:['Passed','High risk','Ask owner'],20:['Saved','Recorded','Rolled back'],21:['Ready','In progress','Not started'],23:['A','B','C'],24:['≥ 85%','≤ 15%','100%'],26:['CNY 999','CNY 299','CNY 2,999']}
def frame(n,t):
 global d
 title,kind,labels,s1,s2,*_=S[n-1];a=labels.split(',')
 im=Image.new('RGB',(1280,720),B);d=ImageDraw.Draw(im)
 for x in range(595,1220,32):
  for y in range(130,550,32):dot(x,y,1.3,L)
 for i in range(3):box(65+i*12,41,8,[24,34,24][i],G,1)
 txt(116,55,'CITADEL',28)
 chapter=next(v for j,v in [(4,'THE PROBLEM'),(9,'SITE PROTECTION'),(17,'REPAIR LAB'),(21,'RELEASE'),(25,'VALIDATION'),(27,'BUSINESS MODEL'),(28,'VISION')] if n<j)
 txt(1216,56,chapter+'    /    %02d'%n,19,M,2,'rm')
 line((64,100),(1216,100))
 tag=next(v for j,v in [(4,'SHOP SCENARIO'),(9,'DESIGN MODEL'),(21,'SIMULATION'),(22,'PROJECT STATUS'),(24,'PLANNED STUDY'),(25,'TARGETS  /  NOT RESULTS'),(26,'PILOT PLAN'),(27,'PROPOSED PRICING'),(28,'DESIGN GOAL')] if n<j)
 col=Y if 21<=n<=26 else G
 txt(68,202,tag,21,col,2)
 titles=title.split('/')
 for i,k in enumerate(titles):txt(62,315+88*i+int(24*(1-ease(t*1.5))),k,108 if n==4 else 79,W if not i else col,w=515)
 if n==4:txt(68,416,'Website security for small teams',27,M,0)
 if n==27:txt(68,492,'CITADEL',28,G)
 x=902
 if kind=='rows':
  for i,k in enumerate(a):
   v=ease((t-[.2,2.2,5][i])*1.3);y=215+i*116;X=633+int(20*(1-v));c=(R if (n,i) in [(3,2),(9,0),(12,0),(17,1),(20,2)] else Y if n in [24,26,23] or (n,i) in [(17,2),(21,1)] else M if (n,i) in [(5,2),(21,2)] else G)
   box(X,y-46,540,92,P,15,L);txt(X+28,y,k,26,W if v else M); 
   if v:txt(X+510,y,vals[n][i],int(18+v*8),c,1,'rm',225)
   else:txt(X+510,y,'...',26,M,1,'rm')
 elif kind=='shop':
  y=145+int(18*(1-ease(t)))
  box(704,y,396,390,W,23);mid(x,y+37,a[0],21,B,2)
  d.arc((937,y+98,994,y+161),260,100,B,9);box(842,y+95,112,94,B,24);box(842,y+94,112,25,B,1)
  for j in range(3):
   u=y+76+6*math.sin(t*2+j);line((876+j*21,u),(879+j*21,u-14),'#238675',4)
  mid(x,y+223,'House blend    /    1 bag',22,B)
  ok=t>=5;box(732,y+260,340,68,(R if n==14 else G) if ok else B,12);mid(x,y+292,a[2] if ok else a[1],25,B if ok else W)
  mid(x,y+356,'CORNER COFFEE',17,B,2)
 elif kind in ['pair','switch']:
  sw=kind=='switch';active=int(t>=5) if n==18 else int(t<5)
  for i in range(2):
   y=226+209*i;c=(G if i==active else R if n==19 and i and t>=2 else L) if sw else (G if not i else R)
   v=1 if sw else (t-.6-4.4*i)/1.6
   wire((804,331),(954,y),v,c)
   if not sw and i and n in [7,16] and t>5.7:dot(884,386,17,R);line((874,386),(894,386),B,5)
   box(941,y-76,262,152,P,18,c if v>0 else L)
   if not sw:dot(1072,y-42,12,M);d.pieslice((1049,y-27,1095,y+6),180,360,M)
   mid(1072,y+7 if not sw else y-19,a[i+1],24)
   status=('LIVE' if i==active else 'FAILED' if i and n==19 else 'STANDBY') if sw else ('ALLOWED' if n==7 else 'VISIBLE') if not i else 'BLOCKED' if n in [7,16] else 'VISIBLE'
   if v>.8:mid(1072,y+47 if not sw else y+24,status,20,c if c!=L else M,2)
  box(610,265,201,132,W,14);mid(710,331,a[0],26,B)
 elif kind in ['map','loop']:
  points=[(723,232),(1081,232),(1081,441),(723,441)] if kind=='loop' else [(687,336),(902,336),(1117,336)]
  count=len(points)
  for i in range(4 if count==4 else 2):wire(points[i],points[(i+1)%count],(t-.7)*(count if count==4 else 2)/8-i,G)
  for i,(u,y) in enumerate(points):
   on=t>=i*8/(4 if count==4 else 2);c=R if n==15 and not i else G
   box(u-89,y-53,178,106,P,16,c if on else L);mid(u,y-20,'0'+str(i+1),19,c if on else M,2);mid(u,y+16,a[i],22,W,1,162)
  if count==4:mid(x,337,'CITADEL',22,G,2)
 else:
  mid(x,176,a[0] if n==25 else '30 SITES',36,Y)
  for i in range(30):
   u=670+i%10*51;y=240+i//10*56
   c=(G if i<10 else L) if n==25 else (Y if i<20 else G)
   box(u,y,39,40,c if t>(i*.2 if i<20 else 5+(i-20)*.21) else P,7)
  mid(x,458,a[1] if n==25 else '20 seeded   /   10 clean',27)
  if t>=5:mid(x,506,a[2],23,G)
 line((64,570),(1216,570));mid(640,631,s1 if t<5 else s2,32,W,0,1160)
 box(64,698,1152,4,L,2);box(64,698,int(1152*(n-1+t/10)/27)+2,4,G,2)
 return im
if __name__=='__main__':
 p=subprocess.Popen('ffmpeg -loglevel error -y -f rawvideo -pix_fmt rgb24 -s 1280x720 -r 12 -i - -vf fps=24 -c:v libx264 -threads 6 -preset veryfast -crf 17 -g 120 -pix_fmt yuv420p -movflags +faststart Citadel.mp4'.split(),stdin=subprocess.PIPE)
 for n in range(1,28):
  for i in range(120):p.stdin.write(frame(n,i/12).tobytes())
 p.stdin.close();sys.exit(p.wait())
