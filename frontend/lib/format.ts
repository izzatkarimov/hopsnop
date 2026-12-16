const shortDate = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
});

const shortDateWithYear = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
});

const fullDate = new Intl.DateTimeFormat("en-US", {
  dateStyle: "medium",
  timeStyle: "short",
});

const monthAndYear = new Intl.DateTimeFormat("en-US", {
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});

const timeOfDay = new Intl.DateTimeFormat("en-US", {
  hour: "numeric",
  minute: "2-digit",
});

const compactNumber = new Intl.NumberFormat("en-US", {
  notation: "compact",
  maximumFractionDigits: 1,
});

export function formatRelativeTime(iso: string, now = Date.now()): string {
  const date = new Date(iso);
  const seconds = Math.max(0, Math.floor((now - date.getTime()) / 1000));

  if (seconds < 5) return "now";
  if (seconds < 60) return `${seconds}s`;

  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m`;

  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h`;

  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d`;

  const sameYear = date.getFullYear() === new Date(now).getFullYear();
  return (sameYear ? shortDate : shortDateWithYear).format(date);
}

export function formatDate(iso: string): string {
  return shortDateWithYear.format(new Date(iso));
}

const SESSION_LAG_MINUTES = 5;

function ago(count: number, unit: string): string {
  return `${count} ${count === 1 ? unit : `${unit}s`} ago`;
}

/** The backend's time can lag 5 minutes, so never say "now". */
export function formatLastActive(iso: string, now = Date.now()): string {
  const minutes = Math.floor((now - new Date(iso).getTime()) / 60_000);
  if (minutes < SESSION_LAG_MINUTES) return `in the last ${SESSION_LAG_MINUTES} minutes`;
  if (minutes < 60) return `about ${ago(minutes, "minute")}`;

  const hours = Math.floor(minutes / 60);
  if (hours < 24) return ago(hours, "hour");

  const days = Math.floor(hours / 24);
  return days < 7 ? ago(days, "day") : `on ${formatDate(iso)}`;
}

export function formatFullDate(iso: string): string {
  return fullDate.format(new Date(iso));
}

export function formatMonth(iso: string): string {
  return monthAndYear.format(new Date(iso));
}

export function formatCount(count: number): string {
  return compactNumber.format(count);
}

export function formatTimestamp(iso: string): string {
  const date = new Date(iso);
  return `${timeOfDay.format(date)} · ${shortDateWithYear.format(date)}`;
}

export function firstName(user: { displayName: string; username: string }): string {
  return user.displayName.trim().split(/\s+/)[0] || user.username;
}

export function greeting(name: string, date: Date): string {
  const hour = date.getHours();
  const part = hour >= 5 && hour < 12 ? "morning" : hour >= 12 && hour < 18 ? "afternoon" : "evening";
  return `Good ${part}, ${name}`;
}
