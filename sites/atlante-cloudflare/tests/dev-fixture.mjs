import {mkdirSync,writeFileSync} from 'node:fs'
import {environment,token} from './local-worker.mjs'
const {channel,macToken,phone,MAC_VERIFY,PHONE_VERIFY}=environment(token().slice(0,32),token())
mkdirSync('.wrangler',{recursive:true})
writeFileSync('.wrangler/fixture.json',JSON.stringify({channel,macToken,phone}),{mode:0o600})
writeFileSync('.dev.vars','MAC_VERIFY='+MAC_VERIFY+'\nPHONE_VERIFY='+PHONE_VERIFY+'\n',{mode:0o600})
