import { getAuth } from './_lib/auth.js'
import { withRestoredUrl } from './_lib/authRequest.js'

// One function for every /api/auth/* path. vercel.json rewrites them to /api/auth?__p=<path>
// because the URL seen behind a rewrite is not guaranteed, so the original URL is rebuilt here.
export default {
  fetch(request: Request): Promise<Response> | Response {
    const restored = withRestoredUrl(request)
    if (restored === null) {
      return Response.json({ error: 'Bad request' }, { status: 400 })
    }
    return getAuth().handler(restored)
  },
}
