// Only user-supplied status codes. Never retry a request or inspect provider traffic.
export function providerStatus(code) {
  if (!/^[1-5][0-9]{2}$/.test(code)) throw Error('Supply the three-digit HTTP status only.')
  if (code === '401') return 'Authentication required. Check the active account and sign in again.'
  if (code === '403' || code === '451')
    return 'Access refused. Check provider eligibility, region and organization policy. Do not retry on another exit.'
  if (code === '402' || code === '429')
    return 'Check billing, quota and rate limits. Respect any provider retry interval.'
  if (code.startsWith('5'))
    return 'Service or upstream error. Check provider status before resuming interrupted work.'
  return 'An HTTP response arrived. This alone does not confirm a working stream or account eligibility.'
}
