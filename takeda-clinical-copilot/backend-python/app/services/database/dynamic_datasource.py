import logging
from typing import Any

logger = logging.getLogger(__name__)


def _get_connection(db_type: str, host: str, port: int, database_name: str, username: str, password: str):
    dt = db_type.upper()
    if dt == "SQLSERVER":
        import pyodbc
        conn_str = (f"DRIVER={{ODBC Driver 18 for SQL Server}};"
                    f"SERVER={host},{port};DATABASE={database_name};"
                    f"UID={username};PWD={password};TrustServerCertificate=yes")
        return pyodbc.connect(conn_str)
    elif dt == "MYSQL":
        import pymysql
        return pymysql.connect(host=host, port=port, database=database_name,
                               user=username, password=password, charset="utf8mb4")
    elif dt in ("POSTGRESQL", "POSTGRES"):
        import psycopg2
        return psycopg2.connect(host=host, port=port, dbname=database_name,
                                user=username, password=password)
    else:
        raise ValueError(f"Unsupported DB type: {db_type}")


def test_connection(db_type: str, host: str, port: int, database_name: str,
                    username: str, password: str) -> bool:
    try:
        conn = _get_connection(db_type, host, port, database_name, username, password)
        conn.close()
        return True
    except Exception as e:
        logger.error("Connection test failed: %s", e)
        raise


def discover_schema(db_type: str, host: str, port: int, database_name: str,
                    username: str, password: str) -> dict[str, list[str]]:
    conn = _get_connection(db_type, host, port, database_name, username, password)
    try:
        cur = conn.cursor()
        dt = db_type.upper()
        if dt == "SQLSERVER":
            cur.execute("SELECT TABLE_NAME, COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS ORDER BY TABLE_NAME, ORDINAL_POSITION")
        elif dt == "MYSQL":
            cur.execute(f"SELECT TABLE_NAME, COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA='{database_name}' ORDER BY TABLE_NAME, ORDINAL_POSITION")
        else:
            cur.execute("SELECT table_name, column_name FROM information_schema.columns WHERE table_schema='public' ORDER BY table_name, ordinal_position")

        schema: dict[str, list[str]] = {}
        for table_name, col_name in cur.fetchall():
            schema.setdefault(table_name, []).append(col_name)
        return schema
    finally:
        conn.close()


def sample_rows(db_type: str, host: str, port: int, database_name: str,
                username: str, password: str, table_name: str, limit: int = 3) -> list[dict]:
    conn = _get_connection(db_type, host, port, database_name, username, password)
    try:
        cur = conn.cursor()
        dt = db_type.upper()
        if dt == "SQLSERVER":
            cur.execute(f"SELECT TOP {limit} * FROM [{table_name}]")
        else:
            cur.execute(f"SELECT * FROM {table_name} LIMIT {limit}")
        cols = [d[0] for d in cur.description]
        return [dict(zip(cols, row)) for row in cur.fetchall()]
    finally:
        conn.close()


def execute_query(db_type: str, host: str, port: int, database_name: str,
                  username: str, password: str, query: str, max_rows: int = 0) -> list[dict]:
    conn = _get_connection(db_type, host, port, database_name, username, password)
    try:
        cur = conn.cursor()
        cur.execute(query)
        cols = [d[0] for d in cur.description]
        rows = []
        for row in cur:
            rows.append(dict(zip(cols, [str(v) if v is not None else "" for v in row])))
            if max_rows and len(rows) >= max_rows:
                break
        return rows
    finally:
        conn.close()
