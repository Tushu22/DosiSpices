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
from datetime import date, timedelta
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
        g.admin=g.me['role']=='founder'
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
        if action in ('sheet','entry'):
            save_sheet(action=='entry')
        elif action in ('client','delete-client','restore-client'):
            manage_client(action)
        elif action=='payment':
            if record_payment():
                return jsonify(ok=True,replayed=True)
        elif action in ('staff','delete-staff'):
            manage_staff(action=='delete-staff')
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
    # Serialize session creation with removal, even if password checking raced it.
    require(one('SELECT id FROM staff WHERE id=%s AND active FOR UPDATE',user['id']),
            'Account unavailable.',401)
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

def manage_staff(remove):
    require(g.me['role']=='founder')
    if not remove and 'id' not in g.body:
        role='sales'  # Both legacy manager and sales accounts have employee access.
        field('password',128)
        create_user(role,field('username',40).lower(),g.body['password'])
    else:
        uid=integer(g.body.get('id'))
        require(uid!=g.uid)
        employee=one("""SELECT username FROM staff WHERE id=%s AND role!='founder'
                        AND password_hash<>'' FOR UPDATE""",uid)
        require(employee,'Employee account no longer exists.',404)
        require(not one('SELECT 1 FROM balances WHERE location=%s AND packets>0',uid),
                'Receive this employee’s remaining stock first.',409)
        if remove:
            require(field('username',40)==employee['username'],'Enter the employee username to confirm.',400)
            # Empty hash marks a permanent, non-login identity for ledger foreign keys.
            # Replacement username exceeds the 40-character login limit.
            g.c.execute("""UPDATE staff SET active=false, name=%s, username=%s,
                           password_hash='', role='sales' WHERE id=%s""",
                        (f'Deleted employee #{uid}',secrets.token_hex(32),uid))
        else:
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
    require(kind in ('sale','return') or
            (g.admin and kind in ('opening','receipt','damage','gain','loss','issue','unload')))
    if 'version' in b:
        require(b['version']==one('SELECT version FROM inventory_revision')['version'],
                'Inventory changed. Reopen the form to review the current counts.',409)
    note=field('note',160,kind in ('sale','return','damage','gain','loss'))
    if kind in ('sale','return'):
        note=active_client(note)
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
            require(not one("SELECT 1 FROM sheet_edits WHERE variant=%s",v),"Use the daily table.",409)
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


COLUMNS=('opening','added','sold','returned','adjusted')
# The ledger had no reliable payment history before this Indian business day.
SETTLEMENTS_FROM='2026-12-29'

def clean_client(name):
    return ' '.join(name.split())

def directory():
    # Import existing names virtually, so a hosted upgrade needs no data rewrite.
    if 'directory' not in g:
        names=rows("""SELECT client FROM client_lines UNION SELECT note AS client FROM movements
                      WHERE kind IN ('sale','return') ORDER BY client""")
        g.directory={}
        for r in names:
            name=clean_client(r['client'])
            if name:
                g.directory.setdefault(name.casefold(),dict(name=name,active=True))
        for r in rows('SELECT * FROM client_directory'):
            g.directory[r['client_key']]=dict(name=r['name'],active=r['active'])
    return g.directory

def active_client(name):
    require(isinstance(name,str) and name.strip() and len(name)<=160,'Select a client.',400)
    client=directory().get(clean_client(name).casefold())
    require(client and client['active'],'Select an active client. The founder can add or restore clients.',409)
    return client['name']

def manage_client(action):
    require(g.admin)
    name=clean_client(field('client',160))
    key=name.casefold()
    client=directory().get(key)
    if action=='client':
        require(not client,'Client already exists. Check deleted clients to restore a shop.',409)
        g.c.execute('INSERT INTO client_directory(client_key,name) VALUES(%s,%s)',(key,name))
    else:
        active=action=='restore-client'
        require(client and client['active']!=active,'Client list changed. Refresh and try again.',409)
        g.c.execute("""INSERT INTO client_directory(client_key,name,active) VALUES(%s,%s,%s)
                       ON CONFLICT(client_key) DO UPDATE SET active=excluded.active""",
                    (key,client['name'],active))

def client_rows(start,end):
    # Older sale/return forms stored the shop name in movements.note.
    return rows("""SELECT business_day::text AS day,variant,note AS client,kind,qty,
                    to_char(recorded,'HH24:MI') AS time,'' AS note,author
                   FROM ledger WHERE kind IN ('sale','return') AND business_day BETWEEN %s AND %s
                   UNION ALL
                   SELECT e.business_day::text,c.variant,c.client,c.kind,c.qty,
                          to_char(e.recorded,'HH24:MI'),c.note,e.author
                   FROM client_lines c JOIN sheet_edits e USING(revision,variant)
                   WHERE e.business_day BETWEEN %s AND %s
                   ORDER BY day DESC,time DESC""",start,end,start,end)

def linked(day):
    counts=defaultdict(int)
    for r in client_rows(day,day):
        key=(r['variant'],r['kind'].split('_')[-1])
        n=-r['qty'] if r['kind'].startswith('correct_') else r['qty']
        counts[key]+=n
        counts[key+(clean_client(r['client']).casefold(),)]+=n
    return counts

def entry_rows(current,counts):
    kind=field('kind')
    require(kind in ('sale','return','assign_sale','assign_return','correct_sale','correct_return'))
    name=active_client(field('client',160))
    note=field('note',160,False)
    items=g.body.get('items')
    require(isinstance(items,list) and 0<len(items)<=200,'Enter at least one quantity.',400)
    changes=[]
    base=kind.split('_')[-1]
    column='sold' if base=='sale' else 'returned'
    for item in items:
        require(isinstance(item,dict),'Invalid pack.',400)
        key=integer(item.get('id'))
        qty=integer(item.get('qty'))
        old=current.get(key)
        require(old,'Unknown pack.',400)
        row={k:old[k] for k in (*COLUMNS,'id','price')}
        if base=='sale' and old['price'] is None and item.get('price') is not None:
            row['price']=integer(item['price'],0,100000000)
        if kind.startswith('correct_'):
            require(qty<=counts[key,base,name.casefold()],
                    f"Check {name}’s {base} quantity for {old['product']} {old['pack']} today.",409)
            row[column]-=qty
        elif not kind.startswith('assign_'):
            row[column]+=qty
        counts[key,base]+=(-qty if kind.startswith('correct_') else qty)
        row['entry']=(name,kind,qty,note)
        changes.append(row)
    return changes

def analysis_rows(start,end,daily,price_on):
    # Attribution is a split of daily totals. Link-only entries must never add sales.
    linked_rows=rows("""WITH events AS (
        SELECT business_day,variant,note AS client,kind,qty FROM ledger
        WHERE business_day BETWEEN %s AND %s AND kind IN ('sale','return')
        UNION ALL
        SELECT e.business_day,c.variant,c.client,c.kind,
               CASE WHEN c.kind IN ('correct_sale','correct_return') THEN -c.qty ELSE c.qty END
        FROM client_lines c JOIN sheet_edits e USING(revision,variant)
        WHERE e.business_day BETWEEN %s AND %s)
        SELECT business_day::text AS day,variant,client,
               sum(CASE WHEN kind IN ('sale','assign_sale','correct_sale') THEN qty ELSE 0 END) AS sold,
               sum(CASE WHEN kind IN ('return','assign_return','correct_return') THEN qty ELSE 0 END) AS returned
        FROM events GROUP BY business_day,variant,client ORDER BY business_day DESC,client""",
        start,end,start,end)
    names={key:c['name'] for key,c in directory().items()}
    facts=defaultdict(lambda:[0,0])
    for r in daily:
        facts[r['day'],r['variant'],'']=[r['sold'],r['returned']]
    for r in linked_rows:
        name=clean_client(r['client'])
        if not name:
            continue
        client=names.setdefault(name.casefold(),name)
        key=(r['day'],r['variant'])
        for i,k in enumerate(('sold','returned')):
            facts[key+(client,)][i]+=r[k]
            facts[key+('',)][i]-=r[k]
    return [dict(day=d,variant=v,client=c,sold=s,returned=r,price=price_on(v,d))
            for (d,v,c),(s,r) in facts.items() if s or r]

def report(day,view):
    # One effective price per pack per day, including carried-forward prices.
    start=day-timedelta(days=731) if view=='analysis' and day.toordinal()>731 else date.min
    prices=rows("""SELECT DISTINCT ON (variant,business_day,day_only) variant,business_day,price,day_only
                   FROM sheet_edits WHERE business_day<=%s
                   ORDER BY variant,business_day,day_only,revision DESC""",day)
    from bisect import bisect_right
    timeline=defaultdict(list)
    overrides={}
    for p in prices:
        if p['day_only']:
            overrides[p['variant'],str(p['business_day'])]=p['price']
            continue
        timeline[p['variant']].append((str(p['business_day']),p['price']))
    def price_on(v,d):
        if (v,d) in overrides:
            return overrides[v,d]
        series=timeline[v]
        i=bisect_right(series,d,key=lambda x:x[0])
        return series[i-1][1] if i else None
    clients=client_rows(start,day) if view=='clients' else []
    names={key:c['name'] for key,c in directory().items()}
    for r in clients:
        name=clean_client(r['client'])
        r['client']=names.setdefault(name.casefold(),name)
        r['price']=price_on(r['variant'],r['day'])
    daily=rows("""SELECT business_day::text AS day,variant,sum(sold)::bigint AS sold,
                  sum(returned)::bigint AS returned FROM (
                    SELECT business_day,variant,CASE WHEN kind='sale' THEN qty ELSE 0 END AS sold,
                      CASE WHEN kind='return' THEN qty ELSE 0 END AS returned FROM ledger
                    WHERE business_day BETWEEN %s AND %s AND kind IN ('sale','return')
                    UNION ALL
                    SELECT business_day,variant,sold,returned FROM sheet_edits
                    WHERE business_day BETWEEN %s AND %s AND (sold<>0 OR returned<>0)
                  ) events GROUP BY business_day,variant""",start,day,start,day)
    def empty():
        return dict(sold=0,returned=0,revenue=0,unpriced=0)
    months={}
    total=empty()
    first_month=day.year*12+day.month-11
    for r in daily:
        if view=='analysis' and int(r['day'][:4])*12+int(r['day'][5:7])<first_month:
            continue
        month=months.setdefault(r['day'][:7],dict(**empty(),packs={}))
        pack=month['packs'].setdefault(r['variant'],empty())
        price=price_on(r['variant'],r['day'])
        for bucket in (total,month,pack):
            bucket['sold']+=r['sold']
            bucket['returned']+=r['returned']
            bucket['revenue']+=r['sold']*(price or 0)
            if price is None:
                bucket['unpriced']+=r['sold']
    if view=='analysis':
        return dict(months=months,facts=analysis_rows(start,day,daily,price_on))
    return dict(clients=clients,total=total,**settlements(day,clients))

def settlements(day,clients):
    # A bill is the sum of a client's priced sales on a business day, after corrections.
    start=SETTLEMENTS_FROM
    accounts={k:dict(**c,billed=0,paid=0,unpriced=0,bills={},payments=[]) for k,c in directory().items()}
    for r in clients:
        if r['day']<start or not r['kind'].endswith('sale') or not r['client']:
            continue
        account=accounts[r['client'].casefold()]
        bill=account['bills'].setdefault(r['day'],dict(sold=0,amount=0,unpriced=0))
        qty=-r['qty'] if r['kind']=='correct_sale' else r['qty']
        bill['sold']+=qty
        if r['price'] is None:
            bill['unpriced']+=qty
            account['unpriced']+=qty
        else:
            bill['amount']+=qty*r['price']
            account['billed']+=qty*r['price']
    payments=rows("""SELECT p.client_key,p.request_id::text AS id,p.business_day::text AS day,
                            to_char(p.recorded,'HH24:MI') AS time,p.author,p.amount_paise AS amount,
                            p.note,p.reversal_of::text,undo.request_id IS NOT NULL AS reversed
                     FROM client_payments p LEFT JOIN client_payments undo
                     ON undo.reversal_of=p.request_id AND undo.business_day<=%s
                     WHERE p.business_day<=%s ORDER BY p.recorded DESC""",day,day)
    for p in payments:
        account=accounts[p.pop('client_key')]
        account['payments'].append(p)
        account['paid']+=-p['amount'] if p['reversal_of'] else p['amount']
    for account in accounts.values():
        account['balance']=account['billed']-account['paid']
    return dict(settlementsFrom=start,accounts=list(accounts.values()))

def record_payment():
    require(field('day')==str(g.today),'Record payments on today’s date.',409)
    key=clean_client(field('client',160)).casefold()
    shop=directory().get(key)
    require(shop,'Unknown client.',409)
    try:
        rid=uuid.UUID(field('request_id'))
        undo=uuid.UUID(field('reversal_of')) if 'reversal_of' in g.body else None
    except ValueError:
        abort(400)
    require(not undo or g.admin)
    note=field('note',160,bool(undo))
    amount=integer(g.body.get('amount'),1,10**14)
    previous=one('SELECT * FROM client_payments WHERE request_id=%s',rid)
    if previous:
        require(previous['author']==g.uid and previous['client_key']==key and previous['amount_paise']==amount
                and previous['reversal_of']==undo and previous['note']==note,'Payment reference already used.',409)
        return True
    require(g.body.get('version')==one('SELECT version FROM inventory_revision')['version'],
            'Balances changed. Reopen the payment form to review the latest amount.',409)
    if undo:
        require(one("""SELECT 1 FROM client_payments WHERE request_id=%s AND client_key=%s
                       AND amount_paise=%s AND reversal_of IS NULL
                       AND NOT EXISTS (SELECT 1 FROM client_payments WHERE reversal_of=%s)""",undo,key,amount,undo),
                'This payment cannot be reversed.',409)
    else:
        accounts=report(g.today,'clients')['accounts']
        account=next(a for a in accounts if a['name']==shop['name'])
        require(amount<=account['balance'],'Payment exceeds this client’s outstanding balance.',409)
    # A deleted client may still owe money. Collection never reactivates a shop.
    g.c.execute('INSERT INTO client_directory(client_key,name) VALUES(%s,%s) ON CONFLICT DO NOTHING',
                (key,shop['name']))
    g.c.execute("""INSERT INTO client_payments(request_id,client_key,author,business_day,amount_paise,reversal_of,note)
                   VALUES(%s,%s,%s,current_date,%s,%s,%s)""",(rid,key,g.uid,amount,undo,note))

def grid_lines(item,diffs):
    """Assign only the new packs. Reductions of linked packs use client corrections."""
    pending={'sale':max(0,diffs['sold']), 'return':max(0,diffs['returned'])}
    lines=item.get('clients',[])
    require(isinstance(lines,list) and len(lines)<=200,'Invalid client list.',400)
    result=[]
    for line in lines:
        require(isinstance(line,dict) and line.get('kind') in ('sale','return'),'Invalid client entry.',400)
        name=line.get('client')
        require(isinstance(name,str) and name.strip() and len(name)<=160,'Enter a client name.',400)
        kind=line['kind']
        qty=integer(line.get('qty'))
        pending[kind]-=qty
        result.append((active_client(name),kind,qty,''))
    require(not any(pending.values()),'Assign every new sale and return to a client. Check the pack totals.',400)
    return result

def scoped_lines(item,old,counts,client):
    """Translate a single shop's new totals into signed warehouse changes."""
    require('clients' not in item,'Choose one client or split the sale.',400)
    lines=[]
    for column,kind in [('sold','sale'),('returned','return')]:
        previous=counts[old['id'],kind,client.casefold()]
        change=integer(item.get(column),0)-previous
        item[column]=old[column]+change
        if change:
            counts[old['id'],kind]+=change
            lines.append((client,kind if change>0 else 'correct_'+kind,abs(change),''))
    return lines

def save_sheet(entry=False):
    try:
        day=date.fromisoformat(field('day'))
    except ValueError:
        abort(400)
    reason=None
    if 'correction' in g.body:
        require(g.admin)
        require(day<=g.today and closed(day),'Select a closed day.',409)
        reason=field('correction',160)
    else:
        require(day==g.today and not closed(day),'This day is locked.',409)
    version=one('SELECT version FROM inventory_revision')['version']
    require(g.body.get('version')==version,'Someone else saved changes. Reload the table and review your entries.',409)
    current={v['id']:v for v in sheet(day)}
    counts=linked(day)
    scope=active_client(g.body['client']) if not entry and 'client' in g.body else None
    changes=entry_rows(current,counts) if entry else g.body.get('rows')
    require(isinstance(changes,list) and 0<len(changes)<=200,'No changes.',400)
    revisions=1
    for item in changes:
        require(isinstance(item,dict),'Invalid row.',400)
        key=integer(item.get('id'))
        old=current.pop(key,None)
        require(old,'Unknown or repeated pack.',400)
        if scope:
            lines=scoped_lines(item,old,counts,scope)
        diffs={k:integer(item.get(k),-1000000 if k=='adjusted' else 0)-old[k] for k in COLUMNS}
        require(g.admin or not any(diffs[k] for k in ('opening','added','adjusted')),
                'Only the founder can change opening, added or adjusted stock.')
        if not scope:
            lines=[item['entry']] if entry else grid_lines(item,diffs)
        require(item['sold']>=counts[key,'sale'] and item['returned']>=counts[key,'return'],
                f"{old['product']} {old['pack']}: check unassigned packs or correct the client entry first.",409)
        price=item.get('price')
        if price is not None:
            integer(price,0,100000000)
        require(price is not None or (old['price'] is None and not item['sold']),
                'Enter a price for every pack sold.',400)
        change=diffs['opening']+diffs['added']-diffs['sold']+diffs['returned']+diffs['adjusted']
        if day<g.today and change<0:
            # Check every intervening warehouse close, including transfers.
            low=one("""WITH daily AS (
                SELECT business_day,sum(q) AS q FROM (
                    SELECT business_day,delta-held_delta AS q FROM ledger WHERE variant=%s
                    UNION ALL SELECT business_day,delta FROM sheet_edits WHERE variant=%s
                ) events GROUP BY business_day
            ), running AS (
                SELECT business_day,sum(q) OVER(ORDER BY business_day) AS stock FROM daily
            ) SELECT min(stock) AS minimum FROM running WHERE business_day>%s""",key,key,day)
            require(old['warehouse']+change>=0 and
                    (low['minimum'] is None or low['minimum']+change>=0),
                    'This correction would leave negative warehouse stock on this or a later day.',409)
        g.c.execute('INSERT INTO balances VALUES(%s,0,0) ON CONFLICT DO NOTHING',(key,))
        require(one("""UPDATE balances SET packets=packets+%s WHERE variant=%s AND location=0
                       AND packets+%s>=0 RETURNING packets""",change,key,change),
                f"{old['product']} {old['pack']}: check stock and outstanding holdings.",409)
        # Each revision supports one client per pack. Split the audit trail within
        # this locked transaction, applying the net balance and price change once.
        revisions=max(revisions,len(lines))
        for i,line in enumerate(lines or [None]):
            delta=diffs.copy() if i==0 else dict.fromkeys(COLUMNS,0)
            if lines and not entry:
                for kind,column in [('sale','sold'),('return','returned')]:
                    if scope:
                        delta[column]=diffs[column] if line[1].endswith(kind) else 0
                    else:
                        delta[column]=min(delta[column],0)+(line[2] if line[1]==kind else 0)
            revision=version+1+i
            g.c.execute("""INSERT INTO sheet_edits(revision,variant,author,business_day,
                           opening,added,sold,returned,adjusted,price,previous_price,correction_reason,day_only)
                           VALUES(%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)""",
                        (revision,key,g.uid,day,*delta.values(),price,price if i else old['price'],reason,day<g.today))
            if line:
                g.c.execute("""INSERT INTO client_lines(revision,variant,client,kind,qty,note)
                               VALUES(%s,%s,%s,%s,%s,%s)""",(revision,key,*line))
    # api() increments once for every write.
    if revisions>1:
        g.c.execute('UPDATE inventory_revision SET version=version+%s',(revisions-1,))

def state():
    try:
        day=date.fromisoformat(request.args.get('day') or str(g.today))
    except ValueError:
        abort(400)
    require(day<=g.today,'Choose today or an earlier date.',400)
    version=one('SELECT version FROM inventory_revision')['version']
    view=request.args.get('view','')
    tag=f'{g.uid}-{version}-{day}-{g.today}-{view}'
    if request.args.get('since')==tag:
        return jsonify(unchanged=True)
    stats=sheet(day)
    edits=rows("""SELECT e.*,to_char(recorded,'HH24:MI') AS time,c.client,c.kind,c.qty,c.note
                  FROM sheet_edits e LEFT JOIN client_lines c USING(revision,variant)
                  WHERE business_day=%s ORDER BY revision DESC,variant""",day)
    return details(day,stats,version,tag,edits)

def sheet(day):
    stats=rows('''WITH totals AS (
        SELECT variant,
          sum(delta) FILTER (WHERE business_day<%s OR kind='opening') AS opening,
          sum(qty) FILTER (WHERE business_day=%s AND kind='receipt') AS added,
          sum(qty) FILTER (WHERE business_day=%s AND kind='sale') AS sold,
          sum(qty) FILTER (WHERE business_day=%s AND kind='return') AS returned,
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
        day,day,day,day,day,g.uid,day)
    totals=rows("""SELECT variant, sum(delta) AS stock,
        sum(CASE WHEN business_day<%s THEN delta ELSE opening END) AS opening,
        sum(added) FILTER(WHERE business_day=%s) AS added,
        sum(sold) FILTER(WHERE business_day=%s) AS sold,
        sum(returned) FILTER(WHERE business_day=%s) AS returned,
        sum(adjusted) FILTER(WHERE business_day=%s) AS adjusted
        FROM sheet_edits WHERE business_day<=%s GROUP BY variant""",*([day]*6))
    changes={t['variant']:t for t in totals}
    prices={p['variant']:p['price'] for p in rows("""SELECT DISTINCT ON (variant) variant,price
        FROM sheet_edits WHERE business_day<=%s AND (NOT day_only OR business_day=%s)
        ORDER BY variant,business_day DESC,revision DESC""",day,day)}
    for row in stats:
        edit=changes.get(row['id'],{})
        for key in (*COLUMNS,'stock'):
            row[key]+=int(edit.get(key) or 0)
        row['warehouse']=row['stock']-row['held']
        row['price']=prices.get(row['id'])
        if edit:
            row['unused']=False
    return stats

def details(day,stats,version,tag,edits):
    staff=rows("""SELECT id,name,username,role,active FROM staff
                  WHERE password_hash<>'' AND (%s OR id=%s) ORDER BY name""",g.admin,g.uid)
    holdings=rows('''SELECT variant,carrier,sum(held_delta) AS packets FROM ledger
                   WHERE business_day<=%s AND carrier IS NOT NULL AND (%s OR carrier=%s)
                   GROUP BY variant,carrier HAVING sum(held_delta)>0''',day,g.admin,g.uid)
    history=rows('''SELECT m.id,m.author,m.kind,m.note,m.carrier,m.amount_paise,
                    to_char(m.recorded,'HH24:MI') AS time,
                    json_agg(json_build_object('id',l.variant,'qty',l.qty) ORDER BY l.variant) AS items
                    FROM movements m JOIN lines l ON m.id=l.movement
                    WHERE business_day=%s AND (%s OR author=%s OR carrier=%s)
                    GROUP BY m.id ORDER BY m.id DESC''',day,g.admin,g.uid,g.uid)
    view=request.args.get('view')
    extra=report(day,view) if view in ('clients','analysis') else {}
    shops=directory()
    names=sorted((c['name'] for c in shops.values() if c['active']),key=str.casefold)
    # Include all authors' quantities even when the employee activity feed is restricted.
    totals=[dict(variant=k[0],kind=k[1],client=shops[k[2]]['name'],qty=n)
            for k,n in linked(day).items() if len(k)==3 and n and k[2] in shops]
    return jsonify(user=g.me,day=str(day),today=str(g.today),closed=closed(day),version=version,
                   clientNames=names,clientTotals=totals,**extra,
                   tag=tag,edits=edits,variants=stats,staff=staff,holdings=holdings,history=history)

@app.get('/dashboard')
def dashboard():
    return redirect('/dashboard/')

@app.get('/dashboard/icons/<file>')
def dashboard_icon(file):
    return send_from_directory(ROOT/'inventory/web/icons',file)

@app.get('/dashboard/')
@app.get('/dashboard/<file>')
def assets(file='index.html'):
    return send_from_directory(ROOT/'inventory/web',file,
                               mimetype={'.js':'text/javascript','.webmanifest':'application/manifest+json'}.get(Path(file).suffix))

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
            with db() as c:
                SETTLEMENTS_FROM=str(c.execute('SELECT current_date AS d').fetchone()['d'])
            subprocess.run(['node','tests/inventory.mjs',BASE],check=True)
            # Advance the calendar in the disposable database only.
            with db() as c:
                c.execute("UPDATE movements SET business_day=current_date-1")
                c.execute("UPDATE sheet_edits SET business_day=current_date-1")
                c.execute("UPDATE closures SET business_day=current_date-1")
            with app.test_request_context('/api/state'):
                with db() as g.c:
                    g.today=one('SELECT current_date AS d')['d']
                    g.me=one("SELECT id,role FROM staff WHERE role='founder'")
                    g.uid,g.admin=g.me['id'],True
                    snapshot=state().get_json()
                    assert not snapshot['closed'] and not snapshot['history']
                    assert all(v['opening']==v['stock'] and v['sold']==0 for v in snapshot['variants'])
                    assert snapshot['variants'][0]['opening']==94
                    assert snapshot['variants'][0]['price']==2550
                    assert not snapshot['edits']
                    assert one('SELECT packets FROM balances WHERE variant=%s AND location=0',
                               snapshot['variants'][0]['id'])['packets']==94
                    print('PASS next-day opening and daily reset')
                    # Yesterday's sales are visible in history but outside the opening balance.
                    prior=report(g.today-timedelta(days=1),'clients')
                    assert prior['total']['revenue'] and all(a['balance']==0 for a in prior['accounts'])
                    SETTLEMENTS_FROM=str(g.today-timedelta(days=1))
                    yesterday=report(g.today-timedelta(days=1),'clients')
                    today=report(g.today,'clients')
                    def dawat(report):
                        return next(a for a in report['accounts'] if a['name']=='Dawat')
                    assert dawat(yesterday)['balance']==2550 and not dawat(yesterday)['payments']
                    assert dawat(today)['balance']==1055 and dawat(today)['paid']==1495
                    print('PASS zero opening debt, carried bills and date-specific receipts')
                    # Move the fixture across a calendar boundary, then reprice one pack.
                    g.c.execute("UPDATE movements SET business_day=date_trunc('month',current_date)::date-1")
                    g.c.execute("UPDATE sheet_edits SET business_day=date_trunc('month',current_date)::date-1")
                    g.c.execute("UPDATE closures SET business_day=date_trunc('month',current_date)::date-1")
                    g.c.execute("""INSERT INTO sheet_edits(revision,variant,author,business_day,
                        opening,added,sold,returned,adjusted,price,previous_price)
                        SELECT version+1,%s,%s,current_date,0,0,3,1,0,3000,2550 FROM inventory_revision""",
                        (snapshot['variants'][0]['id'],g.uid))
                    months=report(g.today,'analysis')['months']
                    previous,current=sorted(months)
                    assert months[previous]['revenue']==14*2550
                    assert months[current]['revenue']==3*3000
                    assert months[current]['returned']==1
                    old_day=one("SELECT business_day FROM closures")['business_day']
                    old_row=sheet(old_day)[0]
                    g.body=dict(day=str(old_day),version=snapshot['version']+1,
                                correction='Check past stock',rows=[dict(old_row,added=9,price=2700)])
                    g.c.execute('UPDATE inventory_revision SET version=version+1')
                    save_sheet()
                    assert closed(old_day) and sheet(old_day)[0]['price']==2700
                    assert sheet(g.today)[0]['opening']==97 and sheet(g.today)[0]['price']==3000
                    assert report(g.today,'analysis')['months'][previous]['revenue']==14*2700
                    print('PASS monthly price history, corrections and gross revenue')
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
