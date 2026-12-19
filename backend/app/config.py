from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Runtime settings, read from environment variables prefixed CASEFILE_."""

    model_config = SettingsConfigDict(env_prefix="CASEFILE_", env_file=".env", extra="ignore")

    database_url: str = "sqlite:///./casefile.db"
    cors_origins: list[str] = ["http://localhost:5173"]
    seed_demo_data: bool = True

    # Evidence file uploads: stored content-addressed by SHA-256, never overwritten.
    evidence_dir: str = "./evidence_store"
    max_upload_mb: int = 25

    # Stakeholder updates: names allowed to publish without approvals (with a reason).
    # Empty means only the incident commander may bypass.
    update_bypass_actors: list[str] = []

    # AI summary drafts. With no API key, a deterministic extractive summary is used and
    # no incident data leaves the server.
    anthropic_api_key: str | None = None
    ai_model: str = "claude-sonnet-5-5"
    ai_timeout_seconds: float = 30.0

    # Outbound webhooks.
    webhook_timeout_seconds: float = 5.0
    webhook_max_attempts: int = 3
    webhook_retention_days: int = 30
    # Block webhook URLs that resolve to private, loopback or link-local addresses.
    webhook_allow_private_targets: bool = False


settings = Settings()
