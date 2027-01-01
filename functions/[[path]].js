/**
 * SPDX-License-Identifier: LicenseRef-Proprietary
 * Copyright (c) 2027 Fadhil Akbar Cariearsa. All Rights Reserved.
 * Cloudflare Pages Functions entrypoint — delegates to shared proxy engine.
 * Keeps Pages compatibility while Cloudflare Workers deploys via src/worker.js.
 */
export {
  onRequest,
  normalizeOrigin,
  isPrivatePath,
  getCanonicalRedirect,
  rewriteLocation,
  rewriteSetCookie,
} from "../src/proxy.js";
