from fastapi import APIRouter, Depends

from app.api.deps import DbSession, OptionalUser, Pagination, VerifiedUser, no_store
from app.schemas.post import PostPageResponse, PostResponse
from app.services import posts as posts_service

router = APIRouter(prefix="/feed", tags=["feed"], dependencies=[Depends(no_store)])


@router.get("", response_model=PostPageResponse)
def get_for_you_feed(
    viewer: OptionalUser,
    page: Pagination,
    db: DbSession,
) -> PostPageResponse:
    posts = posts_service.list_for_you_feed(
        db,
        viewer,
        limit=page.limit,
        after=page.after,
    )
    return PostPageResponse(
        items=[PostResponse.model_validate(post) for post in posts.items],
        next_cursor=posts.next_cursor,
    )


@router.get("/following", response_model=PostPageResponse)
def get_following_feed(
    viewer: VerifiedUser,
    page: Pagination,
    db: DbSession,
) -> PostPageResponse:
    posts = posts_service.list_following_feed(
        db,
        viewer,
        limit=page.limit,
        after=page.after,
    )
    return PostPageResponse(
        items=[PostResponse.model_validate(post) for post in posts.items],
        next_cursor=posts.next_cursor,
    )
