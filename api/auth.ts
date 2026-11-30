import { getAuth } from './_lib/auth.js'
import { guardRequest } from './_lib/authRequest.js'

// One function for every /api/auth/* path. vercel.json rewrites them to /api/auth?__p=<path>
// because the URL seen behind a rewrite is not guaranteed, so the original URL is rebuilt here,
// and anything odd is refused before Better Auth sees it.
export default {
  async fetch(request: Request): Promise<Response> {
    const guarded = await guardRequest(request)
    if (guarded instanceof Response) {
      return guarded
    }
    return getAuth().handler(guarded)
  },
}
