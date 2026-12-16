import uuid


def avatar_url(username: str, avatar_id: uuid.UUID) -> str:
    return f"/users/{username}/avatar/{avatar_id}"


def story_media_url(story_id: uuid.UUID) -> str:
    return f"/stories/{story_id}/media"
