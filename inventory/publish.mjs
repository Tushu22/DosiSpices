import {execFileSync} from 'node:child_process'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'

const dir=mkdtempSync(join(tmpdir(),'dosi-publish-'))
const git=(...args)=>execFileSync('git',args,{
  cwd:resolve(import.meta.dirname,'..'),
  env:{...process.env,GIT_INDEX_FILE:join(dir,'index')},
  stdio:['inherit','pipe','inherit'],encoding:'utf8'
}).trim()
try {
  const ref='refs/heads/inventory-render'
  if(git('remote','get-url','origin')!=='https://github.com/Tushu22/DosiSpices.git')
    throw Error('Unexpected Git remote. Check origin.')
  const remote=git('ls-remote','origin',ref)
  if(remote) git('fetch','--no-tags','origin',ref)
  const base=remote?git('rev-parse','FETCH_HEAD'):git('rev-parse','HEAD')
  git('read-tree',base)
  git('add','--','.gitignore','inventory/hosted.py','inventory/server.py',
    'inventory/requirements.txt','inventory/schema.sql','inventory/web/index.html',
    'inventory/web/inventory.webmanifest','inventory/web/icons/dosi-180.png',
    'inventory/web/handheld.css','inventory/web/handheld.js',
    'inventory/web/icons/dosi-192.png','inventory/web/icons/dosi-512.png',
    'inventory/web/styles.css','inventory/web/app.js','inventory/web/ui.js','inventory/web/analysis.js','inventory/web/theme.js','render.yaml')
  const tree=git('write-tree')
  const changed=git('diff','--cached','--name-only',base)
  if(changed) console.log(changed)
  const commit=changed?git('commit-tree',tree,'-p',base,'-m','Prepare inventory backend for Render and Neon'):base
  git('push','origin',commit+':'+ref)
  if(!git('ls-remote','origin',ref).startsWith(commit)) throw Error('Remote verification failed.')
  console.log('Verified inventory-render on GitHub:',commit.slice(0,10))
} catch(error) {
  console.error(error.message)
  process.exitCode=1
} finally {
  rmSync(dir,{recursive:true,force:true})
}
