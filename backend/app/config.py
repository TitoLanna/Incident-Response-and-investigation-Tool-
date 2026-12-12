from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Runtime settings, read from environment variables prefixed CASEFILE_."""

    model_config = SettingsConfigDict(env_prefix="CASEFILE_", env_file=".env", extra="ignore")

    database_url: str = "sqlite:///./casefile.db"
    cors_origins: list[str] = ["http://localhost:5173"]
    seed_demo_data: bool = True


settings = Settings()
