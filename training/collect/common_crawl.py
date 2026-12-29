import sys,random,gzip,json,csv,time,urllib.request
from concurrent.futures import ThreadPoolExecutor
random.seed(7); B="https://data.commoncrawl.org/cc-index/collections/CC-MAIN-2026-51/indexes/"
def rng(u,a,n):
    for t in range(4):
        try: return urllib.request.urlopen(urllib.request.Request(u,headers={"Range":f"bytes={a}-{a+n-1}"}),timeout=20).read()
        except Exception as e: err=e; time.sleep(1.5*(t+1))
    raise err
N=112569965; t0=time.time()
def block(off):
    if time.time()-t0>75: return []
    try:
        l=rng(B+"cluster.idx",off,1500).decode("utf-8","replace").split("\n")[1].split("\t")
        raw=gzip.decompress(rng(B+l[1],int(l[2]),int(l[3]))).decode("utf-8","replace").splitlines()
    except Exception as e: return []
    out=[]
    for x in raw:
        try: j=json.loads(x[x.index("{"):])
        except Exception: continue
        if j.get("status")=="200" and "html" in j.get("mime",""): out.append(j["url"])
    random.shuffle(out); per={}; keep=[]
    from urllib.parse import urlsplit
    for u in out:
        try:h=urlsplit(u).hostname
        except ValueError: continue
        per[h]=per.get(h,0)+1
        if per[h]<=3: keep.append(u)
    return keep[:150]
with ThreadPoolExecutor(6) as x: res=list(x.map(block,[random.randrange(N-2000) for _ in range(700)]))
rows=[(u,) for r in res for u in r]; csv.writer(open(sys.argv[1],"w",newline="")).writerows(rows)
print(sum(map(bool,res)),"blocks",len(rows),"urls",round(time.time()-t0),"s",random.sample(rows,min(5,len(rows))))
