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

    # CORS Configuration
    cors_origins: List[str] = ["http://localhost:5173", "http://localhost:3000"]
    
    class Config:
        env_file = ".env"
        case_sensitive = False

settings = Settings()
