import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { spawn, execFileSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { resolve, join } from 'node:path'

process.chdir(resolve(import.meta.dirname, '..'))
const local = resolve('.inventory-data')
const rotate = process.argv.includes('--change-password')
if (rotate && (process.env.DOSI_DATABASE_URL || !existsSync(join(local,'pg','PG_VERSION')))) {
  throw Error('Password changes require the existing local inventory database.')
}
mkdirSync(local, {recursive:true})
const bin = process.env.PG_BIN || String.raw`C:\Program Files\PostgreSQL\19\bin`
const python = process.env.INVENTORY_PYTHON || String.raw`C:\Program Files\pgAdmin 4\python\python.exe`
const env = {...process.env, PG_BIN:bin, PYTHONUTF8:'1'}
let started = false
const secret = name => {
  const path = join(local,name)
  if (!existsSync(path)) writeFileSync(path,randomBytes(32).toString('hex'),{flag:'wx',mode:0o600})
  return readFileSync(path,'utf8').trim()
}
const pg = (name, ...args) => execFileSync(join(bin,name+'.exe'), args, {env,windowsHide:true,stdio:'inherit'})
if (!env.DOSI_DATABASE_URL) {
  const data = join(local,'pg')
  if (existsSync(join(data,'PG_VERSION')) && !existsSync(join(local,'db-password'))) throw Error('Restore .inventory-data/db-password from backup')
  const password = secret('db-password')
  Object.assign(env,{PGHOST:'127.0.0.1',PGUSER:'dosi_master',PGPASSWORD:password,PGPORT:'55432',PGCONNECT_TIMEOUT:'4'})
  if (!existsSync(join(data,'PG_VERSION'))) {
    pg('initdb','-D',data,'-E','UTF8','--locale=C','-U',env.PGUSER,'-A','scram-sha-256','--pwfile='+join(local,'db-password'))
  }
  if (process.argv.includes('--stop')) {
    pg('pg_ctl','-D',data,'-m','fast','stop')
    process.exit()
  }
  try {
    pg('pg_ctl','-D',data,'status')
    if (rotate) {
      console.error('Stop Start-Inventory.cmd with Ctrl+C first, then run this utility again.')
      process.exit(1)
    }
  }
  catch {
    pg('pg_ctl','-D',data,'-l',join(local,'postgres.log'),'-o','-h 127.0.0.1 -p 55432','-w','start')
    started = true
  }
  if (process.argv.includes('--database-only')) process.exit()
} else if (process.argv.includes('--stop')) process.exit()
if (!rotate) env.SETUP_KEY = secret('setup-key')
const script = rotate ? 'inventory/password.py' : 'inventory/server.py'
const child = spawn(python,['-u',script,...process.argv.slice(2)],{env,windowsHide:true,stdio:'inherit'})
child.on('exit',code=>{
  if(started) pg('pg_ctl','-D',join(local,'pg'),'-m','fast','-w','stop')
  process.exitCode=code??1
})
process.on('SIGINT',()=>child.kill())
