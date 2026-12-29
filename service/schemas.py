"""Pydantic request models. Validation lives at the trust boundary (HTTP)."""
from typing import Literal
from urllib.parse import urlsplit

from pydantic import BaseModel, Field, field_validator, model_validator

from . import config


def _check_source(v: str) -> str:
    if v not in config.SOURCE_SET:
        raise ValueError(f"source must be one of {', '.join(config.SOURCES)}")
    return v


def _check_http_url(v: str) -> str:
    v = v.strip()
    if len(v) > 4096:
        raise ValueError("url is too long")
    try:
        parts = urlsplit(v)
    except ValueError as exc:
        raise ValueError("invalid URL") from exc
    if parts.scheme.lower() not in ("http", "https") or not parts.netloc:
        raise ValueError("URL must be an absolute http:// or https:// URL")
    if any(ch.isspace() for ch in v):
        raise ValueError("URL must not contain whitespace")
    return v


class UrlScoreRequest(BaseModel):
    url: str
    source: str = "api"

    @field_validator("url")
    @classmethod
    def _url(cls, v: str) -> str:
        return _check_http_url(v)

    @field_validator("source")
    @classmethod
    def _source(cls, v: str) -> str:
        return _check_source(v)


class EmailScoreRequest(BaseModel):
    text: str = Field(max_length=200_000)
    subject: str | None = Field(default=None, max_length=1_000)
    sender: str | None = Field(default=None, max_length=500)
    source: str = "api"

    @field_validator("text")
    @classmethod
    def _text(cls, v: str) -> str:
        if not v.strip():
            raise ValueError("text must not be empty")
        return v

    @field_validator("source")
    @classmethod
    def _source(cls, v: str) -> str:
        return _check_source(v)


class ReviewRequest(BaseModel):
    decision: Literal["confirm_phishing", "release_safe"]
    note: str | None = Field(default=None, max_length=2_000)


class FeedbackCreate(BaseModel):
    event_id: int | None = None
    url: str | None = Field(default=None, max_length=4_096)
    verdict: Literal["report_phishing", "not_phishing"]
    note: str | None = Field(default=None, max_length=2_000)
    source: str = "api"

    @field_validator("url")
    @classmethod
    def _url(cls, v: str | None) -> str | None:
        if v is None:
            return None
        v = v.strip()
        if not v:
            return None
        if len(v) > 4_096:
            raise ValueError("url is too long")
        return v

    @field_validator("source")
    @classmethod
    def _source(cls, v: str) -> str:
        v = (v or "api").strip()[:40]
        return v or "api"

    @model_validator(mode="after")
    def _need_target(self):
        if self.event_id is None and not self.url:
            raise ValueError("either event_id or url is required")
        return self


class FeedbackPatch(BaseModel):
    decision: Literal["verify_phishing", "verify_safe", "reject"]


class SettingsUpdate(BaseModel):
    mode: Literal["monitor", "warn", "quarantine"] | None = None
    threshold: float | None = Field(default=None, ge=0.01, le=0.99)
    quarantine_threshold: float | None = Field(default=None, ge=0.01, le=0.99)


class PurgeRequest(BaseModel):
    scope: Literal["events", "feedback", "all"]
