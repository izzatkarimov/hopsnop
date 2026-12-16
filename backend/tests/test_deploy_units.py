"""The systemd units and the alert hook in deploy/, read as text: only the server runs them."""

import re
from pathlib import Path

import pytest

DEPLOY = Path(__file__).resolve().parents[2] / "deploy"
TIMED = ["hopsnop-backup.service", "hopsnop-offsite.service", "hopsnop-purge.service"]
LOCK_WAIT_SECONDS = {"hopsnop-backup.service": 3600, "hopsnop-offsite.service": 3600, "hopsnop-purge.service": 600}
TIME_LIMIT = {
    "hopsnop-alert@.service": "2min",
    "hopsnop-backup.service": "1h",
    "hopsnop-offsite.service": "3h",
    "hopsnop-purge.service": "30min",
}


def directives(unit: str) -> dict[str, list[str]]:
    found: dict[str, list[str]] = {}
    for key, value in re.findall(r"^(\w+)=(.*)$", (DEPLOY / "systemd" / unit).read_text(), re.MULTILINE):
        found.setdefault(key, []).append(value)
    return found


def test_every_timer_starts_one_of_the_timed_services() -> None:
    timers = sorted(path.stem for path in (DEPLOY / "systemd").glob("*.timer"))

    assert [f"{name}.service" for name in timers] == TIMED


@pytest.mark.parametrize("unit", TIMED)
def test_each_timed_service_alerts_when_it_fails(unit: str) -> None:
    assert directives(unit)["OnFailure"] == ["hopsnop-alert@%n.service"]


@pytest.mark.parametrize("unit", TIMED)
def test_each_timed_service_fails_when_it_cannot_get_the_lock_in_time(unit: str) -> None:
    (command,) = directives(unit)["ExecStart"]

    assert command.startswith(f"/usr/bin/flock -w {LOCK_WAIT_SECONDS[unit]} /run/lock/hopsnop.lock /")


def test_every_oneshot_unit_has_a_time_limit() -> None:
    units = sorted(path.name for path in (DEPLOY / "systemd").glob("*.service"))

    assert [unit for unit in units if directives(unit).get("Type") == ["oneshot"]] == sorted(TIME_LIMIT)


@pytest.mark.parametrize(("unit", "limit"), TIME_LIMIT.items())
def test_a_run_past_its_time_limit_is_stopped_and_fails(unit: str, limit: str) -> None:
    assert directives(unit)["TimeoutStartSec"] == [limit]


@pytest.mark.parametrize(
    ("unit", "container", "started_by"),
    [
        ("hopsnop-purge.service", "hopsnop-purge", "systemd/hopsnop-purge.service"),
        ("hopsnop-backup.service", "hopsnop-backup-images", "backup.sh"),
    ],
)
def test_a_killed_run_leaves_no_container_behind(unit: str, container: str, started_by: str) -> None:
    assert directives(unit)["ExecStopPost"] == [f"-/usr/bin/docker rm -f {container}"]
    assert re.search(rf"docker compose run [^\n]*--name {container} ", (DEPLOY / started_by).read_text())


def test_the_alert_unit_reads_only_its_own_optional_file_and_never_alerts_on_itself() -> None:
    alert = directives("hopsnop-alert@.service")

    assert alert["EnvironmentFile"] == ["-/etc/hopsnop/alert.env"]
    assert alert["ExecStart"] == ["/srv/hopsnop/deploy/alert.sh %i"]
    assert alert["DynamicUser"] == ["yes"]
    assert "User" not in alert
    assert "OnFailure" not in alert


def test_the_alert_sends_the_unit_and_the_host_and_nothing_else() -> None:
    script = (DEPLOY / "alert.sh").read_text()

    assert 'message="$unit failed on host $(uname -n)"' in script
    assert script.count("curl ") == 1
    assert '--data-binary "$message"' in script
    assert 'if [ -z "${HOPSNOP_ALERT_URL:-}" ]; then' in script


def test_the_offsite_unit_runs_as_deploy_with_optional_root_only_settings() -> None:
    offsite = directives("hopsnop-offsite.service")

    assert offsite["User"] == ["deploy"]
    assert offsite["EnvironmentFile"] == ["-/etc/hopsnop/offsite.env"]
    assert offsite["ImportCredential"] == ["hopsnop-offsite-*"]
    assert offsite["ExecStart"] == ["/usr/bin/flock -w 3600 /run/lock/hopsnop.lock /srv/hopsnop/deploy/offsite.sh"]


def test_the_backup_neither_waits_for_nor_starts_the_offsite_copy() -> None:
    for key, values in directives("hopsnop-backup.service").items():
        assert not any("offsite" in value for value in values), key
    for key in ("Requires", "BindsTo", "Requisite", "PartOf", "After"):
        assert not any("backup" in value for value in directives("hopsnop-offsite.service").get(key, [])), key


@pytest.mark.parametrize("example", ["offsite.env.example", "alert.env.example"])
def test_the_settings_templates_hold_no_value(example: str) -> None:
    assignments = re.findall(r"^#?\s*([A-Z0-9_]+)=(.*)$", (DEPLOY / example).read_text(), re.MULTILINE)

    assert assignments
    assert all(value == "" or value.startswith(("b2:", "s3:", "sftp:")) for _, value in assignments)
