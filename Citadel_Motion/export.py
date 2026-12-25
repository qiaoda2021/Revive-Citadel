from pathlib import Path
import subprocess as sub,sys,json,concurrent.futures as cf
def run(*args):
 p=sub.run(args,stdout=sub.PIPE,stderr=sub.STDOUT,encoding='utf8',errors='replace')
 log={'args':args,'output':p.stdout,'code':p.returncode}
 print(json.dumps(log,ensure_ascii=False),flush=True)
 p.check_returncode()
 return log
def ff(*args):
 return run("ffmpeg","-v","error","-xerror","-y",*args)
m='Citadel_60fps.mp4'
c='Citadel_clean_60fps.mp4'
def clips():
 seg=ff('-i',c,'-c','copy','-f','segment','-segment_time','10','-segment_start_number','1','-segment_format_options','movflags=+faststart','-reset_timestamps','1','clips/%02d.mp4')
 return [seg,ff('-i',c,'-frames:v','600','-c','copy','-movflags','+faststart','clips/01.mp4')]
def lite():
 return ff('-i',m,'-vf','scale=1280:720:flags=lanczos','-filter_threads','3','-c:v','libx264','-threads','7','-crf','17','-preset','veryfast','-movflags','+faststart','Citadel_720p60.mp4')
def preview():
 return ff('-ss','170','-i',m,'-frames:v','1200','-c','copy','-movflags','+faststart','Preview_20s.mp4')
def qc(f,o):
 return run(sys.executable,'motion_check.py',f,o)
with cf.ThreadPoolExecutor(max_workers=3) as pool:
 res=[pool.submit(*act) for act in [(preview,),(clips,),(lite,),(qc,m,'motion.json'),(qc,c,'clean.json')]]
 logs=[r.result() for r in res]
Path('work/post.json').write_text(json.dumps(logs,ensure_ascii=False,indent=2),encoding='utf8')
run(sys.executable,'review.py')

