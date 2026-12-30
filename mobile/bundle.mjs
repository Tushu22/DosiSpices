// Build one document for both WebViews. Keep the same HTTPS origin for cookies and API requests.
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs'
import {dirname,resolve} from 'node:path'
import {createHash} from 'node:crypto'
import {pathToFileURL} from 'node:url'

const read=name=>readFileSync(new URL('../inventory/web/'+name,import.meta.url),'utf8').replaceAll('\r\n','\n')

// These modules only use named exports and static imports. Fail on unsupported syntax.
function moduleScope(name){
  const exports=[]
  const source=read(name+'.js')
    .replace(/^import (\{[^}]+\}|\* as \w+) from '\.\/(\w+)\.js'$/gm,
      (_,binding,dependency)=>'const '+binding.replace(/^\* as /,'')+' = modules.'+dependency)
    .replace(/^export ((?:async )?function|const) (\w+)/gm,(_,type,key)=>{
      exports.push(key)
      return type+' '+key
    })
  if(/^\s*(import|export)\s/m.test(source)) throw Error('Unsupported module syntax in '+name)
  return 'modules.'+name+'=(()=>{\n'+source+'\nreturn {'+exports.join(',')+'}\n})();'
}

export function mobileDocument(){
  const theme=read('theme.js')
  const script=['"use strict";','const modules={};',...['ui','analysis','handheld','app'].map(moduleScope)].join('\n')
  const hashes=[theme,script].map(js=>"'sha256-"+createHash('sha256').update(js).digest('base64')+"'").join(' ')
  const css=read('styles.css')+'\n'+read('handheld.css')
  if(/<\/script/i.test(script+theme)||/<\/style/i.test(css)) throw Error('Unsafe inline content')
  return read('index.html')
    .replace('<html lang="en-IN">','<html lang="en-IN" data-bundled="true">')
    .replace(/  <link [^>]+>\n/g,'')
    .replace('  <script src="theme.js"></script>',()=>`  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src ${hashes}; style-src 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; base-uri 'none'; form-action 'none'">
  <script>${theme}</script>
  <style>${css}</style>`)
    .replace('  <script type="module" src="app.js"></script>','')
    .replace('</body>',()=>'<script>'+script+'</script>\n</body>')
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const output=resolve(process.argv[2])
  mkdirSync(dirname(output),{recursive:true})
  writeFileSync(output,mobileDocument())
}
