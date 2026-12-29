import json,sys,time,urllib.request,csv,random
from concurrent.futures import ThreadPoolExecutor
random.seed(1); a,b=1704067200,1798500000; n=90; w=(b-a)//n
def one(i):
    u=f"https://hn.algolia.com/api/v1/search_by_date?tags=story&hitsPerPage=1000&attributesToRetrieve=url,created_at&attributesToHighlight=&numericFilters=created_at_i%3E{a+i*w},created_at_i%3C{a+i*w+w}"
    for t in range(3):
        try: return [(h["created_at"][:10],h["url"]) for h in json.load(urllib.request.urlopen(u,timeout=20))["hits"] if h.get("url")]
        except Exception as e: err=e; time.sleep(1+t)
    print("fail",i,err); return []
with ThreadPoolExecutor(4) as x: rows=[r for l in x.map(one,range(n)) for r in l]
csv.writer(open(sys.argv[1],"w",newline="")).writerows(rows); print(len(rows),rows[0],rows[-1])
