import { readFileSync } from 'fs'
import { createPrivateKey } from 'crypto'

const keyPath = process.argv[2] || 'D:/privatekeydecaltech.ppk'
const text = readFileSync(keyPath, 'utf8')
const lines = text.replace(/\r\n/g, '\n').split('\n')

function readSshString(buf, offset) {
  const len = buf.readUInt32BE(offset)
  const value = buf.subarray(offset + 4, offset + 4 + len).toString('ascii')
  return { value, nextOffset: offset + 4 + len }
}
function readSshBuf(buf, offset) {
  const len = buf.readUInt32BE(offset)
  return { value: buf.subarray(offset + 4, offset + 4 + len), nextOffset: offset + 4 + len }
}

const pubLines = []
let i = lines.findIndex((l) => l.startsWith('Public-Lines: '))
const pubCount = parseInt(lines[i].slice('Public-Lines: '.length), 10)
for (let j = 1; j <= pubCount; j++) pubLines.push(lines[i + j] ?? '')
i += pubCount + 1
const privCount = parseInt(lines[i].slice('Private-Lines: '.length), 10)
const privLines = []
for (let j = 1; j <= privCount; j++) privLines.push(lines[i + j] ?? '')

const pub = Buffer.from(pubLines.join(''), 'base64')
const priv = Buffer.from(privLines.join(''), 'base64')
const typeName = readSshString(pub, 0).value
console.log('type', typeName, 'pub len', pub.length, 'priv len', priv.length)
console.log('priv head', priv.subarray(0, 20).toString('hex'))

try {
  const { loadPrivateKeyForSsh2 } = await import('../shared/ppkKey.ts')
  await loadPrivateKeyForSsh2(keyPath, '')
  console.log('loadPrivateKeyForSsh2 OK')
} catch (e) {
  console.error('loadPrivateKeyForSsh2', e.message)
}