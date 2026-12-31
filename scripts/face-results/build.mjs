// Build only from the last released home + SGT worker. Keep the private
// baseline outside the Pages checkout and never modify its working files.
import {readFileSync,writeFileSync,mkdirSync,realpathSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {execFileSync} from 'node:child_process'
import {homedir} from 'node:os'
import {resolve,join} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import assert from 'node:assert/strict'

const here=fileURLToPath(new URL('.',import.meta.url))
const base=realpathSync(process.argv[3] || join(homedir(),'.local/state/moony95-ctx_ea01c0d73795/service'))
const output=resolve(process.argv[2])
mkdirSync(output,{mode:0o700})
const digests={
  client:'694ecb68e630c93b0e8607688fc71cc8ffeeaa239ea474b1c0cb15f85c6d867f',
  edge:'d51bf025bdfc6b91ee80428755e4d50e8c4277f6a93a35bc5339c0cd24df9099',
  index:'04ac0287226388cbb00cb7269ad574949dfd7a0097667e692925322013381b21',
  kakao:'7798e80e9e425d0ddcb2dc53a7aee285ea2b1b9d7f7b9c2509087e94489a711e',
  oidc:'197e4a7b8a772fa153e24f26e669114879bf6d5f7e23d5a7c7009a91f160459e',
  ops:'bf9b2a1eedc20c78d2f5cb7c6bead5a3a6337283ef6f2e038e09f4a510a71e4f',
  ui:'399d640abde78bdc396936a14b6300db418399755ec3a11eac37342f276dd02a'
}
const emit=(name,data)=>writeFileSync(join(output,name),data,{mode:0o600})
for(const [module,hash] of Object.entries(digests)){
  const name=module+'.mjs', data=readFileSync(join(base,name))
  assert.equal(createHash('sha256').update(data).digest('hex'),hash,name)
  emit(name,data)
}
const {ui}=await import(pathToFileURL(join(output,'ui.mjs')))
emit('profile.js',ui.assets['profile.js'][1])
execFileSync('patch',['-p1','--batch','--fuzz=0','-i',join(here,'worker.patch')],{cwd:output})
const profile=readFileSync(join(output,'profile.js'),'utf8')+'\n'+readFileSync(join(here,'profile-results.js'),'utf8')
emit('profile.js',profile)
emit('ui.mjs',readFileSync(join(output,'ui.mjs'),'utf8')+'\nui.assets["profile.js"][1]='+JSON.stringify(profile)+';\n')
