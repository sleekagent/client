// Claude command-hook adapter. Leave the mapping in the parent process.
import { readFileSync } from 'node:fs'
import { connect } from 'node:net'
import { privacySession } from './privacy.mjs'

function send(path, body) {
  return new Promise((resolve, reject) => {
    const client = connect(path)
    client.setTimeout(3500, () => client.destroy(Error()))
    client.on('error', reject)
    client.setEncoding('utf8')
    let result = ''
    client.on('data', (chunk) => {
      result += chunk
    })
    client.on('end', () => {
      try {
        resolve(JSON.parse(result))
      } catch {
        reject(Error())
      }
    })
    client.end(body)
  })
}

try {
  const body = readFileSync(0, 'utf8')
  const event = JSON.parse(body)
  let result
  try {
    if (!process.argv[2]) throw Error()
    result = await send(process.argv[2], body)
  } catch {
    // A broken session still masks results and refuses unresolved tool arguments.
    result = privacySession()(event)
  }
  if (result) process.stdout.write(JSON.stringify(result))
} catch {
  process.stderr.write('Sleek could not check this input.')
  process.exitCode = 2
}
