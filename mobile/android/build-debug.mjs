// Offline Windows build for the platform-only Android app. No machine-wide changes.
import {existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync, copyFileSync} from 'node:fs'
import {join, resolve} from 'node:path'
import {execFileSync} from 'node:child_process'
import {tmpdir} from 'node:os'
import {mobileDocument} from '../bundle.mjs'

process.chdir(import.meta.dirname)
const env=process.env
const sdk=env.ANDROID_HOME || env.ANDROID_SDK_ROOT || join(env.USERPROFILE,'AppData/Local/Android/Sdk')
const tools=join(sdk,'build-tools','36.0.0')
const jdk=env.STUDIO_JDK || join(env.ProgramFiles,'Android/Android Studio/jbr')
const bin=name=>join(jdk,'bin',name+'.exe')
const run=(exe,...args)=>execFileSync(exe,args,{stdio:'inherit',windowsHide:true})
const build=readFileSync('app/build.gradle','utf8')
function setting(name){
  const value=build.match(new RegExp('^\\s*'+name+"\\s+'?([\\w.]+)",'m'))?.[1]
  if(!value) throw Error('Missing '+name)
  return value
}
if(/\bimplementation\b/.test(build)) throw Error('Use Gradle to resolve app dependencies.')
const platform=[setting('compileSdk'),'37.0','37'].map(v=>join(sdk,'platforms','android-'+v,'android.jar')).find(p=>existsSync(p))
if(!platform) throw Error('Install Android SDK platform 36 or 37.')
console.log('Using',platform)
const work=mkdtempSync(join(tmpdir(),'dosi-apk-'))
const src=resolve('app/src/main')
const out=resolve('app/build/outputs/apk/debug')
const key=resolve('.gradle/dosi-debug.keystore')
const pkg=setting('applicationId')
const min=setting('minSdk')
const apk=join(out,'DosiInventory-debug.apk')
mkdirSync(out,{recursive:true})
mkdirSync('.gradle',{recursive:true})
process.chdir(work)
for(const dir of ['gen','classes','dex','assets']) mkdirSync(dir)
writeFileSync('assets/dashboard.html',mobileDocument())
const manifest=readFileSync(join(src,'AndroidManifest.xml'),'utf8')
writeFileSync('AndroidManifest.xml',manifest.replace('<manifest ', '<manifest package="'+pkg+'" '))
const aapt=join(tools,'aapt2.exe')
run(aapt,'compile','--dir',join(src,'res'),'-o','resources.zip')
run(aapt,'link','-o','app.apk','-I',platform,'-A','assets','--manifest','AndroidManifest.xml','--java','gen',
    '--min-sdk-version',min,'--target-sdk-version',setting('targetSdk'),'--version-code',setting('versionCode'),
    '--version-name',setting('versionName'),'--debug-mode','resources.zip')
const javaFiles=dir=>readdirSync(dir,{recursive:true}).filter(p=>p.endsWith('.java')).map(p=>join(dir,p))
run(bin('javac'),'--release','17','-encoding','UTF-8','-classpath',platform,'-d','classes',...javaFiles('gen'),...javaFiles(join(src,'java')))
run(bin('jar'),'cf','classes.jar','-C','classes','.')
run(bin('java'),'-cp',join(tools,'lib/d8.jar'),'com.android.tools.r8.D8','--min-api',min,'--lib',platform,'--output','dex','classes.jar')
run(bin('jar'),'uf','app.apk','-C','dex','classes.dex')
run(join(tools,'zipalign.exe'),'4','app.apk','aligned.apk')
if(!existsSync(key)) run(bin('keytool'),'-genkeypair','-keystore',key,'-alias','androiddebugkey','-storepass','android',
    '-keypass','android','-keyalg','RSA','-keysize','2048','-validity','10000','-dname','CN=Android Debug,O=Android,C=US')
const sign=(...args)=>run(bin('java'),'-jar',join(tools,'lib/apksigner.jar'),...args)
sign('sign','--ks',key,'--ks-pass','pass:android','--ks-key-alias','androiddebugkey','--out','signed.apk','aligned.apk')
sign('verify','--verbose','signed.apk')
run(join(tools,'zipalign.exe'),'-c','4','signed.apk')
copyFileSync('signed.apk',apk)
console.log('Verified debug APK:',apk)
