import uuid
from datetime import datetime
from typing import Annotated

from pydantic import (
    AfterValidator,
    BaseModel,
    ConfigDict,
    Field,
    StringConstraints,
)

# Matches the stories.caption column.
CAPTION_MAX_LENGTH = 150


def _reject_nul(value: str) -> str:
    # PostgreSQL text can't store NUL.
    if "\x00" in value:
        raise ValueError("Must not contain null characters.")
    return value


def _empty_to_none(value: str | None) -> str | None:
    return value or None


Caption = Annotated[
    Annotated[
        str,
        StringConstraints(strip_whitespace=True, max_length=CAPTION_MAX_LENGTH),
        AfterValidator(_reject_nul),
    ]
    | None,
    AfterValidator(_empty_to_none),
]


class StoryAuthorResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    username: str
    display_name: str
    avatar_url: str | None


class StoryResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    author: StoryAuthorResponse
    media_url: str
    media_width: int
    media_height: int
    media_type: str
    caption: str | None
    created_at: datetime
    expires_at: datetime
    viewed_by_me: bool
    view_count: int | None


class StoryViewResponse(BaseModel):
    viewed: bool


class StoryPageResponse(BaseModel):
    items: list[StoryResponse]
    next_cursor: str | None = Field(
        description=(
            "Pass as `cursor` to get the next page. null when there are no "
            "more stories."
        ),
    )
