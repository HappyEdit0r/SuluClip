import sys, collections; sys.argv=["x"]; sys.path.insert(0,".")
src=open("tests/speech_check.py",encoding="utf-8").read().split("sound = {}")[0]
src=src.replace("audio/dev.tar.gz","audio/test.tar.gz").replace('"dev.tsv"','"test.tsv"'); exec(src)
N=150
S={k:recordings(c) for k,c in (("pa","pa_in"),("hi","hi_in"),("ur","ur_pk"))}
for m in ("pa","hi"):
    get(m); F={}
    for k,rec in S.items():
        T=[" ".join(w["w"] for w in transcribe.transcribe(x,lang=m)) for x,_ in rec]
        F[k]=collections.Counter(w for t in T for w in t.split()); tot=sum(F[k].values())
        pc=sum(F[k][w] for w in spoken.PUNJABI); hc=sum(F[k][w] for w in spoken.HINDI)
        print(f"DIAG model {m} speech {k}: words {tot} punjabi-marks {pc} hindi-marks {hc}")
        g=[" ".join(T[i:i+5]) for i in range(0,150,5)]
        print("   groups of 5:",[(sum(w in spoken.PUNJABI for w in t.split()),sum(w in spoken.HINDI for w in t.split())) for t in g])
    hin=F["hi"]+F["ur"]; a,b=sum(F["pa"].values()),sum(hin.values())
    r=lambda w:(F["pa"][w]/a+2e-4)/(hin[w]/b+2e-4)
    W=[w for w in set(F["pa"])|set(hin) if F["pa"][w]+hin[w]>=12]
    print("DIAG",m,"PUNJABI:"," ".join(f"{w}:{F['pa'][w]}/{hin[w]}" for w in sorted(W,key=r,reverse=True)[:70]))
    print("DIAG",m,"HINDI:"," ".join(f"{w}:{F['pa'][w]}/{hin[w]}" for w in sorted(W,key=r)[:70]))
x=np.concatenate([p for r,_ in S["pa"][:10] for p in (r,np.zeros(SR//2,dtype=np.int16))]); words=transcribe.transcribe(x,lang="pa"); D=[];miss=0
for i in range(5,len(words)-5,3):
    w=words[i]; a=int(max(0,words[i-3]["s"]-.3)*SR); p=transcribe.transcribe(x[a:a+6*SR],lang="pa")
    c=[v["s"]-(w["s"]-a/SR) for v in p if v["w"]==w["w"]]
    if c: D.append(round(min(c,key=abs),2))
    else: miss+=1
print("DIAG timing shifts between two cuts",sorted(D),"missed",miss)
E=[]
for i in range(1,len(words)):
    if words[i]["s"]-words[i-1]["e"]>.35:
        a=int((words[i]["s"]-.4)*SR); seg=np.abs(x[a:a+int(.6*SR)].astype(float)); e=np.convolve(seg,np.ones(320)/320,"same"); on=np.argmax(e>e.max()*.25); E.append(round(on/SR-.4,2))
print("DIAG sound starts this long after the word's time:",E)
