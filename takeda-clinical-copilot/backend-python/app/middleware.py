from starlette.middleware.base import BaseHTTPMiddleware
from starlette.requests import Request
from app.context import set_company_id


class CompanyContextMiddleware(BaseHTTPMiddleware):
    async def dispatch(self, request: Request, call_next):
        raw = request.headers.get("X-Company-Id", "1")
        try:
            set_company_id(int(raw))
        except ValueError:
            set_company_id(1)
        return await call_next(request)
