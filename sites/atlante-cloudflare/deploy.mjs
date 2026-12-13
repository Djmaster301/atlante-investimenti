import {copyFile,rename,mkdir} from 'node:fs/promises'
await rename('dist','dist-client')
await mkdir('dist')
await rename('dist-client','dist/client')
await copyFile('worker/headers.txt','dist/client/_headers')
