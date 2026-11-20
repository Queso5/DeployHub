import { readFileSync } from 'fs'
import { createPrivateKey } from 'crypto'

const text = readFileSync('D:/privatekeydecaltech.ppk', 'utf8')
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
const privHeader = lines[i]
i++
const privCount = parseInt(privHeader.slice('Private-Lines: '.length), 10)
const privLines = []
for (let j = 1; j <= privCount; j++) privLines.push(lines[i + j] ?? '')

const pub = Buffer.from(pubLines.join(''), 'base64')
const priv = Buffer.from(privLines.join(''), 'base64')

let off = 0
const type = readSshString(pub, off)
off = type.nextOffset
const e = readSshBuf(pub, off)
off = e.nextOffset
const n = readSshBuf(pub, off)
console.log('pub', type.value, 'e bytes', e.value.length, 'n bytes', n.value.length)

let poff = 0
const parts = []
for (let k = 0; k < 8 && poff < priv.length; k++) {
  const b = readSshBuf(priv, poff)
  parts.push(b.value.length)
  poff = b.nextOffset
}
console.log('priv mpint lengths', parts, 'consumed', poff, 'total', priv.length)

try {
  const d = readSshBuf(priv, 0)
  let x = d.nextOffset
  const p = readSshBuf(priv, x)
  x = p.nextOffset
  const q = readSshBuf(priv, x)
  const keyObject = createPrivateKey({
    key: {
      kty: 'RSA',
      n: n.value.toString('base64url'),
      e: e.value.toString('base64url'),
      d: d.value.toString('base64url'),
      p: p.value.toString('base64url'),
      q: q.value.toString('base64url')
    },
    format: 'jwk'
  })
  const pem = keyObject.export({ type: 'pkcs1', format: 'pem' })
  console.log('PEM OK', String(pem).slice(0, 30))
} catch (err) {
  console.error('JWK fail', err.message)
}