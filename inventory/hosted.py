"""Gunicorn entrypoint. Provision the database separately before startup."""
import os
from urllib.parse import urlsplit, parse_qs
from flask import send_from_directory
from . import server
from .server import app, url, ROOT

origin = server.origin
if not origin and os.getenv('RENDER_EXTERNAL_HOSTNAME'):
    origin = server.origin = 'https://' + os.environ['RENDER_EXTERNAL_HOSTNAME']

host = urlsplit(origin)
if host.scheme != 'https' or not host.hostname or origin != 'https://' + host.hostname:
    raise RuntimeError('Set DOSI_PUBLIC_ORIGIN to the exact HTTPS inventory origin')
if not url or parse_qs(urlsplit(url).query).get('sslmode') != ['verify-full']:
    raise RuntimeError('Set DOSI_DATABASE_URL to a direct PostgreSQL URL with sslmode=verify-full')
if len(os.getenv('SETUP_KEY','')) < 32:
    raise RuntimeError('Supply a random SETUP_KEY of at least 32 characters')

@app.get('/healthz')
def health():
    return {'ok': True}

@app.get('/assets/<path:file>')
def inventory_asset(file):
    return send_from_directory(ROOT / 'assets', file)

@app.before_request
def only_inventory():
    from flask import request, abort, redirect
    if request.path == '/':
        return redirect('/dashboard/')
    if not request.path.startswith(('/api/', '/dashboard/', '/assets/')) and request.path not in ('/dashboard', '/healthz'):
        abort(404)
