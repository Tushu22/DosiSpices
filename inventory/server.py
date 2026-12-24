"""Local inventory API and same-origin website preview. Run via start.mjs."""
import os
import sys
import json
import hashlib
import secrets
import threading
import time
import uuid
from collections import defaultdict, deque
from datetime import date
from pathlib import Path

if os.name == 'nt' and os.getenv('PG_BIN'):
    dll_dir = os.add_dll_directory(os.environ['PG_BIN'])
import psycopg
from psycopg.rows import dict_row
from flask import Flask, request, jsonify, abort, send_from_directory, redirect, g
from werkzeug.security import generate_password_hash, check_password_hash
from werkzeug.exceptions import HTTPException
from werkzeug.serving import make_server

ROOT = Path(__file__).resolve().parents[1]
app = Flask(__name__, static_folder=None)
app.config.update(MAX_CONTENT_LENGTH=65536)
PORT = int(os.getenv('INVENTORY_PORT','4080'))
BASE = f'http://127.0.0.1:{PORT}'
TEST = '--test' in sys.argv
url = os.getenv('DOSI_DATABASE_URL')
origin = os.getenv('DOSI_PUBLIC_ORIGIN','').rstrip('/')
dbname = 'dosi_inventory' if not TEST else 'test_'+secrets.token_hex(8)
if TEST and url:
    raise RuntimeError('Tests require the isolated local instance')
attempts = defaultdict(deque)
lock = threading.Lock()
slots = threading.BoundedSemaphore(16)
dummy = generate_password_hash(secrets.token_hex(20))

def db():
    return psycopg.connect(url or '', **({} if url else {'dbname':dbname}),
                           row_factory=dict_row, options='-c timezone=Asia/Kolkata')

def initialize():
    if not url:
        with psycopg.connect(dbname='postgres',autocommit=True) as c:
            if not c.execute('SELECT 1 FROM pg_database WHERE datname=%s',(dbname,)).fetchone():
                c.execute(psycopg.sql.SQL('CREATE DATABASE {}').format(psycopg.sql.Identifier(dbname)))
    with db() as c:
        c.execute((ROOT/'inventory/schema.sql').read_text())
        for p in json.loads((ROOT/'src/products.json').read_text(encoding='utf8')):
            if p['category']=='sachets':
                continue
            for grams in (100,200,500,None):
                c.execute('''INSERT INTO variants(product,image,pack,grams)
                             VALUES(%s,%s,%s,%s) ON CONFLICT DO NOTHING''',
                          (p['name'],p['id'],f'{grams} g' if grams else '₹10 sachet',grams))
        return not c.execute('SELECT 1 FROM staff').fetchone()

def one(sql,*args):
    return g.c.execute(sql,args).fetchone()

def rows(sql,*args):
    return g.c.execute(sql,args).fetchall()

def require(ok,message='Access denied',status=403):
    if not ok:
        abort(status,description=message)

def field(key,limit=80,required=True):
    value=g.body.get(key,'')
    require(isinstance(value,str) and len(value)<=limit and (value.strip() or not required),
            f'Check {key.replace("_"," ")}.',400)
    return value.strip()

def integer(val,lo=1,hi=1000000):
    require(type(val) is int and lo<=val<=hi,'Check packet quantities and selections.',400)
    return val

def digest(token):
    return hashlib.sha256(token.encode()).hexdigest()

def member():
    return one('''SELECT id, name, username, role FROM staff JOIN sessions ON staff.id=staff_id
                  WHERE digest=%s AND expires>now() AND active''',digest(request.cookies.get('dosi','')))

@app.after_request
def headers(r):
    if request.path.startswith(('/api/','/dashboard')):
        r.headers.update({'Cache-Control':'no-store','X-Robots-Tag':'noindex, nofollow',
          'X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer',
          'Content-Security-Policy':"default-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'; object-src 'none'"})
    return r

@app.errorhandler(HTTPException)
def http_error(e):
    return jsonify(error=e.description),e.code

@app.route('/api/<action>',methods=['GET','POST'])
def api(action):
    if origin:
        require('https://' + request.host == origin)
    else:
        require(request.host in (f'127.0.0.1:{PORT}',f'localhost:{PORT}'))
    post=request.method=='POST'
    if post:
        require(request.is_json and request.headers.get('Origin')==(origin or request.host_url.rstrip('/')))
        g.body=request.get_json()
        require(isinstance(g.body,dict),'Expected an object.',400)
    with slots, db() as g.c:
        # A single, short write queue orders issues, sales and closing for this warehouse.
        # Readers take a consistent snapshot without blocking the team.
        if not post:
            g.c.execute('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY')
        elif action not in ('login','logout'):
            one('SELECT version FROM inventory_revision FOR UPDATE')
        g.me=member()
        if not post and action=='session':
            return jsonify(user=g.me,setup=not bool(one('SELECT 1 FROM staff')))
        if post and action in ('setup','login'):
            return login(action)
        require(g.me,'Sign in to continue.',401)
        g.admin=g.me['role']!='sales'
        g.uid=g.me['id']
        g.today=one('SELECT current_date AS day')['day']
        if not post and action=='state':
            return state()
        if post and action=='logout':
            g.c.execute('DELETE FROM sessions WHERE digest=%s',(digest(request.cookies['dosi']),))
            r=jsonify(ok=True)
            r.delete_cookie('dosi',path='/api')
            return r
        require(post,'Unknown endpoint.',404)
        if action=='staff':
            manage_staff()
        elif action=='variant':
            require(g.admin)
            grams=g.body.get('grams')
            minimum=integer(g.body.get('minimum'),0)
            v=one('SELECT * FROM variants WHERE id=%s',integer(g.body.get('id')))
            require(v and (grams==v['grams'] or v['grams'] is None),'Existing weights cannot change.',400)
            if grams is not None:
                integer(grams)
            g.c.execute('UPDATE variants SET grams=%s,minimum=%s WHERE id=%s',(grams,minimum,v['id']))
        elif action in ('movement','close'):
            require(field('day')==str(g.today),'The business date changed. Refresh first.',409)
            if action=='movement':
                result=movement()
                if result:
                    return result
            else:
                require(g.admin)
                require(not closed(g.today),'Day already closed.',409)
                require(integer(g.body.get('version'),0,10**15)==one('SELECT version FROM inventory_revision')['version'],
                        'Stock changed. Review the latest counts before closing.',409)
                g.c.execute('INSERT INTO closures(business_day,author) VALUES(current_date,%s)',(g.uid,))
        else:
            abort(404)
        g.c.execute('UPDATE inventory_revision SET version=version+1')
        return jsonify(ok=True)

def login(action):
    username=field('username',40).lower()
    password=g.body.get('password')
    require(isinstance(password,str) and 0<len(password)<=128,'Check your password.',400)
    with lock:
        now=time.monotonic()
        q=attempts[request.remote_addr]
        while q and q[0]<now-60:
            q.popleft()
        require(len(q)<15,'Too many attempts. Try again in a minute.',429)
        q.append(now)
    if action=='setup':
        require(not one('SELECT 1 FROM staff') and secrets.compare_digest(field('key',128).encode(),os.environ['SETUP_KEY'].encode()),
                'Open the setup link from the local launcher.')
        create_user('founder',username,password)
    user=one('SELECT * FROM staff WHERE username=%s AND active',username)
    valid=check_password_hash(user['password_hash'] if user else dummy,password)
    require(user and valid,'Incorrect username or password.',401)
    with lock:
        if now in q:
            q.remove(now)
    token=secrets.token_urlsafe(32)
    g.c.execute('DELETE FROM sessions WHERE expires<=now()')
    g.c.execute('INSERT INTO sessions(digest,staff_id) VALUES(%s,%s)',(digest(token),user['id']))
    r=jsonify(ok=True)
    r.set_cookie('dosi',token,httponly=True,secure=bool(origin),samesite='Strict',path='/api',max_age=43200)
    return r

def create_user(role,username,password):
    require(role in ('founder','manager','sales') and 12<=len(password)<=128,
            'Choose a role and use at least 12 password characters.',400)
    require(not one('SELECT 1 FROM staff WHERE username=%s',username),'Username already taken.',409)
    g.c.execute('INSERT INTO staff(name,username,password_hash,role) VALUES(%s,%s,%s,%s)',
                (field('name'),username,generate_password_hash(password),role))

def manage_staff():
    require(g.me['role']=='founder')
    if 'id' not in g.body:
        role=field('role')
        require(role in ('sales','manager'))
        field('password',128)
        create_user(role,field('username',40).lower(),g.body['password'])
    else:
        uid=integer(g.body['id'])
        require(uid!=g.uid)
        require(not one('SELECT 1 FROM balances WHERE location=%s AND packets>0',uid),
                'Receive this employee’s remaining stock first.',409)
        g.c.execute('UPDATE staff SET active=NOT active WHERE id=%s',(uid,))
        g.c.execute('DELETE FROM sessions WHERE staff_id=%s',(uid,))

def closed(day):
    return bool(one('SELECT 1 FROM closures WHERE business_day=%s',day))

def movement():
    b=g.body
    try:
        key=uuid.UUID(field('request_id'))
    except ValueError:
        abort(400)
    previous=one('SELECT author FROM movements WHERE request_id=%s',key)
    if previous:
        require(previous['author']==g.uid)
        return jsonify(ok=True,replayed=True)
    require(not closed(g.today),'Today is closed. No further changes are allowed.',409)
    kind=field('kind')
    require(kind in ('sale','return') or (g.admin and kind in ('issue','unload','opening','receipt','damage','gain','loss')))
    note=field('note',160,kind in ('sale','return','damage','gain','loss'))
    carrier=b.get('carrier')
    if carrier is not None:
        integer(carrier)
        require(g.admin or carrier==g.uid)
        require(kind in ('sale','return','issue','unload','damage') and
                one('SELECT id FROM staff WHERE id=%s AND active',carrier),'Invalid stock location.',400)
    else:
        require(kind not in ('issue','unload'),'Choose an employee.',400)
    amount=b.get('amount')
    if amount is not None:
        require(kind=='sale')
        integer(amount,0,10**11)
    items=b.get('items')
    require(isinstance(items,list) and 0<len(items)<=200,'Enter at least one quantity.',400)
    mid=one('''INSERT INTO movements(request_id,author,carrier,kind,note,amount_paise,business_day)
               VALUES(%s,%s,%s,%s,%s,%s,current_date) RETURNING id''',key,g.uid,carrier,kind,note,amount)['id']
    seen=set()
    for line in items:
        require(isinstance(line,dict),'Invalid row.',400)
        v=integer(line.get('id'))
        qty=integer(line.get('qty'))
        variant=one('SELECT product,pack FROM variants WHERE id=%s',v)
        require(variant and v not in seen,'Invalid or repeated pack.',400)
        seen.add(v)
        if kind=='opening':
            require(not one('SELECT 1 FROM lines WHERE variant=%s',v),
                    f"{variant['product']} {variant['pack']} already has history. Use Stock in or a correction.",409)
        g.c.execute('INSERT INTO lines VALUES(%s,%s,%s)',(mid,v,qty))
        if kind in ('issue','unload'):
            changes=[(0,-qty),(carrier,qty)] if kind=='issue' else [(carrier,-qty),(0,qty)]
        else:
            changes=[(carrier or 0,-qty if kind in ('sale','damage','loss') else qty)]
        for location,change in changes:
            g.c.execute('INSERT INTO balances(variant,location,packets) VALUES(%s,%s,0) ON CONFLICT DO NOTHING',(v,location))
            require(one('''UPDATE balances SET packets=packets+%s WHERE variant=%s AND location=%s
                           AND packets+%s>=0 RETURNING packets''',change,v,location,change),
                    f"Insufficient {variant['product']} {variant['pack']} at this location. Check quantities.",409)


def state():
    try:
        day=date.fromisoformat(request.args.get('day') or str(g.today))
    except ValueError:
        abort(400)
    require(day<=g.today,'Choose today or an earlier date.',400)
    version=one('SELECT version FROM inventory_revision')['version']
    tag=f'{g.uid}-{version}-{day}-{g.today}'
    if request.args.get('since')==tag:
        return jsonify(unchanged=True)
    # Sales staff see warehouse availability and their own route, never other routes.
    stats=rows('''WITH totals AS (
        SELECT variant,
          sum(delta) FILTER (WHERE business_day<%s OR kind='opening') AS opening,
          sum(qty) FILTER (WHERE business_day=%s AND kind='receipt') AS added,
          sum(qty) FILTER (WHERE business_day=%s AND kind='sale' AND (%s OR author=%s)) AS sold,
          sum(qty) FILTER (WHERE business_day=%s AND kind='return' AND (%s OR author=%s)) AS returned,
          sum(delta) FILTER (WHERE business_day=%s AND kind IN ('gain','damage','loss')) AS adjusted,
          sum(held_delta) AS held, sum(delta) AS stock,
          sum(held_delta) FILTER (WHERE carrier=%s) AS mine
        FROM ledger WHERE business_day<=%s GROUP BY variant)
        SELECT v.*, coalesce(opening,0) AS opening,coalesce(added,0) AS added,
          coalesce(sold,0) AS sold, coalesce(returned,0) AS returned,coalesce(adjusted,0) AS adjusted,
          coalesce(held,0) AS held, coalesce(stock,0) AS stock,
          coalesce(stock-held,0) AS warehouse,coalesce(mine,0) AS mine,
          variant IS NULL AS unused
        FROM variants v LEFT JOIN totals ON variant=v.id ORDER BY v.id''',
        day,day,day,g.admin,g.uid,day,g.admin,g.uid,day,g.uid,day)
    if not g.admin:
        for row in stats:
            for key in ('opening','added','held','stock','adjusted','unused'):
                del row[key]
    staff=rows('''SELECT id,name,username,role,active FROM staff WHERE %s OR id=%s ORDER BY name''',g.admin,g.uid)
    holdings=rows('''SELECT variant,carrier,sum(held_delta) AS packets FROM ledger
                   WHERE business_day<=%s AND carrier IS NOT NULL AND (%s OR carrier=%s)
                   GROUP BY variant,carrier HAVING sum(held_delta)>0''',day,g.admin,g.uid)
    history=rows('''SELECT m.id,m.author,m.kind,m.note,m.carrier,m.amount_paise,
                    to_char(m.recorded,'HH24:MI') AS time,
                    json_agg(json_build_object('id',l.variant,'qty',l.qty) ORDER BY l.variant) AS items
                    FROM movements m JOIN lines l ON m.id=l.movement
                    WHERE business_day=%s AND (%s OR author=%s OR carrier=%s)
                    GROUP BY m.id ORDER BY m.id DESC''',day,g.admin,g.uid,g.uid)
    return jsonify(user=g.me,day=str(day),today=str(g.today),closed=closed(day),version=version,
                   tag=tag,variants=stats,staff=staff,holdings=holdings,history=history)

@app.get('/dashboard')
def dashboard():
    return redirect('/dashboard/')

@app.get('/dashboard/')
@app.get('/dashboard/<file>')
def assets(file='index.html'):
    return send_from_directory(ROOT/'inventory/web',file,
                               mimetype='text/javascript' if file.endswith('.js') else None)

@app.get('/')
@app.get('/<path:file>')
def site(file=''):
    page=file+('index.html' if not file or file.endswith('/') else '')
    if page.endswith('.html'):
        # Only this server has the API. The Netlify build stays public-only.
        response=send_from_directory(ROOT/'dist',page,conditional=False,etag=False)
        response.direct_passthrough=False
        response.set_data(response.get_data().replace(
            b'<div class="footer-bottom">',
            b'<div class="footer-bottom"><a href="/dashboard/">Staff sign in</a>',1))
        return response
    return send_from_directory(ROOT/'dist',page)

if __name__=='__main__':
    if not url and not TEST:
        # pgAdmin's embedded Python omits the script directory from sys.path.
        sys.path.insert(0, str(ROOT / 'inventory'))
        from local_role import ensure_master
        ensure_master(ROOT/'.inventory-data')
    setup=initialize()
    server=make_server('127.0.0.1',PORT,app,threaded=True)
    location=BASE+'/dashboard/'
    if setup:
        location+='#setup='+os.environ['SETUP_KEY']
    if TEST:
        import subprocess
        threading.Thread(target=server.serve_forever,daemon=True).start()
        try:
            subprocess.run(['node','tests/inventory.mjs',BASE],check=True)
            # Advance the calendar in the disposable database only.
            with db() as c:
                c.execute("UPDATE movements SET business_day=current_date-1")
                c.execute("UPDATE closures SET business_day=current_date-1")
            with app.test_request_context('/api/state'):
                with db() as g.c:
                    g.today=one('SELECT current_date AS d')['d']
                    g.me=one("SELECT id,role FROM staff WHERE role='founder'")
                    g.uid,g.admin=g.me['id'],True
                    snapshot=state().get_json()
                    assert not snapshot['closed'] and not snapshot['history']
                    assert all(v['opening']==v['stock'] and v['sold']==0 for v in snapshot['variants'])
                    assert snapshot['variants'][0]['opening']==95
                    print('PASS next-day opening and daily reset')
        finally:
            server.shutdown()
            with psycopg.connect(dbname='postgres',autocommit=True) as c:
                c.execute(psycopg.sql.SQL('DROP DATABASE {} WITH (FORCE)').format(psycopg.sql.Identifier(dbname)))
    else:
        print('Dosi Spices | Open locally:',BASE+'/dashboard/' if '--private' in sys.argv else location)
        if '--open' in sys.argv:
            import webbrowser
            webbrowser.open(location)
        server.serve_forever()
