import os, sys, http.server, urllib.request, socketserver
role=os.environ.get('ROLE'); mode=os.environ.get('MODE','ok'); ver=os.environ.get('VERSION','?')
if role=='migrate':
    open('/data/migrated','a').write(ver+'\n'); print('migrated for',ver); sys.exit(0)
class H(http.server.BaseHTTPRequestHandler):
    def log_message(self,*a): print(self.path, flush=True)
    def send(self,code,body):
        self.send_response(code); self.send_header('Content-Length',str(len(body))); self.end_headers(); self.wfile.write(body.encode())
    def do_GET(self):
        if role=='proxy':
            try:
                r=urllib.request.urlopen('http://api:8080'+self.path,timeout=5); self.send(r.status,r.read().decode())
            except urllib.error.HTTPError as e: self.send(e.code,'upstream '+str(e.code))
            except Exception as e: self.send(502,'bad gateway')
            return
        if self.path=='/health/ready': return self.send(500 if mode=='unhealthy' else 200,'ready')
        if self.path.startswith('/api/v1/jobs'): return self.send(500 if mode=='badjobs' else 200,'[]')
        self.send(200,'api '+ver)
socketserver.TCPServer.allow_reuse_address=True
port=int(os.environ.get('PORT','8080'))
socketserver.ThreadingTCPServer(('0.0.0.0',port),H).serve_forever()
