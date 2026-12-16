import gzip
import unicodedata
from functools import cache
from pathlib import Path

# NIST's minimum for a password used with a second factor.
PASSWORD_MIN_LENGTH_FLOOR = 8

# Django's list, byte for byte, which a test checks by its hash.
COMMON_PASSWORDS_FILE = (
    Path(__file__).parent / "common_passwords" / "common-passwords.txt.gz"
)

_SITE_NAME = "hopsnop"
_SHORTEST_DETAIL = 3

TOO_EASY_TO_GUESS = (
    "This password is too easy to guess: it is commonly used, has appeared in a "
    "data breach, or is made from your username, your email address or the name "
    "Hopsnop. Try a few unrelated words."
)


def _fold(text: str) -> str:
    return unicodedata.normalize("NFKC", text).casefold()


@cache
def _common_passwords() -> frozenset[str]:
    with gzip.open(COMMON_PASSWORDS_FILE, "rt", encoding="utf-8") as lines:
        entries = (_fold(line).strip() for line in lines)
        return frozenset(e for e in entries if len(e) >= PASSWORD_MIN_LENGTH_FLOOR)


def is_common(password: str) -> bool:
    return _fold(password).strip() in _common_passwords()


def leans_on_account(
    password: str, *, username: str, email: str, min_length: int
) -> bool:
    details = {username, email, email.rpartition("@")[0], _SITE_NAME}
    rest = _fold(password)
    for detail in sorted({_fold(d) for d in details}, key=len, reverse=True):
        if len(detail) >= _SHORTEST_DETAIL:
            rest = rest.replace(detail, "")
    return len(rest) < min_length
