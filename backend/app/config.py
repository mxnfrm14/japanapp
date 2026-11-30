from pydantic_settings import BaseSettings
from typing import List

class Settings(BaseSettings):
    """Application settings loaded from environment variables."""
    
    # Supabase Configuration
    supabase_url: str
    supabase_key: str
    supabase_service_key: str
    
    # Database Configuration
    database_url: str
    
    # Ollama Configuration
    ollama_base_url: str = "http://localhost:11434"
    ollama_model: str = "mistral"

    mistral_api_key: str = ""
    
    # FastAPI Configuration
    environment: str = "development"
    debug: bool = False
    jwt_secret: str
    
    # Public URL of the frontend, without trailing slash (used for e-mail redirect_to links)
    frontend_url: str = "http://localhost:5173"

    # OAuth (see 2026-11-30-oauth-google-backend-contract.md): comma-separated, exact-match allowlist
    # of `redirect_to` URLs the frontend may ask Supabase to return to.
    oauth_redirect_allowlist: str = (
        "http://localhost:5173/auth/callback,https://sachi.maxence-fromentin.fr/auth/callback"
    )

    # Rate limiting (see 2026-11-30-rate-limit-backend-contract.md)
    rate_limit_enabled: bool = True
    # memory:// is only correct with ONE worker; use redis://... (needs the `redis` package) otherwise
    rate_limit_storage_uri: str = "memory://"
    rate_limit_default: str = "120/minute"

    # CORS Configuration
    cors_origins: List[str] = ["http://localhost:5173", "http://localhost:3000"]
    
    @property
    def oauth_redirect_urls(self) -> List[str]:
        return [url.strip() for url in self.oauth_redirect_allowlist.split(",") if url.strip()]

    class Config:
        env_file = ".env"
        case_sensitive = False

settings = Settings()
