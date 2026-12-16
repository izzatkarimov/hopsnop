import uuid
from datetime import datetime, timezone
from typing import Annotated, Literal

from pydantic import BaseModel, Field, PlainSerializer, SecretStr, WithJsonSchema

from app.core.security import PASSWORD_MAX_LENGTH
from app.schemas.auth import TwoFactorCode

EXPORT_VERSION = 2

AVATAR_FILE = "images/avatar.webp"


def story_media_file(story_id: uuid.UUID) -> str:
    return f"images/stories/{story_id}.webp"


def _in_utc(value: datetime) -> str:
    return (
        value.astimezone(timezone.utc)
        .isoformat(timespec="microseconds")
        .replace("+00:00", "Z")
    )


Timestamp = Annotated[
    datetime,
    PlainSerializer(_in_utc, return_type=str, when_used="json"),
    WithJsonSchema({"type": "string", "format": "date-time"}, mode="serialization"),
]


class ExportRequest(BaseModel):
    password: Annotated[SecretStr, Field(min_length=1, max_length=PASSWORD_MAX_LENGTH)]
    code: TwoFactorCode | None = None


class ExportedAccount(BaseModel):
    id: uuid.UUID
    username: str
    email: str
    display_name: str
    bio: str | None
    avatar_file: str | None
    is_active: bool
    email_verified_at: Timestamp | None
    created_at: Timestamp
    updated_at: Timestamp


class ExportedSession(BaseModel):
    """Without the session id or token, which could address or use a session."""

    created_at: Timestamp
    last_used_at: Timestamp
    expires_at: Timestamp
    revoked_at: Timestamp | None
    is_current: bool


class ExportedLinkRequest(BaseModel):
    requested_at: Timestamp
    expires_at: Timestamp
    used_at: Timestamp | None


class ExportedTwoFactor(BaseModel):
    enabled: bool
    enabled_at: Timestamp | None


class ExportedAccountRequests(BaseModel):
    email_verifications: list[ExportedLinkRequest]
    password_resets: list[ExportedLinkRequest]


class ExportedPost(BaseModel):
    id: uuid.UUID
    content: str
    parent_post_id: uuid.UUID | None
    created_at: Timestamp
    updated_at: Timestamp


class ExportedInteraction(BaseModel):
    post_id: uuid.UUID
    created_at: Timestamp


class ExportedFollow(BaseModel):
    username: str
    created_at: Timestamp


class ExportedStory(BaseModel):
    id: uuid.UUID
    media_file: str | None
    media_width: int
    media_height: int
    media_type: str
    caption: str | None
    created_at: Timestamp
    expires_at: Timestamp
    view_count: int


class ExportedStoryView(BaseModel):
    story_id: uuid.UUID
    viewed_at: Timestamp


class AccountExport(BaseModel):
    export_version: Literal[2]
    generated_at: Timestamp
    account: ExportedAccount
    two_factor: ExportedTwoFactor
    sessions: list[ExportedSession]
    account_requests: ExportedAccountRequests
    posts: list[ExportedPost]
    likes: list[ExportedInteraction]
    reposts: list[ExportedInteraction]
    following: list[ExportedFollow]
    followers: list[ExportedFollow]
    stories: list[ExportedStory]
    story_views: list[ExportedStoryView]
