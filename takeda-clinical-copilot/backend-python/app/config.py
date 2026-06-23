from pydantic_settings import BaseSettings
from pydantic import Field


class Settings(BaseSettings):
    # Database
    db_username: str = Field("postgres", alias="DB_USERNAME")
    db_password: str = Field("postgres", alias="DB_PASSWORD")
    db_host: str = Field("postgres", alias="DB_HOST")
    db_port: int = Field(5432, alias="DB_PORT")
    db_name: str = Field("takeda_copilot", alias="DB_NAME")

    @property
    def database_url(self) -> str:
        return f"postgresql+asyncpg://{self.db_username}:{self.db_password}@{self.db_host}:{self.db_port}/{self.db_name}"

    @property
    def database_url_sync(self) -> str:
        return f"postgresql://{self.db_username}:{self.db_password}@{self.db_host}:{self.db_port}/{self.db_name}"

    # OpenAI / LLM (chat)
    openai_api_key: str = Field("ollama", alias="OPENAI_API_KEY")
    openai_base_url: str = Field("http://ollama:11434/v1", alias="OPENAI_BASE_URL")
    openai_model_chat: str = Field("llama3.2", alias="OPENAI_MODEL_CHAT")

    # Embedding (separate endpoint — Groq has no embeddings, use Ollama)
    embedding_api_key: str = Field("ollama", alias="EMBEDDING_API_KEY")
    embedding_base_url: str = Field("http://ollama:11434/v1", alias="EMBEDDING_BASE_URL")
    openai_model_embedding: str = Field("bge-m3", alias="OPENAI_EMBEDDING_MODEL")
    openai_embedding_dimensions: int = Field(1024, alias="OPENAI_EMBEDDING_DIMENSIONS")
    openai_chat_max_tokens: int = Field(-1, alias="OPENAI_CHAT_MAX_TOKENS")
    openai_temperature: float = Field(0.1, alias="OPENAI_TEMPERATURE")
    enable_thinking: bool = Field(False, alias="ENABLE_THINKING")

    # RAG
    rag_top_k: int = Field(5, alias="RAG_RETRIEVAL_TOP_K")
    rag_similarity_threshold: float = Field(0.70, alias="RAG_RETRIEVAL_SIMILARITY_THRESHOLD")
    rag_chunk_target_tokens: int = Field(600, alias="RAG_CHUNK_TARGET_TOKENS")
    rag_chunk_max_tokens: int = Field(800, alias="RAG_CHUNK_MAX_TOKENS")
    rag_chunk_overlap_tokens: int = Field(50, alias="RAG_CHUNK_OVERLAP_TOKENS")

    # Storage
    storage_type: str = Field("local", alias="STORAGE_TYPE")
    local_upload_dir: str = Field("/app/uploads", alias="LOCAL_UPLOAD_DIR")
    minio_endpoint: str = Field("http://minio:9000", alias="MINIO_ENDPOINT")
    minio_access_key: str = Field("minioadmin", alias="MINIO_ACCESS_KEY")
    minio_secret_key: str = Field("minioadmin", alias="MINIO_SECRET_KEY")
    minio_bucket: str = Field("clinical-documents", alias="MINIO_BUCKET")

    model_config = {"populate_by_name": True, "env_file": ".env"}


settings = Settings()
