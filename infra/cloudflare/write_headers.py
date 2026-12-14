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

The shopper's service worker saves index.html on the phone together with these headers, and fetches
it again only when its revision changes. The revision covers the page, not the headers, so it is
rewritten here to cover both. Otherwise returning shoppers keep the old CSP.
"""

import base64
import hashlib
import re
import sys
from pathlib import Path

ORIGIN = re.compile(r"^https://[a-z0-9.-]+$")
INLINE_SCRIPT = re.compile(r"<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)</script>")
PAYSTACK = "https://checkout.paystack.com"
PAGE_REVISION = re.compile(r'("revision":")([0-9a-f]{32})(","url":"index\.html")')


def stamp_service_worker(root: Path, headers: str) -> bool:
    """Make the saved page's revision depend on the headers too. False if the app has no worker."""
    worker = root / "sw.js"
    if not worker.exists():
        return False

    def revision(match: re.Match[str]) -> str:
        page = hashlib.sha256((root / "index.html").read_bytes())
        page.update(headers.encode())
        return match[1] + page.hexdigest()[:32] + match[3]

    text, count = PAGE_REVISION.subn(revision, worker.read_text(encoding="utf-8"))
    if count != 1:
        raise SystemExit(f"{worker}: expected one index.html revision, found {count}")
    worker.write_text(text, encoding="utf-8")
    return True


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
    headers = f"""/*
  Content-Security-Policy: {csp}
  Strict-Transport-Security: max-age=31536000; includeSubDomains
  X-Content-Type-Options: nosniff
  Referrer-Policy: strict-origin-when-cross-origin
  Permissions-Policy: camera=(self), geolocation=(self), microphone=(), payment=(self "{PAYSTACK}")
  Cross-Origin-Opener-Policy: same-origin-allow-popups

/assets/*
  Cache-Control: public, max-age=31536000, immutable
"""
    (root / "_headers").write_text(headers, encoding="utf-8")
    stamped = stamp_service_worker(root, headers)
    print(
        f"{root}/_headers: {len(hashes)} inline script hash(es)"
        + ("; service worker revision updated" if stamped else "")
    )
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
