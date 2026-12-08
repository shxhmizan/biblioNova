from typing import Literal

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    # Managed Postgres providers (e.g. Render) hand out plain postgres:// or
    # postgresql:// connection strings — SQLAlchemy needs the driver named
    # explicitly (+psycopg) or it defaults to psycopg2, which isn't installed
    # (only psycopg[binary] v3 is a dependency here).
    database_url_raw: str = Field(
        "postgresql+psycopg://biblioagent:biblioagent@localhost:5432/biblioagent",
        alias="DATABASE_URL",
    )
    openrouter_api_key: str = ""
    openrouter_base_url: str = "https://openrouter.ai/api/v1"
    openrouter_model: str = "openai/gpt-4o-mini"
    # One model controls both analysis routing and report action selection.
    orchestrator_model: str = "anthropic/claude-haiku-5.5"
    # Content-generation roles remain independently configurable.
    report_writer_model: str = "qwen/qwen3-235b-a22b-2507"
    report_literature_model: str = "qwen/qwen3-235b-a22b-2507"
    report_review_model: str = "qwen/qwen3-235b-a22b-2507"
    report_image_model: str = "openai/gpt-image-2.6-sunburst"
    report_task_concurrency: int = Field(2, ge=1, le=2)
    report_max_concurrency: int = Field(2, ge=1, le=16)
    report_user_concurrency: int = Field(1, ge=1, le=4)
    report_max_input_tokens: int = Field(12000, ge=1000, le=64000)
    report_max_output_tokens: int = Field(2500, ge=256, le=10000)
    report_plan_max_output_tokens: int = Field(6000, ge=1000, le=10000)
    report_max_cost_usd: float = Field(0.20, gt=0, le=100)
    report_spending_limit_enabled: bool = True
    report_storage_dir: str = "var/report-storage"
    report_provider_order: str = ""
    report_provider_sort: Literal["latency", "price", "throughput"] = "latency"
    report_coordinator_provider_sort: Literal["latency", "price", "throughput"] | None = None
    report_writer_provider_sort: Literal["latency", "price", "throughput"] | None = None
    report_literature_provider_sort: Literal["latency", "price", "throughput"] | None = None
    report_review_provider_sort: Literal["latency", "price", "throughput"] | None = None
    report_max_upload_bytes: int = Field(15000000, ge=1024, le=50000000)
    report_max_pdf_pages: int = Field(100, ge=1, le=300)
    # Optional administrator price ceilings in dollars per million tokens.
    report_input_price_per_million: float | None = Field(None, ge=0)
    report_output_price_per_million: float | None = Field(None, ge=0)
    supabase_url: str = ""
    supabase_publishable_key: str = ""
    stripe_secret_key: str = ""
    stripe_webhook_secret: str = ""
    stripe_researcher_price_id: str = ""
    stripe_lab_price_id: str = ""
    billing_app_url: str = "http://localhost:3000"
    # Optional: OpenAlex's "polite pool" gives higher rate limits to requests
    # that identify a contact. Omitted from requests entirely when unset.
    openalex_mailto: str = ""
    # Plain comma-separated string, not list[str] — pydantic-settings requires
    # JSON to populate a list field from an env var, which is awkward to set
    # in a host's dashboard (e.g. Render). "http://a.com,http://b.com" is not.
    cors_allow_origins_raw: str = Field("http://localhost:3000", alias="CORS_ALLOW_ORIGINS")

    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    @property
    def report_coordinator_model(self) -> str:
        """Compatibility accessor; both coordinators use ORCHESTRATOR_MODEL."""
        return self.orchestrator_model

    @property
    def cors_allow_origins(self) -> list[str]:
        origins = self.cors_allow_origins_raw.split(",")
        return [origin.strip() for origin in origins if origin.strip()]

    @property
    def database_url(self) -> str:
        url = self.database_url_raw
        for bare_scheme in ("postgresql://", "postgres://"):
            if url.startswith(bare_scheme):
                return "postgresql+psycopg://" + url[len(bare_scheme) :]
        return url


settings = Settings()
