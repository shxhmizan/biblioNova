"""Bound streaming request bodies before multipart parsing can spool unbounded files."""

from starlette.exceptions import HTTPException
from starlette.responses import JSONResponse

from app.config import settings


class ReportBodyLimit:
    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http" or not scope["path"].startswith(
            ("/report-projects", "/account/photo", "/bibliohub", "/billing")
        ):
            return await self.app(scope, receive, send)
        limit = (
            settings.report_max_upload_bytes + 1024 * 1024
            if scope["path"].endswith(("/document", "/template"))
            else 256000
        )
        if scope["path"].startswith("/account/photo"):
            limit = 2 * 1024 * 1024
        headers = dict(scope.get("headers", []))
        try:
            declared = int(headers.get(b"content-length", b"0"))
        except ValueError:
            return await JSONResponse({"detail": "Invalid content length"}, 400)(
                scope, receive, send
            )
        if declared > limit:
            return await JSONResponse({"detail": "Request size limit exceeded"}, 413)(
                scope, receive, send
            )
        total = 0

        async def bounded_receive():
            nonlocal total
            message = await receive()
            total += len(message.get("body", b""))
            if total > limit:
                raise HTTPException(413, "Request size limit exceeded")
            return message

        return await self.app(scope, bounded_receive, send)
