/** Base64url, the form keys and challenges travel in. */
export function b64u(b: ArrayBuffer | Uint8Array): string {
  const a = b instanceof Uint8Array ? b : new Uint8Array(b)
  let s = ''
  for (const x of a) s += String.fromCharCode(x)
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}
export function unb64u(s: string): Uint8Array<ArrayBuffer> {
  const t = atob(s.replace(/-/g, '+').replace(/_/g, '/'))
  const a = new Uint8Array(t.length)
  for (let i = 0; i < t.length; i++) a[i] = t.charCodeAt(i)
  return a
}
