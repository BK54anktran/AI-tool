import io
import os
import uuid
import logging
from app.config import settings

logger = logging.getLogger(__name__)


def store(content: bytes, filename: str) -> str:
    if settings.storage_type == "minio":
        return _store_minio(content, filename)
    return _store_local(content, filename)


def retrieve(path: str) -> bytes:
    if settings.storage_type == "minio":
        return _retrieve_minio(path)
    return _retrieve_local(path)


def delete(path: str) -> None:
    if settings.storage_type == "minio":
        _delete_minio(path)
    else:
        _delete_local(path)


def _store_local(content: bytes, filename: str) -> str:
    upload_dir = settings.local_upload_dir
    os.makedirs(upload_dir, exist_ok=True)
    ext = os.path.splitext(filename)[1]
    stored_name = f"{uuid.uuid4()}{ext}"
    path = os.path.join(upload_dir, stored_name)
    with open(path, "wb") as f:
        f.write(content)
    return path


def _retrieve_local(path: str) -> bytes:
    with open(path, "rb") as f:
        return f.read()


def _delete_local(path: str) -> None:
    try:
        os.remove(path)
    except FileNotFoundError:
        pass


def _store_minio(content: bytes, filename: str) -> str:
    from minio import Minio
    from minio.error import S3Error
    client = _minio_client()
    bucket = settings.minio_bucket
    try:
        if not client.bucket_exists(bucket):
            client.make_bucket(bucket)
    except S3Error:
        pass
    ext = os.path.splitext(filename)[1]
    object_name = f"{uuid.uuid4()}{ext}"
    client.put_object(bucket, object_name, io.BytesIO(content), len(content))
    return object_name


def _retrieve_minio(path: str) -> bytes:
    client = _minio_client()
    resp = client.get_object(settings.minio_bucket, path)
    return resp.read()


def _delete_minio(path: str) -> None:
    client = _minio_client()
    client.remove_object(settings.minio_bucket, path)


def _minio_client():
    from minio import Minio
    endpoint = settings.minio_endpoint.replace("http://", "").replace("https://", "")
    secure = settings.minio_endpoint.startswith("https://")
    return Minio(endpoint, access_key=settings.minio_access_key,
                 secret_key=settings.minio_secret_key, secure=secure)
