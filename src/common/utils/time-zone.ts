const formatterCache = new Map<string, Intl.DateTimeFormat>();

function getFormatter(timeZone: string): Intl.DateTimeFormat {
  let formatter = formatterCache.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    formatterCache.set(timeZone, formatter);
  }
  return formatter;
}

export function isValidTimeZone(timeZone: string): boolean {
  try {
    getFormatter(timeZone);
    return true;
  } catch {
    return false;
  }
}

interface WallClockParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

function extractWallClockParts(date: Date, timeZone: string): WallClockParts {
  const parts = getFormatter(timeZone).formatToParts(date);
  const read = (type: Intl.DateTimeFormatPartTypes): number => {
    const raw = parts.find((part) => part.type === type)?.value;
    return raw ? Number(raw) : 0;
  };
  const hour = read('hour');
  return {
    year: read('year'),
    month: read('month'),
    day: read('day'),
    // Some ICU builds emit 24 for midnight even with hourCycle: h23.
    hour: hour === 24 ? 0 : hour,
    minute: read('minute'),
    second: read('second'),
  };
}

/**
 * Formats an instant as `YYYY-MM-DD` in the given IANA time zone.
 */
export function formatDateInTimeZone(date: Date, timeZone: string): string {
  const parts = extractWallClockParts(date, timeZone);
  return `${String(parts.year).padStart(4, '0')}-${String(parts.month).padStart(2, '0')}-${String(parts.day).padStart(2, '0')}`;
}

/**
 * Resolves a local wall-clock date/time in `timeZone` to the corresponding UTC `Date`.
 */
export function zonedDateTimeToUtc(
  parts: WallClockParts & { millisecond?: number },
  timeZone: string,
): Date {
  const ms = parts.millisecond ?? 0;
  const targetUtcMs = Date.UTC(
    parts.year,
    parts.month - 1,
    parts.day,
    parts.hour,
    parts.minute,
    parts.second,
    ms,
  );
  if (timeZone === 'UTC' || timeZone === 'Etc/UTC') {
    return new Date(targetUtcMs);
  }

  let candidate = targetUtcMs;
  // Two iterations settle cleanly across DST transitions.
  for (let i = 0; i < 2; i += 1) {
    const observed = extractWallClockParts(new Date(candidate), timeZone);
    const observedAsUtcMs = Date.UTC(
      observed.year,
      observed.month - 1,
      observed.day,
      observed.hour,
      observed.minute,
      observed.second,
      ms,
    );
    const diff = targetUtcMs - observedAsUtcMs;
    if (diff === 0) break;
    candidate += diff;
  }
  return new Date(candidate);
}

/**
 * Returns the UTC instant for midnight at the start of the next calendar day in `timeZone`.
 */
export function startOfNextDayInTimeZone(
  year: number,
  month: number,
  day: number,
  timeZone: string,
): Date {
  const next = new Date(Date.UTC(year, month - 1, day + 1));
  return zonedDateTimeToUtc(
    {
      year: next.getUTCFullYear(),
      month: next.getUTCMonth() + 1,
      day: next.getUTCDate(),
      hour: 0,
      minute: 0,
      second: 0,
    },
    timeZone,
  );
}
