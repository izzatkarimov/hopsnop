import base64
from dataclasses import dataclass

import pytest
from fastapi.testclient import TestClient
from httpx import Response
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core import two_factor as codes
from app.core.config import settings
from app.core.security import verify_password
from app.models import RateLimit, RecoveryCode, User, UserSession
from app.services import auth as auth_service
from app.services import rate_limit
from helpers import PASSWORD, log_in

ALICE = "alice@example.com"
# TestClient's own address, which the per-IP counter is keyed by.
ADDRESS = "testclient"
NEW_PASSWORD = "an entirely different passphrase"
NOT_A_CODE = "000000"
WRONG_CODE = {"detail": "Invalid code."}
CODE_REQUIRED = {"detail": "Two-factor code required."}
WRONG_PASSWORD = {"detail": "Current password is incorrect."}
ACTIONS = ["export", "change", "delete"]
DONE = {"export": 200, "change": 200, "delete": 204}


@pytest.fixture
def now(clock, monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setattr(auth_service, "_now", clock)
    return clock


@dataclass
class Enrolled:
    secret: bytes
    recovery_codes: list[str]


def turn_on(client: TestClient, clock) -> Enrolled:
    started = client.post("/auth/two-factor/start", json={"password": PASSWORD})
    text = started.json()["secret"]
    secret = base64.b32decode(text + "=" * (-len(text) % 8))
    confirmed = client.post(
        "/auth/two-factor/confirm",
        json={"password": PASSWORD, "code": app_code(secret, clock)},
    )
    assert confirmed.status_code == 200, confirmed.text
    # On to a step whose code hasn't been used.
    clock.advance(seconds=codes.STEP_SECONDS)
    return Enrolled(secret, confirmed.json()["recovery_codes"])


def app_code(secret: bytes, clock) -> str:
    return codes.hotp(secret, codes.step_at(clock.now))


def act(
    client: TestClient,
    action: str,
    *,
    password: str = PASSWORD,
    code: str | None = None,
    new_password: str = NEW_PASSWORD,
) -> Response:
    with_code = {} if code is None else {"code": code}
    if action == "export":
        return client.post(
            "/users/me/export", json={"password": password} | with_code
        )
    if action == "change":
        body = {"current_password": password, "new_password": new_password}
        return client.post("/auth/change-password", json=body | with_code)
    return client.post("/auth/delete-account", json={"password": password} | with_code)


def counted(session: Session, scope: str, subject: object) -> int:
    return (
        session.scalar(
            select(RateLimit.count).where(
                RateLimit.key_hash == rate_limit.key_hash(scope, str(subject))
            )
        )
        or 0
    )


def attempts(session: Session, alice: User) -> dict[str, int]:
    return {
        "password": counted(session, "password-confirmation:account", alice.id),
        "code": counted(session, "two-factor:account", alice.id),
        "code from this address": counted(session, "two-factor:address", ADDRESS),
    }


NO_ATTEMPTS = {"password": 0, "code": 0, "code from this address": 0}


def recovery_codes_left(session: Session) -> int:
    return session.scalar(select(func.count()).select_from(RecoveryCode))


def took_effect(session: Session, alice_id: object, action: str, answer: Response) -> bool:
    session.expire_all()
    alice = session.get(User, alice_id)
    if action == "export":
        return answer.headers.get("content-type") == "application/zip"
    if action == "change":
        return alice is not None and verify_password(NEW_PASSWORD, alice.password_hash)
    return alice is None


def alive_sessions(session: Session) -> int:
    return session.scalar(
        select(func.count())
        .select_from(UserSession)
        .where(UserSession.revoked_at.is_(None))
    )


# Two-factor login off: as before


@pytest.mark.parametrize("action", ACTIONS)
def test_with_it_off_the_password_alone_is_enough_as_before(
    alice_client: TestClient, session: Session, alice_account: User, action: str
) -> None:
    alice_id = alice_account.id

    answer = act(alice_client, action)

    assert answer.status_code == DONE[action], answer.text
    assert took_effect(session, alice_id, action, answer)


@pytest.mark.parametrize("action", ACTIONS)
def test_with_it_off_a_code_sent_along_is_ignored(
    alice_client: TestClient, session: Session, alice_account: User, action: str
) -> None:
    alice_id = alice_account.id

    answer = act(alice_client, action, code=NOT_A_CODE)

    assert answer.status_code == DONE[action], answer.text
    assert took_effect(session, alice_id, action, answer)


@pytest.mark.parametrize("action", ACTIONS)
def test_with_it_off_a_full_code_counter_blocks_nothing(
    alice_client: TestClient,
    session: Session,
    alice_account: User,
    action: str,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(settings, "two_factor_failures_per_ip", 1)
    rate_limit.count(session, rate_limit.Limit("two-factor:address", ADDRESS, 1))

    answer = act(alice_client, action)

    assert answer.status_code == DONE[action], answer.text


# Two-factor login on: the right code


@pytest.mark.parametrize("action", ACTIONS)
def test_with_it_on_a_code_from_the_app_lets_the_action_through(
    alice_client: TestClient, session: Session, alice_account: User, now, action: str
) -> None:
    enrolled = turn_on(alice_client, now)
    alice_id = alice_account.id

    answer = act(alice_client, action, code=app_code(enrolled.secret, now))

    assert answer.status_code == DONE[action], answer.text
    assert took_effect(session, alice_id, action, answer)
    if action != "delete":
        assert attempts(session, alice_account) == NO_ATTEMPTS


@pytest.mark.parametrize("action", ["export", "change"])
def test_a_code_from_the_app_that_did_an_action_cannot_then_log_in(
    alice_client: TestClient, make_client, session: Session, alice_account: User, now, action: str
) -> None:
    enrolled = turn_on(alice_client, now)
    code = app_code(enrolled.secret, now)
    assert act(alice_client, action, code=code).status_code == 200
    other = make_client()
    password = NEW_PASSWORD if action == "change" else PASSWORD
    challenge = log_in(other, "alice", password).json()["challenge"]

    answer = other.post(
        "/auth/login/two-factor", json={"challenge": challenge, "code": code}
    )

    assert answer.json() == WRONG_CODE


@pytest.mark.parametrize("action", ACTIONS)
def test_with_it_on_a_recovery_code_lets_the_action_through_and_is_used_up(
    alice_client: TestClient, session: Session, alice_account: User, now, action: str
) -> None:
    enrolled = turn_on(alice_client, now)
    alice_id = alice_account.id
    recovery = enrolled.recovery_codes[0]

    answer = act(alice_client, action, code=recovery)

    assert answer.status_code == DONE[action], answer.text
    assert took_effect(session, alice_id, action, answer)
    if action == "delete":
        assert recovery_codes_left(session) == 0
        return
    assert recovery_codes_left(session) == codes.RECOVERY_CODE_COUNT - 1
    password = NEW_PASSWORD if action == "change" else PASSWORD
    again = act(
        alice_client, action, password=password, code=recovery, new_password=PASSWORD
    )
    assert again.json() == WRONG_CODE


# Two-factor login on: refused


@pytest.mark.parametrize("action", ACTIONS)
def test_with_it_on_no_code_is_refused_changes_nothing_and_counts_nothing(
    alice_client: TestClient, session: Session, alice_account: User, now, action: str
) -> None:
    turn_on(alice_client, now)
    alice_id = alice_account.id

    answer = act(alice_client, action)

    assert answer.status_code == 400
    assert answer.json() == CODE_REQUIRED
    assert not took_effect(session, alice_id, action, answer)
    assert attempts(session, alice_account) == NO_ATTEMPTS


@pytest.mark.parametrize("action", ACTIONS)
def test_with_it_on_a_wrong_code_is_refused_and_counted_as_a_code_only(
    alice_client: TestClient, session: Session, alice_account: User, now, action: str
) -> None:
    turn_on(alice_client, now)
    alice_id = alice_account.id

    answer = act(alice_client, action, code=NOT_A_CODE)

    assert answer.status_code == 400
    assert answer.json() == WRONG_CODE
    assert not took_effect(session, alice_id, action, answer)
    assert attempts(session, alice_account) == {
        "password": 0,
        "code": 1,
        "code from this address": 1,
    }
    assert recovery_codes_left(session) == codes.RECOVERY_CODE_COUNT


@pytest.mark.parametrize("action", ACTIONS)
def test_with_it_on_a_code_already_used_to_log_in_is_refused(
    alice_client: TestClient, make_client, session: Session, alice_account: User, now, action: str
) -> None:
    enrolled = turn_on(alice_client, now)
    alice_id = alice_account.id
    code = app_code(enrolled.secret, now)
    other = make_client()
    challenge = log_in(other, "alice").json()["challenge"]
    assert other.post(
        "/auth/login/two-factor", json={"challenge": challenge, "code": code}
    ).status_code == 200

    answer = act(alice_client, action, code=code)

    assert answer.json() == WRONG_CODE
    assert not took_effect(session, alice_id, action, answer)


@pytest.mark.parametrize("action", ACTIONS)
def test_a_wrong_password_with_a_right_code_is_a_wrong_password_and_spends_no_code(
    alice_client: TestClient, session: Session, alice_account: User, now, action: str
) -> None:
    enrolled = turn_on(alice_client, now)
    alice_id = alice_account.id
    code = app_code(enrolled.secret, now)

    wrong = act(alice_client, action, password="not my password at all", code=code)

    assert wrong.status_code == 400
    assert wrong.json() == WRONG_PASSWORD
    assert attempts(session, alice_account) == {
        "password": 1,
        "code": 0,
        "code from this address": 0,
    }
    right = act(alice_client, action, code=code)
    assert right.status_code == DONE[action], right.text
    assert took_effect(session, alice_id, action, right)


@pytest.mark.parametrize("action", ACTIONS)
def test_wrong_codes_are_limited_and_tell_the_owner_once(
    alice_client: TestClient,
    session: Session,
    alice_account: User,
    outbox,
    now,
    action: str,
) -> None:
    enrolled = turn_on(alice_client, now)
    alice_id = alice_account.id
    allowed = settings.two_factor_failures_per_account

    answers = [
        act(alice_client, action, code=NOT_A_CODE).status_code for _ in range(allowed)
    ]
    refused = act(alice_client, action, code=app_code(enrolled.secret, now))

    assert answers == [400] * allowed
    assert refused.status_code == 429
    assert refused.headers["retry-after"].isdigit()
    assert not took_effect(session, alice_id, action, refused)
    assert outbox.two_factor_failures == [ALICE]
    # Wrong codes, not wrong passwords.
    assert attempts(session, alice_account)["password"] == 0


# What it tells the owner, and what it leaves alone


@pytest.mark.parametrize(("action", "told"), [("export", [ALICE]), ("change", [ALICE]), ("delete", [])])
def test_a_recovery_code_tells_the_owner_unless_the_account_is_gone(
    alice_client: TestClient,
    session: Session,
    alice_account: User,
    outbox,
    now,
    action: str,
    told: list[str],
) -> None:
    enrolled = turn_on(alice_client, now)

    answer = act(alice_client, action, code=enrolled.recovery_codes[0])

    assert answer.status_code == DONE[action]
    assert outbox.recovery_code_used == told


@pytest.mark.parametrize("action", ["export", "change"])
def test_a_code_from_the_app_tells_nobody(
    alice_client: TestClient, session: Session, alice_account: User, outbox, now, action: str
) -> None:
    enrolled = turn_on(alice_client, now)

    assert act(alice_client, action, code=app_code(enrolled.secret, now)).status_code == 200

    assert outbox.recovery_code_used == []


def test_an_export_with_a_code_leaves_every_session_as_it_was(
    alice_client: TestClient, make_client, session: Session, alice_account: User, now
) -> None:
    enrolled = turn_on(alice_client, now)
    other = make_client()
    challenge = log_in(other, "alice").json()["challenge"]
    other.post(
        "/auth/login/two-factor",
        json={"challenge": challenge, "code": enrolled.recovery_codes[0]},
    )
    now.advance(seconds=codes.STEP_SECONDS)
    before = alive_sessions(session)

    assert act(alice_client, "export", code=app_code(enrolled.secret, now)).status_code == 200

    assert alive_sessions(session) == before == 2
    assert other.get("/auth/me").status_code == 200


def test_a_password_change_with_a_code_ends_the_other_sessions_as_before(
    alice_client: TestClient, make_client, session: Session, alice_account: User, now
) -> None:
    enrolled = turn_on(alice_client, now)
    other = make_client()
    challenge = log_in(other, "alice").json()["challenge"]
    other.post(
        "/auth/login/two-factor",
        json={"challenge": challenge, "code": enrolled.recovery_codes[0]},
    )
    now.advance(seconds=codes.STEP_SECONDS)

    answer = act(alice_client, "change", code=app_code(enrolled.secret, now))

    assert answer.status_code == 200
    assert alive_sessions(session) == 1
    assert other.get("/auth/me").status_code == 401
    assert alice_client.get("/auth/me").status_code == 200


# A recovery code is spent only by an action that happens


@pytest.mark.parametrize(
    "new_password",
    ["short", "manchesterunited", "alicealicealice!", "alice@example.com"],
)
def test_a_refused_new_password_spends_no_recovery_code_and_counts_nothing(
    alice_client: TestClient,
    session: Session,
    alice_account: User,
    now,
    new_password: str,
) -> None:
    enrolled = turn_on(alice_client, now)
    recovery = enrolled.recovery_codes[0]

    answer = act(alice_client, "change", code=recovery, new_password=new_password)

    assert answer.status_code == 422
    assert recovery_codes_left(session) == codes.RECOVERY_CODE_COUNT
    assert attempts(session, alice_account) == NO_ATTEMPTS
    assert act(alice_client, "change", code=recovery).status_code == 200


def test_an_export_refused_by_its_limit_spends_no_recovery_code(
    alice_client: TestClient, session: Session, alice_account: User, now
) -> None:
    enrolled = turn_on(alice_client, now)
    for _ in range(settings.data_exports_per_account):
        exported = act(alice_client, "export", code=app_code(enrolled.secret, now))
        assert exported.status_code == 200
        now.advance(seconds=codes.STEP_SECONDS)

    refused = act(alice_client, "export", code=enrolled.recovery_codes[0])

    assert refused.status_code == 429
    assert recovery_codes_left(session) == codes.RECOVERY_CODE_COUNT
    assert attempts(session, alice_account) == NO_ATTEMPTS
