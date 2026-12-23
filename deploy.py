import ftplib, os, sys, hashlib, re, subprocess, time
ROOT='/workspace/noventra'
PUB=ROOT+'/publish'
PW=open('/tmp/ftp.pw').read().strip()
HOST='site120846.siteasp.net'; USER='site120846'

def sha(p):
    return hashlib.sha1(open(p,'rb').read()).hexdigest()[:10]

def rewrite():
    css=sha(PUB+'/wwwroot/app.css'); js=sha(PUB+'/wwwroot/app.js')
    for name in ('index.html','login.html'):
        f=PUB+'/wwwroot/'+name
        s=open(f,encoding='utf-8').read()
        s=re.sub(r'app\.css(\?v=[0-9a-f]+)?', 'app.css?v='+css, s)
        s=re.sub(r'app\.js(\?v=[0-9a-f]+)?', 'app.js?v='+js, s)
        open(f,'w',encoding='utf-8').write(s)
    print('cache-bust css', css, 'js', js)

def upload():
    f=ftplib.FTP(HOST,timeout=45); f.login(USER,PW)
    f.cwd('/wwwroot')
    for n in ('NoventraOs.old.dll',):
        try: f.delete('/wwwroot/'+n)
        except Exception: pass
    try: f.rename('/wwwroot/NoventraOs.dll','/wwwroot/NoventraOs.old.dll')
    except Exception as e: print('dll rename', str(e)[:60])
    for n in ('NoventraOs.dll','NoventraOs.deps.json','NoventraOs.runtimeconfig.json'):
        with open(PUB+'/'+n,'rb') as fh: f.storbinary('STOR /wwwroot/'+n, fh)
    f.cwd('/wwwroot/wwwroot')
    for base,dirs,files in os.walk(PUB+'/wwwroot'):
        dirs[:]=[d for d in dirs if d not in ('App_Data',)]
        for name in files:
            full=os.path.join(base,name); rel=os.path.relpath(full,PUB+'/wwwroot').replace(os.sep,'/')
            d='/'.join(rel.split('/')[:-1])
            if d:
                try: f.cwd('/wwwroot/wwwroot/'+d)
                except Exception:
                    parts=d.split('/'); cur='/wwwroot/wwwroot'
                    for p_ in parts:
                        cur+='/'+p_
                        try: f.cwd(cur)
                        except Exception:
                            f.mkd(cur); f.cwd(cur)
            with open(full,'rb') as fh: f.storbinary('STOR '+rel.split('/')[-1], fh)
            f.cwd('/wwwroot/wwwroot')
    wc=open(PUB+'/web.config').read()+"\n<!-- r%s -->\n"%os.urandom(4).hex()
    open('/tmp/wc.xml','w').write(wc); f.cwd('/wwwroot')
    with open('/tmp/wc.xml','rb') as fh: f.storbinary('STOR /wwwroot/web.config', fh)
    f.quit(); print('uploaded + app pool recycled')

if __name__=='__main__':
    if '--skip-publish' not in sys.argv:
        subprocess.run('export PATH=/workspace/dotnet:$PATH DOTNET_CLI_TELEMETRY_OPTOUT=1; cd '+ROOT+'/src/NoventraOs && rm -rf '+PUB+' && dotnet publish -c Release -o '+PUB+' | tail -1', shell=True)
    rewrite(); upload()
