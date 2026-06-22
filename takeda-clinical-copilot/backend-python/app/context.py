from contextvars import ContextVar

_company_id: ContextVar[int] = ContextVar("company_id", default=1)


def set_company_id(cid: int) -> None:
    _company_id.set(cid)


def get_company_id() -> int:
    return _company_id.get()
