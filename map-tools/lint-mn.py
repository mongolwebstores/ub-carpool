# Runs every Mongolian line through the owner's Mongolian checker. Usage: python -X utf8 map-tools/lint-mn.py
import re,sys,importlib.util,subprocess
from concurrent.futures import ThreadPoolExecutor
import os
L=os.environ.get("MN_LINT", "mn_lint.py")  # path to the Mongolian style checker, set MN_LINT to use it
t=open('src/i18n/mn.ts',encoding='utf-8').read()
s=[x for x in re.findall(r"'((?:[^'\\]|\\.)*)'",t) if re.search('[а-яөүё]{2}',x.lower())]
s=[re.sub(r'\{\w+\}','Болд',x) for x in s]
chunks=[s[i::6] for i in range(6)]
def f(c):
    o=[]
    for x in c:
        r=subprocess.run([sys.executable,'-X','utf8',L,'--mode','caption',x],capture_output=True,text=True,encoding='utf-8')
        if ' 0 finding' not in r.stdout:o.append((x,r.stdout.strip()[:260]))
    return o
with ThreadPoolExecutor(6) as e: res=[y for c in e.map(f,chunks) for y in c]
for x,o in res: print('*',x,'\n   ',o)
print(len(s),'lines checked,',len(res),'with findings')
