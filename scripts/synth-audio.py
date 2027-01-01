import numpy as np, wave
SR=44100
rng=np.random.default_rng(7)
def save(name,x,peak=0.89):
    x=np.asarray(x,dtype=np.float64)
    m=np.max(np.abs(x)) or 1
    x=x/m*peak
    # soft clip
    x=np.tanh(x*1.2)/np.tanh(1.2)
    d=(x*32767).astype(np.int16)
    with wave.open(name,'wb') as w:
        w.setnchannels(1 if d.ndim==1 else d.shape[1]); w.setsampwidth(2); w.setframerate(SR); w.writeframes(d.tobytes())
def env(n,a,d,curve=3.0):
    t=np.arange(n)/SR
    at=np.clip(t/max(a,1e-4),0,1)
    return at*np.exp(-curve*t/d)
def noise(n): return rng.standard_normal(n)
def lp(x,a):
    y=np.zeros_like(x); p=0
    for i in range(len(x)):
        p+=a*(x[i]-p); y[i]=p
    return y
def fftband(x,lo,hi):
    X=np.fft.rfft(x); f=np.fft.rfftfreq(len(x),1/SR)
    g=1/(1+(lo/np.maximum(f,1))**4)/(1+(f/hi)**4)
    return np.fft.irfft(X*g,len(x))

def impact(dur=1.6, heavy=1.0):
    n=int(SR*dur); t=np.arange(n)/SR
    # sub thump with pitch drop
    f=45+70*np.exp(-t*18)
    thump=np.sin(2*np.pi*np.cumsum(f)/SR)*np.exp(-t*5.5)*1.2*heavy
    # metallic clang: inharmonic partials
    clang=np.zeros(n)
    for k,fr in enumerate([412,623,947,1319,1877,2531,3119,4021]):
        clang+=np.sin(2*np.pi*fr*t+rng.uniform(0,6.28))*np.exp(-t*(2.2+k*0.9))*(0.5/(1+k*0.5))
    # transient crack
    crack=fftband(noise(n),1500,9000)*np.exp(-t*60)*1.5
    # debris rattle
    ratt=fftband(noise(n),300,3000)*np.exp(-t*7)*0.25
    return thump+clang*0.8+crack+ratt
def tagdrop(dur=1.4):
    n=int(SR*dur); t=np.arange(n)/SR
    x=np.zeros(n)
    # chain jingle then clink
    for i,st in enumerate([0.0,0.05,0.11,0.16]):
        s=int(st*SR); m=n-s; tt=np.arange(m)/SR
        x[s:]+=np.sin(2*np.pi*rng.uniform(3800,6200)*tt)*np.exp(-tt*40)*0.25
    s=int(0.22*SR); m=n-s; tt=np.arange(m)/SR
    for k,fr in enumerate([1850,2790,3910,5230]):
        x[s:]+=np.sin(2*np.pi*fr*tt)*np.exp(-tt*(6+k*3))*0.35/(k+1)
    x[s:]+=np.sin(2*np.pi*120*tt)*np.exp(-tt*25)*0.6
    x[s:]+=fftband(noise(m),2000,8000)*np.exp(-tt*90)*0.6
    return x
def slash(dur=0.9):
    n=int(SR*dur); t=np.arange(n)/SR
    sw=fftband(noise(n),800,7000)
    e=np.exp(-((t-0.12)/0.07)**2)*1.2+np.exp(-t*9)*0.3
    metal=np.zeros(n)
    for k,fr in enumerate([2200,3150,4400,5900]):
        metal+=np.sin(2*np.pi*fr*t)*np.exp(-t*(8+k*4))*0.2
    tail=fftband(noise(n),200,1200)*np.exp(-t*6)*0.3
    return sw*e+metal+tail
def whoosh(dur=1.6):
    n=int(SR*dur); t=np.arange(n)/SR
    e=np.sin(np.pi*np.clip(t/dur,0,1))**2
    return fftband(noise(n),150,2500)*e

save('impact.wav',impact())
save('impact_heavy.wav',impact(2.2,1.5))
save('tag_drop.wav',tagdrop())
save('slash.wav',slash())
save('whoosh.wav',whoosh())

# ---------------- music: original dark heroic loop, ~ D minor, 100 bpm ----------------
bpm=100; beat=60/bpm; bar=4*beat
bars=16; N=int(SR*bar*bars)
L=np.zeros(N+SR*3); R=np.zeros(N+SR*3)
def add(buf_l,buf_r,start,x,pan=0.0,gain=1.0):
    s=int(start*SR); e=min(len(buf_l),s+len(x)); x=x[:e-s]
    buf_l[s:e]+=x*gain*np.cos((pan+1)*np.pi/4); buf_r[s:e]+=x*gain*np.sin((pan+1)*np.pi/4)
def note(m): return 440*2**((m-69)/12)
def saw(f,n,det=0.0):
    t=np.arange(n)/SR
    x=np.zeros(n)
    for h in range(1,14):
        x+=np.sin(2*np.pi*f*(1+det)*h*t)/h
    return x
def brass(m,dur,vel=1.0):
    n=int(SR*(dur+0.25)); t=np.arange(n)/SR
    f=note(m)
    x=saw(f,n)+saw(f,n,0.006)*0.7+saw(f,n,-0.006)*0.7
    x=fftband(x,20,900+2200*vel)
    a=np.clip(t/0.06,0,1); rel=np.clip((dur+0.25-t)/0.25,0,1)
    return x*a*rel*np.exp(-t*0.6)*vel
def strings(m,dur):
    n=int(SR*(dur+0.6)); t=np.arange(n)/SR
    f=note(m)
    x=saw(f,n,0.004)+saw(f,n,-0.005)+0.5*np.sin(2*np.pi*f*t)
    x=fftband(x,40,3500)
    a=np.clip(t/0.5,0,1); rel=np.clip((dur+0.6-t)/0.6,0,1)
    vib=1+0.004*np.sin(2*np.pi*5.2*t)
    return x*a*rel*vib
def choir(m,dur):
    n=int(SR*(dur+0.8)); t=np.arange(n)/SR
    f=note(m); x=np.zeros(n)
    for dt in [-0.008,0,0.009]:
        ph=2*np.pi*f*(1+dt)*t
        x+=np.sin(ph)+0.5*np.sin(2*ph)+0.25*np.sin(3*ph)
    x=fftband(x,150,2600)
    a=np.clip(t/0.7,0,1); rel=np.clip((dur+0.8-t)/0.8,0,1)
    return x*a*rel
def kick():
    n=int(SR*0.6); t=np.arange(n)/SR
    f=42+110*np.exp(-t*22)
    return np.sin(2*np.pi*np.cumsum(f)/SR)*np.exp(-t*7)+fftband(noise(n),1000,5000)*np.exp(-t*120)*0.4
def taiko():
    n=int(SR*1.1); t=np.arange(n)/SR
    f=70+60*np.exp(-t*15)
    body=np.sin(2*np.pi*np.cumsum(f)/SR)*np.exp(-t*4)
    skin=fftband(noise(n),200,1800)*np.exp(-t*14)*0.6
    return body+skin
def snare():
    n=int(SR*0.35); t=np.arange(n)/SR
    return fftband(noise(n),1200,7000)*np.exp(-t*16)+np.sin(2*np.pi*190*t)*np.exp(-t*25)*0.5
def hat():
    n=int(SR*0.08); t=np.arange(n)/SR
    return fftband(noise(n),6000,14000)*np.exp(-t*60)
def anvil():
    n=int(SR*1.2); t=np.arange(n)/SR; x=np.zeros(n)
    for k,fr in enumerate([1240,1870,2630,3520,4710]):
        x+=np.sin(2*np.pi*fr*t)*np.exp(-t*(5+k*2))*0.3/(k+1)
    x+=fftband(noise(n),3000,10000)*np.exp(-t*150)*0.5
    return x
def bass(m,dur):
    n=int(SR*dur); t=np.arange(n)/SR; f=note(m)
    x=np.sin(2*np.pi*f*t)+0.4*saw(f,n)
    x=fftband(x,20,700)
    return x*np.clip(t/0.01,0,1)*np.exp(-t*3.5)

# chord progression per bar (midi roots), D minor heroic
prog=[38,38,34,36, 38,41,36,33, 38,38,34,36, 43,41,33,38]
thirds=[3,3,4,4, 3,4,4,3, 3,3,4,4, 4,4,3,3]
mel=[  # (bar, beat, midi, beats)
]
theme=[(0,0,62,1.5),(0,1.5,65,0.5),(0,2,69,2),(1,0,67,1),(1,1,65,1),(1,2,64,2),(2,0,65,1.5),(2,1.5,64,0.5),(2,2,62,2),(3,0,64,3),(3,3,61,1),
       (4,0,62,1.5),(4,1.5,65,0.5),(4,2,69,1),(4,3,70,1),(5,0,69,2),(5,2,65,2),(6,0,67,1.5),(6,1.5,69,0.5),(6,2,72,2),(7,0,69,4),
       (8,0,74,1.5),(8,1.5,72,0.5),(8,2,69,2),(9,0,70,1),(9,1,69,1),(9,2,67,2),(10,0,65,1.5),(10,1.5,67,0.5),(10,2,69,2),(11,0,67,2),(11,2,64,2),
       (12,0,67,1),(12,1,70,1),(12,2,74,2),(13,0,72,1.5),(13,1.5,70,0.5),(13,2,69,2),(14,0,69,1),(14,1,67,1),(14,2,64,1),(14,3,67,1),(15,0,62,4)]
for b in range(bars):
    t0=b*bar
    root=prog[b]
    inten=0.55 if b<4 else (0.8 if b<8 else 1.0)
    # strings pad
    for m,p in [(root+12,-0.5),(root+12+thirds[b],0.5),(root+19,0.2)]:
        add(L,R,t0,strings(m,bar),p,0.10*inten)
    if b>=4:
        for m,p in [(root+24,-0.3),(root+24+thirds[b],0.3)]:
            add(L,R,t0,choir(m,bar),p,0.05*inten)
    # bass ostinato eighths
    for e in range(8):
        add(L,R,t0+e*beat/2,bass(root-12 if e%4!=3 else root-12+7 if e==7 else root-12,beat/2),0,0.32*inten)
    # drums
    for bt in [0,1.5,2,3.5] if b>=2 else [0,2]:
        add(L,R,t0+bt*beat,taiko(),-0.15,0.55*inten)
    if b>=8:
        for bt in [0,2]: add(L,R,t0+bt*beat,kick(),0,0.5)
    for bt in [1,3]:
        add(L,R,t0+bt*beat,snare(),0.15,0.28*inten)
    if b>=4:
        for e in range(8): add(L,R,t0+e*beat/2,hat(),0.4,0.08)
    if b%2==1:
        add(L,R,t0+3.5*beat,anvil(),-0.45,0.18)
    if b%4==3:  # fill
        for k in range(4): add(L,R,t0+(3+k*0.25)*beat,snare(),0.1,0.18+0.05*k)
# melody brass
for (b,bt,m,d) in theme:
    inten=0.7 if b<4 else 1.0
    st=b*bar+bt*beat
    x=brass(m,d*beat*0.92,inten)
    add(L,R,st,x,-0.1,0.16)
    add(L,R,st,brass(m-12,d*beat*0.92,inten),0.1,0.08)
# simple reverb via multi-tap delays
def reverb(x):
    y=x.copy()
    for dly,g in [(0.031,0.28),(0.047,0.24),(0.071,0.2),(0.113,0.16),(0.167,0.12),(0.229,0.09),(0.311,0.06)]:
        s=int(dly*SR); y[s:]+=x[:-s]*g
    return y
L=reverb(L); R=reverb(R)
# loop: fold tail into start
tailL=L[N:]; tailR=R[N:]
L=L[:N].copy(); R=R[:N].copy()
L[:len(tailL)]+=tailL; R[:len(tailR)]+=tailR
st=np.stack([L,R],axis=1)
save('menu_theme.wav',st,0.85)
print('done', N/SR)
