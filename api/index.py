import sys
from pathlib import Path
from urllib.parse import parse_qsl, urlencode

ROOT_DIR = Path(__file__).resolve().parent.parent
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

from backend.main import app as fastapi_app  # noqa: E402


class VercelPathFixASGI:
    """
    Normalizes ASGI scope['path'] when Vercel rewrites /api/(.*) to /api/index.
    """

    def __init__(self, asgi_app):
        self.asgi_app = asgi_app

    async def __call__(self, scope, receive, send):
        if scope.get("type") == "http":
            raw_qs = scope.get("query_string", b"").decode("latin-1")
            pairs = parse_qsl(raw_qs, keep_blank_values=True)
            vercel_path = None
            filtered_pairs = []
            for k, v in pairs:
                if k == "__vercel_path" and vercel_path is None:
                    vercel_path = v
                else:
                    filtered_pairs.append((k, v))

            headers_map = {
                k.decode("latin-1").lower(): v.decode("latin-1")
                for k, v in scope.get("headers", [])
            }
            current_path = scope.get("path", "")
            if vercel_path is not None:
                normalized = "/api/" + vercel_path.lstrip("/")
                scope = dict(scope)
                scope["path"] = normalized
                scope["raw_path"] = normalized.encode("utf-8")
                scope["query_string"] = urlencode(filtered_pairs).encode("latin-1")
            elif current_path in ("/api", "/api/", "/api/index", "/api/index.py", "/index", "/index.py", ""):
                original_url = (
                    headers_map.get("x-vercel-original-url")
                    or headers_map.get("x-invoke-path")
                    or ""
                )
                orig_path = original_url.split("?", 1)[0]
                if orig_path.startswith("/api/") and orig_path not in ("/api/index", "/api/index.py"):
                    fixed = orig_path
                else:
                    fixed = "/api/health"
                scope = dict(scope)
                scope["path"] = fixed
                scope["raw_path"] = fixed.encode("utf-8")
            elif current_path and not current_path.startswith("/api/"):
                fixed = "/api/" + current_path.lstrip("/")
                scope = dict(scope)
                scope["path"] = fixed
                scope["raw_path"] = fixed.encode("utf-8")

        await self.asgi_app(scope, receive, send)


app = VercelPathFixASGI(fastapi_app)
