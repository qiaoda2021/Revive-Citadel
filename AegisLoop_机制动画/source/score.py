"""AegisLoop / Night Shift. Original 32 s underscore and sound design.
Run with Python 3 and NumPy; produces a stereo PCM master in the temp work folder.
All oscillators, noise, impulses and cues are synthesized here. No input media.
"""
from pathlib import Path
import tempfile
import wave
import numpy as np

SR = 48000
L = SR * 32
TWO_PI = 2 * np.pi
target = Path(tempfile.gettempdir()) / 'AegisLoop_Motion011' / 'score.wav'
target.parent.mkdir(parents=True, exist_ok=True)
rng = np.random.default_rng(8452)
bed = np.zeros((2, L))
drums = np.zeros_like(bed)
foley = np.zeros_like(bed)
space = np.zeros_like(bed)


def time(duration):
    return np.arange(round(duration * SR)) / SR


def hz(midi):
    return 440. * 2 ** ((midi-69)/12)


def sine(cycles):
    return np.sin(TWO_PI*cycles)


def rise(t, fade):
    a = np.clip(t/fade, 0, 1)
    return a*a*(3-2*a)


def window(t, attack, decay):
    return rise(t, attack)*rise(t[-1]-t, decay)


def noise(t, low, high, slope=0):
    """A band of shaped noise; high and low cutoffs are in Hz."""
    n = len(t)
    k = np.maximum(np.fft.rfftfreq(n, 1/SR), 1.)
    gain = rise(k-.65*low, .5*low)*rise(high*1.15-k, .4*high)*k**slope
    sig = np.fft.irfft(np.fft.rfft(rng.normal(size=n))*gain, n=n)
    return sig / max(sig.std(), 1e-9)


def place(bus, at, signal, pan=0, send=0):
    start = round(at*SR)
    a, b = max(start,0), min(L, start+len(signal))
    if b <= a:
        return
    theta = np.pi/4 * (1 + pan)
    for idx, mul in enumerate((np.cos(theta), np.sin(theta))):
        d = (signal*mul)[a-start:b-start]
        bus[idx, a:b] += d
        if send:
            space[idx, a:b] += send*d


def haze(at, seconds, pitches, gain):
    """Stereo, slowly beating, low-passed four-voice strings."""
    t = time(seconds + 1.3)
    env = window(t, min(.92, .40*seconds), 1.35)
    for j, note in enumerate(pitches):
        base = hz(note)
        colour = rng.random()
        for side in (-1,1):
            pan = side*(.29+.20*(j%3))
            delay = rng.uniform(.01, .13)
            drift = sine((.11+j*.021)*t + colour + .085*side)
            phase = base*(1+side*.00155)*t + .069*drift + colour
            breath = (.75+.17*sine(.29*t+.4*j)+.08*drift)
            x = (sine(phase)+.29*sine(phase*2+.09)+.14*sine(phase*3+.1)
                 +.06*sine(phase*4+.13)+.031*sine(phase*5+.03))
            place(bed, at+delay-.20, .025*gain*env*breath*x, pan, .20)


def bass(at, note, length, gain):
    t = time(length)
    f = hz(note)
    p = f*t + .08*(1-np.exp(-60*t))
    x = sine(p)+.4*sine(2*p+.04)+.16*sine(3*p+.09)+.05*sine(4*p)
    x *= window(t, .023, min(length*.44, .35))*(.58+.42*np.exp(-2.8*t))
    place(bed,at,.16*gain*x)


def keys(at, note, strength, pan=0, tail=.48):
    """A soft, slightly inharmonic felt pluck."""
    t = time(tail*5.8+.06)
    p = hz(note)*t
    x = (sine(p+.026*sine(2*p)*np.exp(-24*t))*np.exp(-t/tail)
         +.27*sine(2.0008*p+.1)*np.exp(-t/(tail*.52))
         +.24*sine(3.006*p+.2)*np.exp(-t/(tail*.21))
         +.08*sine(4.022*p)*np.exp(-t/(tail*.11)))
    x *= window(t, .009, .04)
    place(bed,at,.102*strength*x,pan,.39)
    place(bed,at+.375,.018*strength*x,-pan,.62)


def mallet(at, note, amp=.15, pan=0, tail=.53):
    """Glass and wood, emphasizing the pitched transient of a UI action."""
    t = time(tail*5.6)
    p = hz(note)*t
    x = (sine(p)*np.exp(-t/tail) + .19*sine(p*2.005)*np.exp(-2.9*t/tail)
         + .13*sine(p*3.016)*np.exp(-6*t/tail)
         + .098*sine(p*5.02)*np.exp(-17*t/tail))
    x = x * window(t, .0045, .038)
    place(foley,at,x*amp,pan,.44)


def impact(at, amp, high=131., low=51., length=.52, pan=0):
    t = time(length)
    p = low*t+(high-low)*.032*(1-np.exp(-t/.032))
    sig = sine(p)+.08*sine(2*p)*np.exp(-12*t)
    place(drums,at,amp*window(t,.002,.052)*np.exp(-4.85*t/length)*sig,pan)


def dust(at, amp, pan, duration=.084, lo=4300., hi=9800.):
    t = time(duration)
    x = noise(t,lo,hi,-.4)
    x *= np.exp(-5.4*t/duration)*window(t,.001,.012)
    place(drums,at,amp*x,pan,.14)


def whoosh(at, duration, intensity=1., start=-.5, end=.36, bright=False):
    """Pass-by with a moving band of air; 'at' is the cut, not its onset."""
    t = time(duration)
    x = t/duration
    e = rise(x,.74)**2 * rise(1-x,.29)**1.7
    s = .037*noise(t, 155,790,-.8)*e
    s += .017*noise(t,780,4300,-.45)*e**2
    if bright:
        s += .009*noise(t,3900,9100)*e**3
    place(foley, at-duration*.74, .75*intensity*s,start+(end-start)*rise(x,.92),.27)


def sonar(at, freq, amp, pan):
    t = time(.46)
    z = amp*window(t,.013,.28)*np.exp(-7.4*t)
    sweep = freq*t + freq*.052*(1-np.exp(-t/.14))
    place(foley,at,z*(sine(sweep)+.13*sine(2*sweep)),pan,.29)


# B minor to D major, 120 BPM.  The last two bars are allowed to breathe.
# Time, length, bass, upper-voices, intensity.
score = [
    (0,2,35,[54,57,61,62],.86),
    (2,2,31,[54,57,59,62],.93),
    (4,2,28,[52,55,59,62],.96),
    (6,2,33,[52,57,59,61],.87),
    (8,2,38,[54,57,61,64],.96),
    (10,2,31,[54,57,59,62],.96),
    (12,2,35,[54,59,62,64],1.0),
    (14,2,31,[55,59,62,69],1.06),
    (16,2,33,[57,61,64,71],1.05),
    (18,3,35,[57,62,66,73],1.07),
    (21,2.5,28,[55,59,62,66],.90),
    (23.5,2,33,[52,57,62,64],.82),
    (25.5,1.5,33,[52,57,61,64],.84),
    (27,4.5,38,[54,57,64,69],1.15),
]
for when, seconds, low, chord, level in score:
    haze(when, seconds, chord, level)
    bass(when,low,seconds+.055,.80*level)
    if when <= 20:
        bass(when+.765,low+12,.295,.24*level)
        bass(when+1.505,low+7,.33,.24*level)
    if when < 21:
        notes = [chord[0],chord[2],chord[1],chord[3],chord[1]]
        for i, delta in enumerate((.0,.375,.75,1.25,1.75)):
            if when < 4 and i in (1,4):
                continue
            if when in (14,16,18) and delta>1.27:
                continue
            weight = (.61,.28,.44,.47,.26)[i]*(.73 if when<6 else 1.)
            keys(when+delta,notes[i],weight,.32*(-1)**i,.24)

for when, note, weight in [
    (.20,71,.89),(.95,73,.48),(1.45,74,.65),(2.46,69,.6),(2.96,66,.42),
    (4.20,67,.50),(4.95,66,.31),(5.20,64,.34),(7.23,69,.56),(7.60,73,.48),
    (8.08,74,.78),(8.82,69,.5),(9.34,66,.64),(10.76,71,.66),(11.45,69,.44),
    (12.1,66,.63),(12.85,71,.52),(13.36,73,.39),(14.12,71,.74),
    (14.89,67,.38),(16.12,73,.59),(16.89,69,.38),(18.12,74,.62),
    (18.89,71,.38),(20.17,73,.48),(20.55,74,.54),(21.09,71,.61),
    (21.84,67,.33),(22.09,66,.47),(23.51,69,.63),(24.24,64,.41),
    (25.56,64,.48),(26.27,69,.47),(26.66,73,.4),(27.12,74,.75),
    (27.84,69,.54),(28.11,66,.48),(29.05,71,.53),(29.56,69,.36),
    (30.01,62,.70),(30.035,66,.59),(30.075,74,.46)
]:
    keys(when,note,weight,rng.uniform(-.38,.38), .64 if when<27 else .93)

# Soft, half-time pulse. A little breath between notes and around the gates.
for i in range(15):
    at = 2*i
    if i in (12,13):
        continue
    impact(at, .19 if i<4 else .23,high=152.,low=54.)
    if 1<=i<11:
        impact(at+.75,.108,high=98.,low=56.,length=.38)
    if 3<=i<10:
        impact(at+1.50,.086,high=89.,low=56.,length=.32)
    if 1<=i<11:
        dust(at+1.003,.041,.02,.215,580,5800)
        dust(at+1.024,.024,-.18,.102,1300,5400)
        impact(at+1.004,.063,high=265.,low=183.,length=.16)
        for j in range(4):
            dust(at+.25+.5*j+rng.uniform(-.008,.008),
                 rng.uniform(.012,.021),rng.uniform(-.36,.36),.115)
        if i>=4:
            for j in [0,3,4,7]:
                dust(at+.125+.25*j,.007,.27*(-1)**j,.071)

# Two packets take different paths to one storefront.
whoosh(.45, .75,.63,-.79,.12,True)
mallet(.52,78,.10,-.22,.35)
whoosh(1.85,1.02,.60,-.55,.19)
sonar(1.58,325,.085,-.34)
whoosh(3.23,1.05,.75,.39,-.17,True)
for j in range(3):
    sonar(3.34+j*.64,493.883,.071,-.4+j*.32)
    dust(3.35+j*.64,.019,-.36+j*.32,.053,2200,8300)

# Shield impact, short diffuse flecks, clean passage.
whoosh(5.85,.71,1.18,-.58,.1)
impact(5.85,.39,high=192.,low=43.,length=.76)
dust(5.85,.117,.1,.49,130,2650)
for i in range(21):
    z = rng.uniform(0,.38)
    dust(5.853+z,.044*np.exp(-5*z),rng.uniform(-.84,.63),.11,
         rng.uniform(1500,4200),rng.uniform(5500,10700))
whoosh(6.60,.77,.66,-.24,.69,True)
mallet(6.60,76,.145,.39,.45)
mallet(6.70,81,.062,.44,.32)

# Backup and correction: echoed notes moving from original to copy.
whoosh(8,1.38,.96,.61,-.38,True)
for i, pitch in enumerate([62,66,69,74]):
    mallet(9.02+.375*i,pitch,.079,-.54+i*.36,.28)
    sonar(9.02+.375*i,hz(pitch-12),.038,-.48+i*.32)
whoosh(10.38,1.57,.57,-.57,.60)
for i, pitch in enumerate([59,62,66,71,74,78]):
    mallet(11.08+.365*i,pitch,.058,.37-.05*i,.23)
    dust(11.08+.365*i,.029,.33,.058,1300,6500)
whoosh(13.11,1.52,.55,-.14,.54,True)
whoosh(14,1.1,.90,.58,-.58,True)

# Each of the three gates gets its own note in the same rising triad.
for gate, (when,pitch) in enumerate([(15.50,74),(17.50,76),(19.50,78)]):
    pan = (gate-1)*.40
    whoosh(when,.60,.60,pan-.19,pan+.19,True)
    impact(when,.16,107,58,.42,pan*.32)
    mallet(when,pitch,.167,pan,.54)
    mallet(when+.072,pitch+12,.049,pan,.34)
    dust(when+.003,.035,pan,.096,2800,7700)

# Authorization latch, switchover, then a quiet heartbeat in two parts.
whoosh(21,1.23,.94,.62,-.39,True)
impact(21,.21,115,47,.56)
for pos in (22.6,23.5):
    whoosh(pos,.34,.66,-.5,.43)
    dust(pos,.066,.1,.074,900,6800)
    impact(pos,.136,655,218,.092)
    mallet(pos+.011,71 if pos<23 else 76,.092,.09,.31)
for j in range(3):
    pos = 24.08+.91*j
    impact(pos,.29,118,66,.41)
    impact(pos+.179,.185,127,77,.30)
    impact(pos,.102,203,132,.225)
    impact(pos+.179,.057,231,154,.173)
    dust(pos,.018,0,.15,155,780)

# Returning to the store. An audible shipping update, then a fading chord.
whoosh(27,1.50,1.04,-.56,.47,True)
impact(27,.29,122,49,.8)
mallet(28.40,78,.155,.14,.52)
mallet(28.535,81,.117,.19,.76)
mallet(30.05,74,.077,-.08,.82)
mallet(30.15,81,.035,.13,.70)


def room(x):
    """Stereo early reflections plus two decorrelated filtered tails."""
    wet = np.zeros_like(x)
    rt = time(2.07)
    count = 1 << (L+len(rt)-1).bit_length()
    for i in range(2):
        sig = .73*x[i] + .27*x[1-i]
        for lag,vol in ((.053,.20),(.092,.15),(.142,.11),(.182,.09)):
            n = int((lag+.012*i)*SR)
            wet[i,n:] += sig[:-n]*vol
        ir = (noise(rt,180,5400,-.29)*np.exp(-rt*4.41)
              + noise(rt,280,2800,-.33)*np.exp(-rt*3.22))
        ir *= rise(rt-.026,.049)
        ir *= .54/np.linalg.norm(ir)
        wet[i] += np.fft.irfft(np.fft.rfft(sig,count)*np.fft.rfft(ir,count),count)[:L]
    return wet


clock = time(32)
pump = 1-.102*np.exp(-11*(clock % .5))
music = bed*pump + drums + foley + room(space)
music *= rise(clock,.058) * rise(32-clock,1.12)
music -= np.mean(music,axis=1,keepdims=True)
music = .86 * np.tanh(music * 2.45)
music += (rng.random(music.shape)-rng.random(music.shape))/65536
pcm = np.rint(music.T*32767).astype('<i2')
with wave.open(str(target),'wb') as out:
    out.setparams((2,2,SR,0,'NONE','not compressed'))
    out.writeframes(pcm.tobytes())
print('Night Shift:',target)
print('Length: %.3f s | RMS %.2f dBFS, sample peak %.2f dBFS, correlation %.3f' %
      (len(pcm)/SR, 10*np.log10((music**2).mean()),20*np.log10(np.abs(music).max()),np.corrcoef(music)[0,1]))
