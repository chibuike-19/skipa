#!/usr/bin/env python3
"""Write `_headers` into a built web app (Cloudflare Workers static assets read it).

The AD section 11 security headers. The CSP allows no inline script except the exact ones in the
built HTML, by hash (the shopper's Opera Mini redirect), so a new inline script fails loudly.

    python3 infra/cloudflare/write_headers.py <dist dir> <api origin> [assets origin]

Sources the apps need: the API (fetch and server-sent events), brand images on R2 (the assets
origin; without one the API serves them under /dev-assets), Paystack's inline window (iframe on
checkout.paystack.com, which calls api.paystack.co), the self-hosted zxing WebAssembly
('wasm-unsafe-eval'), the shopper's service worker. Styles allow 'unsafe-inline' because React style
attributes and Paystack's injected styles need it; scripts do not.
"""

import base64
import hashlib
import re
import sys
from pathlib import Path

ORIGIN = re.compile(r"^https://[a-z0-9.-]+$")
INLINE_SCRIPT = re.compile(r"<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)</script>")
PAYSTACK = "https://checkout.paystack.com"


def main(argv: list[str]) -> int:
    if len(argv) not in (2, 3) or not all(ORIGIN.match(o) for o in argv[1:]):
        print(__doc__.strip().splitlines()[4], file=sys.stderr)
        return 1
    dist, api, *assets = argv
    root = Path(dist)

    hashes: list[str] = []
    for page in sorted(root.glob("*.html")):
        for body in INLINE_SCRIPT.findall(page.read_text(encoding="utf-8")):
            if body.strip():
                digest = base64.b64encode(hashlib.sha256(body.encode()).digest()).decode()
                if f"'sha256-{digest}'" not in hashes:
                    hashes.append(f"'sha256-{digest}'")

    csp = "; ".join(
        [
            "default-src 'self'",
            " ".join(["script-src 'self' 'wasm-unsafe-eval'", *hashes]),
            "style-src 'self' 'unsafe-inline'",
            " ".join(["img-src 'self' data: blob:", api, *assets]),
            "font-src 'self' data:",
            f"connect-src 'self' {api} https://api.paystack.co",
            f"frame-src {PAYSTACK}",
            "worker-src 'self'",
            "manifest-src 'self'",
            "media-src 'self' blob:",
            "object-src 'none'",
            "base-uri 'self'",
            f"form-action 'self' {PAYSTACK}",
            "frame-ancestors 'none'",
            "upgrade-insecure-requests",
        ]
    )
    (root / "_headers").write_text(
        f"""/*
  Content-Security-Policy: {csp}
  Strict-Transport-Security: max-age=31536000; includeSubDomains
  X-Content-Type-Options: nosniff
  Referrer-Policy: strict-origin-when-cross-origin
  Permissions-Policy: camera=(self), geolocation=(self), microphone=(), payment=(self "{PAYSTACK}")
  Cross-Origin-Opener-Policy: same-origin-allow-popups

/assets/*
  Cache-Control: public, max-age=31536000, immutable
""",
        encoding="utf-8",
    )
    print(f"{root}/_headers: {len(hashes)} inline script hash(es)")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
