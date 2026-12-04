"""The privacy notice's periods (frontend/content/privacy/facts.json) against what runs."""

import json
import re
from datetime import timedelta
from pathlib import Path

import pytest

from app.core.config import Settings
from app.services import email_caps, stories, two_factor

REPOSITORY = Path(__file__).resolve().parents[2]
FACTS = json.loads((REPOSITORY / "frontend/content/privacy/facts.json").read_text())
DEPLOY = REPOSITORY / "deploy"


def compose_service(name: str) -> str:
    compose = (DEPLOY / "compose.yml").read_text()
    match = re.search(rf"^  {name}:\n(.*?)(?=^  \S|\Z)", compose, re.MULTILINE | re.DOTALL)
    assert match, f"no service {name} in compose.yml"
    return match.group(1)


def timer_schedule(name: str) -> str:
    timer = (DEPLOY / "systemd" / f"{name}.timer").read_text()
    [schedule] = re.findall(r"^OnCalendar=(.+)$", timer, re.MULTILINE)
    return schedule


@pytest.mark.parametrize("name", sorted(FACTS["settings"]))
def test_each_period_is_the_settings_default(name: str) -> None:
    assert name in Settings.model_fields, f"{name} is no setting"
    assert FACTS["settings"][name] == Settings.model_fields[name].default


def test_the_periods_fixed_in_code_are_the_codes() -> None:
    assert FACTS["code"] == {
        "story_lifetime_hours": stories.STORY_LIFETIME_HOURS,
        "queued_email_hours": email_caps.WINDOW_HOURS,
        "pending_two_factor_hours": two_factor.PENDING_LIFETIME / timedelta(hours=1),
    }


def test_the_deployment_removes_hourly_and_unverified_accounts_too() -> None:
    purge = compose_service("purge")

    assert re.search(r'^\s+PURGE_UNVERIFIED_ACCOUNTS: "true"$', purge, re.MULTILINE)
    assert '"--execute"' in purge
    assert timer_schedule("hopsnop-purge") == "*-*-* *:15:00 UTC"
    assert FACTS["deployment"]["purge_unverified_accounts"] is True
    assert FACTS["deployment"]["purge_every_hour"] is True


def test_the_backup_period_and_schedule_are_the_scripts() -> None:
    script = (DEPLOY / "backup.sh").read_text()
    [keep_days] = re.findall(r"keep_days=\$\{BACKUP_KEEP_DAYS:-(\d+)\}", script)

    assert FACTS["deployment"]["backup_keep_days"] == int(keep_days)
    assert re.fullmatch(r"\*-\*-\* \d\d:\d\d:\d\d UTC", timer_schedule("hopsnop-backup"))
    assert FACTS["deployment"]["backup_daily"] is True


def test_the_offsite_copy_goes_by_the_backups_period_and_rule() -> None:
    backup = (DEPLOY / "backup.sh").read_text()
    offsite = (DEPLOY / "offsite.sh").read_text()
    same = [
        f"keep_days=${{BACKUP_KEEP_DAYS:-{FACTS['deployment']['backup_keep_days']}}}",
        "last_expired=$(utc $((now - (keep_days - 1) * 86400)) %F)",
        "utc() { date -u -r",
    ]

    for line in same:
        assert line in backup
        assert line in offsite
    assert "restic prune --max-unused 0" in offsite
    # --keep-within counts from the newest snapshot, not from now.
    assert "--keep-" not in offsite
    assert offsite.index("restic forget") < offsite.index("restic prune") < offsite.index("restic backup")
    assert not re.search(r"^#?\s*BACKUP_KEEP_DAYS=", (DEPLOY / "offsite.env.example").read_text(), re.MULTILINE)


def test_the_offsite_copy_runs_daily_after_the_backup() -> None:
    backup, offsite = timer_schedule("hopsnop-backup"), timer_schedule("hopsnop-offsite")

    assert re.fullmatch(r"\*-\*-\* \d\d:\d\d:\d\d UTC", offsite)
    assert offsite > backup
    assert FACTS["deployment"]["offsite_daily"] is True


def test_offsite_copies_is_the_flag_the_notice_switches_on() -> None:
    notice = (REPOSITORY / "frontend/content/privacy/notice.ts").read_text()

    assert isinstance(FACTS["deployment"]["offsite_copies"], bool)
    assert notice.count("d.offsite_copies") == 2


def test_the_log_rotation_is_the_composes() -> None:
    compose = (DEPLOY / "compose.yml").read_text()

    assert f'max-size: "{FACTS["deployment"]["log_file_megabytes"]}m"' in compose
    assert f'max-file: "{FACTS["deployment"]["log_files_kept"]}"' in compose


def test_every_fact_is_checked_here() -> None:
    assert set(FACTS) == {"settings", "code", "deployment"}
    assert set(FACTS["deployment"]) == {
        "purge_unverified_accounts",
        "purge_every_hour",
        "backup_keep_days",
        "backup_daily",
        "offsite_copies",
        "offsite_daily",
        "log_file_megabytes",
        "log_files_kept",
    }
