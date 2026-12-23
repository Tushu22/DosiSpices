import { createServer } from 'node:http'
import { readFileSync, mkdtempSync } from 'node:fs'
import { spawn } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import assert from 'node:assert/strict'

const reduced = process.argv.includes('--reduced-motion')
const server = createServer((req, res) => {
  const path = new URL(req.url, 'http://localhost').pathname
  if (path === '/') return res.end(readFileSync('tests/check.html'))
  const file = path.endsWith('/') ? path + 'index.html' : path
  if (!/^\/[\w/-]+\.(html|css|js|jpg|png|webp)$/.test(file)) return res.writeHead(404, {'Content-Type':'text/html'}).end(readFileSync('dist/404.html'))
  const type = {html:'text/html', js:'text/javascript', css:'text/css', jpg:'image/jpeg', png:'image/png', webp:'image/webp'}
  res.setHeader('Content-Type', type[file.split('.').pop()])
  // Keep network requests, including the real mail SDK, out of the test.
  res.setHeader('Content-Security-Policy', "default-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'none'; form-action 'none'")
  try { res.end(readFileSync('dist' + file)) } catch { res.writeHead(404).end() }
})
server.listen(0, '127.0.0.1', () => {
  const browser = process.env.CHROME || 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'
  const chrome = spawn(browser, [
    '--headless', '--disable-gpu', '--no-first-run', '--disable-background-networking',
    ...(reduced ? ['--force-prefers-reduced-motion'] : []),
    '--user-data-dir=' + mkdtempSync(join(tmpdir(), 'dosi-test-')),
    '--virtual-time-budget=30000', '--dump-dom', 'http://127.0.0.1:' + server.address().port + (reduced ? '/?reduced' : '/')
  ], {windowsHide:true, timeout:30000})
  let output = '', errors = ''
  chrome.stdout.on('data', chunk => output += chunk)
  chrome.stderr.on('data', chunk => errors += chunk)
  chrome.on('close', () => {
    server.close()
    const result = output.match(/<pre>(.*?)<\/pre>/s)?.[1]
    console.log(result || errors.slice(-500))
    assert(result?.endsWith('PASS'))
  })
})

