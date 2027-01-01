/**
 * SPDX-License-Identifier: LicenseRef-Proprietary
 * Copyright (c) 2027 Fadhil Akbar Cariearsa. All Rights Reserved.
 * Cloudflare Workers with Static Assets entrypoint for https://fadhil.dev
 * Owner: Fadhil Akbar Cariearsa
 *
 * Static files in ./dist are served directly by Cloudflare Edge CDN (free, unlimited).
 * Only dynamic backend routes matched by [assets].run_worker_first invoke this Worker,
 * which reverse-proxies them to env.VPS_ORIGIN via src/proxy.js.
 */
import { onRequest } from "./proxy.js";

export default {
  async fetch(request, env, ctx) {
    return onRequest({
      request,
      env,
      waitUntil: (promise) => ctx.waitUntil(promise),
    });
  },
};
