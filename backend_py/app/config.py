from pydantic_settings import BaseSettings
from functools import lru_cache


class Settings(BaseSettings):
    # Database
    database_url: str

    # JWT
    jwt_secret: str
    jwt_algorithm: str = "HS256"
    jwt_expires_minutes: int = 60 * 24 * 7  # 7 days

    # Encryption (32-char key for AES-256)
    encryption_key: str

    # Redis
    redis_url: str = "redis://localhost:6379/0"

    # CORS
    frontend_url: str = "http://localhost:5173"

    # ML service
    ml_service_url: str = "http://localhost:8001"

    # Google OAuth
    google_client_id: str = ""
    google_client_secret: str = ""
    google_redirect_uri: str = "http://localhost:8000/api/v1/oauth/google/callback"

    # SMTP
    smtp_host: str = ""
    smtp_port: int = 587
    smtp_user: str = ""
    smtp_pass: str = ""
    smtp_from: str = ""

    # Internal key (API <-> Worker)
    internal_key: str

    # API URL (for worker -> API SSE broadcast)
    api_url: str = "http://localhost:8000"

    class Config:
        # Do NOT read .env file — it contains accented characters that break psycopg2
        env_file = None
        case_sensitive = False


@lru_cache()
def get_settings() -> Settings:
    return Settings()
