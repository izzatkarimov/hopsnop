import uuid
from collections.abc import Collection
from datetime import datetime

from sqlalchemy import ColumnElement, Uuid, any_, delete, exists, func, literal
from sqlalchemy import select, update
from sqlalchemy.dialects.postgresql import ARRAY
from sqlalchemy.orm import InstrumentedAttribute, Session, aliased

from app.models import Like, Post, Repost, Story, User

# Lock order: account, this, posts/stories, email, tokens/2FA, sessions.
ERASURE_LOCK_KEY = 0x686F70736E6F70


def lock_erasure(db: Session) -> None:
    db.execute(select(func.pg_advisory_xact_lock(ERASURE_LOCK_KEY)))


def _one_of(
    column: InstrumentedAttribute[uuid.UUID] | InstrumentedAttribute[uuid.UUID | None],
    ids: Collection[uuid.UUID],
) -> ColumnElement[bool]:
    """One array parameter, as listed ids would hit the 65,535 parameter limit."""
    return column == any_(literal(list(ids), ARRAY(Uuid)))


# Session objects aren't synced here, so the caller's commit must expire them.
_IN_BULK = {"synchronize_session": False}


def erase_posts(db: Session, post_ids: Collection[uuid.UUID], now: datetime) -> None:
    """The caller holds the erasure lock and the posts FOR UPDATE."""
    post_ids = list(post_ids)
    if not post_ids:
        return
    # Removed explicitly, because a tombstone keeps its row but must not keep these.
    for kind in (Like, Repost):
        db.execute(
            delete(kind).where(_one_of(kind.post_id, post_ids)),
            execution_options=_IN_BULK,
        )
    db.execute(
        update(Post)
        .where(_one_of(Post.id, post_ids), Post.deleted_at.is_(None))
        .values(author_id=None, content=None, deleted_at=now),
        execution_options=_IN_BULK,
    )
    prune_tombstones(db, post_ids)


def prune_tombstones(db: Session, candidate_ids: Collection[uuid.UUID]) -> int:
    reply = aliased(Post)
    candidates = set(candidate_ids)
    removed = 0
    while candidates:
        tombstones = db.scalars(
            select(Post.id)
            .where(_one_of(Post.id, candidates), Post.deleted_at.is_not(None))
            .order_by(Post.id)
            .with_for_update()
        ).all()
        if not tombstones:
            break
        # Own statement after the locks, so it sees replies committed while waiting.
        answered_posts = db.scalars(
            delete(Post)
            .where(
                _one_of(Post.id, tombstones),
                ~exists().where(reply.parent_post_id == Post.id),
            )
            .returning(Post.parent_post_id),
            execution_options=_IN_BULK,
        ).all()
        removed += len(answered_posts)
        candidates = {post_id for post_id in answered_posts if post_id is not None}
    return removed


def erase_account(db: Session, user_id: uuid.UUID, now: datetime) -> list[uuid.UUID]:
    """The caller holds the row FOR UPDATE and deletes these pictures after commit."""
    lock_erasure(db)
    post_ids = db.scalars(
        select(Post.id)
        .where(Post.author_id == user_id)
        .order_by(Post.id)
        .with_for_update()
    ).all()
    erase_posts(db, post_ids, now)
    pictures = db.scalars(
        delete(Story).where(Story.author_id == user_id).returning(Story.media_id),
        execution_options=_IN_BULK,
    ).all()
    avatar_ids = db.scalars(
        delete(User).where(User.id == user_id).returning(User.avatar_id),
        execution_options=_IN_BULK,
    ).all()
    return [*pictures, *(avatar_id for avatar_id in avatar_ids if avatar_id)]
