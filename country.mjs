import countries from './countries.json' with {type:'json'}
export {countries}
export function countryCode(value) {
  if (typeof value !== 'string' || !Object.hasOwn(countries, value)) throw Error('Choose a supported country code.')
  return value
}
// Called before connecting. Retain only the two-letter country for this prompt.
export async function locate(request = fetch) {
  try {
    const response = await request('https://www.cloudflare.com/cdn-cgi/trace', {
      signal:AbortSignal.timeout(3500), redirect:'error', credentials:'omit', cache:'no-store'
    })
    if (response.ok) return countryCode((await response.text()).match(/^loc=([A-Z]{2})\r?$/m)?.[1])
  } catch {}
  return null
}
