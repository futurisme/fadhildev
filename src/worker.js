/**
 * SPDX-License-Identifier: LicenseRef-Proprietary
 * Copyright (c) 2027 Fadhil Akbar Cariearsa. All Rights Reserved.
 * Cloudflare Workers with Static Assets entrypoint for https://fadhil.dev
 * Owner: Fadhil Akbar Cariearsa
 *
 * Static files in ./dist bypass the Worker via negative exclusions in [assets].run_worker_first
 * for zero-overhead Edge CDN caching. All dynamic routes, root /autonomous knowledge articles,
 * WebSocket upgrades (/ecoworld/ws), and APIs enter this Worker and proxy cleanly via src/proxy.js.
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
