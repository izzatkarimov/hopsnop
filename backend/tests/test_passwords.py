import hashlib

import pytest

from app.core import passwords

ALICE = {"username": "alice_92", "email": "alice.smith@example.com", "min_length": 15}


def test_common_password_list_is_djangos_file_unchanged() -> None:
    shipped = passwords.COMMON_PASSWORDS_FILE.read_bytes()

    assert hashlib.sha256(shipped).hexdigest() == (
        "3c1baed62596de36860824eb3f436d5932d37ca8b06e59df78f5a44ec175afe4"
    )
    assert (passwords.COMMON_PASSWORDS_FILE.parent / "LICENSE").is_file()


@pytest.mark.parametrize(
    "password",
    [
        "manchesterunited",
        "ManchesterUnited",
        "ＭＡＮＣＨＥＳＴＥＲＵＮＩＴＥＤ",
        "  manchesterunited ",
        "1q2w3e4r5t6y7u8i",
        "baseball",
    ],
)
def test_listed_password_is_common_whatever_its_case_width_or_surrounding_spaces(
    password: str,
) -> None:
    assert passwords.is_common(password)


@pytest.mark.parametrize(
    "password", ["manchesterunited fans", "correct horse battery staple", "base ball"]
)
def test_only_the_whole_password_is_compared_with_the_list(password: str) -> None:
    assert not passwords.is_common(password)


@pytest.mark.parametrize(
    "password",
    [
        "alice_92alice_92",
        "ALICE_92 2026 2026",
        "Alice_92!!!!!!!!",
        "alice.smith@example.com",
        "alice.smithalice.smith",
        "hopsnophopsnop12",
        "alice_92 hopsnop!",
    ],
)
def test_account_details_and_the_site_name_do_not_count_towards_the_length(
    password: str,
) -> None:
    assert passwords.leans_on_account(password, **ALICE)


@pytest.mark.parametrize(
    "password",
    ["alice_92 likes long walks", "hopsnop is where i write", "a quiet morning walk"],
)
def test_password_long_enough_without_them_is_not_refused(password: str) -> None:
    assert not passwords.leans_on_account(password, **ALICE)


def test_local_part_under_three_characters_is_not_taken_out() -> None:
    assert not passwords.leans_on_account(
        "always alert all day",
        username="ally",
        email="al@example.com",
        min_length=15,
    )
