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

            current_path = scope.get("path", "")
            if vercel_path is not None:
                normalized = "/api/" + vercel_path.lstrip("/")
                scope = dict(scope)
                scope["path"] = normalized
                scope["raw_path"] = normalized.encode("utf-8")
                scope["query_string"] = urlencode(filtered_pairs).encode("latin-1")
            elif current_path and not current_path.startswith("/api/"):
                if current_path in ("/index", "/index.py"):
                    scope = dict(scope)
                    scope["path"] = "/api/health"
                elif current_path != "/api":
                    fixed = "/api/" + current_path.lstrip("/")
                    scope = dict(scope)
                    scope["path"] = fixed
                    scope["raw_path"] = fixed.encode("utf-8")

        await self.asgi_app(scope, receive, send)


app = VercelPathFixASGI(fastapi_app)
