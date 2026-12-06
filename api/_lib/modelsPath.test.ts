import { describe, expect, it } from 'vitest'
import { modelsSegments } from './modelsPath'

const O = 'https://x.test'
const ID = '3f2b8c1e-9d4a-4e6f-8a1b-2c3d4e5f6a7b'

// Behind the vercel.json rewrite (/api/models/:path* -> /api/models?__p=:path*) the function may see either form.
describe('modelsSegments', () => {
  it('gives no segments for the collection', () => {
    expect(modelsSegments(O + '/api/models')).toEqual([])
    expect(modelsSegments(O + '/api/models/')).toEqual([])
    expect(modelsSegments(O + '/api/models?x=1')).toEqual([])
  })
  it('reads the original form', () => {
    expect(modelsSegments(`${O}/api/models/${ID}`)).toEqual([ID])
    expect(modelsSegments(`${O}/api/models/${ID}/complete`)).toEqual([ID, 'complete'])
    expect(modelsSegments(`${O}/api/models/${ID}/file?a=1`)).toEqual([ID, 'file'])
  })
  it('reads the rewritten form', () => {
    expect(modelsSegments(`${O}/api/models?__p=${ID}`)).toEqual([ID])
    expect(modelsSegments(`${O}/api/models?__p=${ID}%2Ffile`)).toEqual([ID, 'file'])
    // Seen on Vercel: the original path is kept and the rewrite adds __p on top of it.
    expect(modelsSegments(`${O}/api/models/${ID}/file?__p=${ID}%2Ffile`)).toEqual([ID, 'file'])
    expect(modelsSegments(`${O}/api/models/${ID}?__p=${ID}`)).toEqual([ID])
    expect(modelsSegments(`${O}/api/models/${ID}/complete?__p=${ID}/complete`)).toEqual([ID, 'complete'])
  })
  it.each([
    '/api/models?__p=a&__p=b',
    '/api/models/abc?__p=other',
    '/api/models/abc/file?__p=abc',
    '/api/models/abc?__p=abc%2Ffile',
    '/api/models?__p=..%2Fauth',
    '/api/models?__p=a%2F%2Fb',
    '/api/models?__p=a%252Fb',
    '/api/models?__p=a%5Cb',
    '/api/models?__p=a%00b',
    '/api/models/../auth/x',
    '/api/models/a//b',
    '/api/other',
    '/api/modelsx',
  ])('refuses %s', (p) => {
    expect(modelsSegments(O + p)).toBeNull()
  })
  it('refuses a URL that does not parse', () => {
    expect(modelsSegments('not a url')).toBeNull()
  })
})
