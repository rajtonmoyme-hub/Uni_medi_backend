export const STANDARD_TIME_SLOTS = [
  '09:00 AM',
  '10:00 AM',
  '11:00 AM',
  '12:00 PM',
  '02:00 PM',
  '03:00 PM',
  '04:00 PM',
  '05:00 PM',
  '06:00 PM',
  '07:00 PM',
  '08:00 PM',
  '09:00 PM',
];

export const DEFAULT_CHAMBER_SLOTS = [
  '05:00 PM',
  '06:00 PM',
  '07:00 PM',
  '08:00 PM',
];

export const DEFAULT_ARRIVAL_INTERVALS = [
  '5:00 PM - 6:00 PM',
  '6:00 PM - 7:00 PM',
  '7:00 PM - 8:00 PM',
  '8:00 PM - 9:00 PM',
];

function to24Hour(hourStr: string, meridiem: string): number {
  let hr = parseInt(hourStr, 10);
  const mer = meridiem.toUpperCase();
  if (mer === 'PM' && hr < 12) hr += 12;
  if (mer === 'AM' && hr === 12) hr = 0;
  return hr;
}

function format12Hour(hour24: number, padded = true): string {
  const mer = hour24 >= 12 ? 'PM' : 'AM';
  let hr12 = hour24 % 12;
  if (hr12 === 0) hr12 = 12;
  const hrText = padded ? String(hr12).padStart(2, '0') : String(hr12);
  return `${hrText}:00 ${mer}`;
}

export function extractSessionWindow(scheduleText: string): string {
  const clean = String(scheduleText || '').trim();
  const match = clean.match(
    /(\d{1,2}(?::\d{2})?\s*(?:AM|PM)\s*-\s*\d{1,2}(?::\d{2})?\s*(?:AM|PM))/i
  );
  if (match && match[1]) {
    return match[1].replace(/\s*-\s*/, ' - ').replace(/\s+/g, ' ').trim();
  }
  return clean || '5:00 PM - 9:00 PM';
}

export function deriveSlotsFromScheduleText(scheduleText: string): string[] {
  const match = scheduleText.match(
    /(\d{1,2})(?::(\d{2}))?\s*(AM|PM)\s*-\s*(\d{1,2})(?::(\d{2}))?\s*(AM|PM)/i
  );
  if (!match) {
    return [...DEFAULT_CHAMBER_SLOTS];
  }
  const start24 = to24Hour(match[1], match[3]);
  const end24 = to24Hour(match[4], match[6]);
  if (end24 <= start24) {
    return [format12Hour(start24)];
  }
  const derived: string[] = [];
  for (let h = start24; h < end24; h += 1) {
    derived.push(format12Hour(h));
  }
  return derived.length > 0 ? derived : [...DEFAULT_CHAMBER_SLOTS];
}

export function deriveArrivalIntervalsFromScheduleText(
  scheduleText: string
): string[] {
  const match = scheduleText.match(
    /(\d{1,2})(?::(\d{2}))?\s*(AM|PM)\s*-\s*(\d{1,2})(?::(\d{2}))?\s*(AM|PM)/i
  );
  if (!match) {
    return [...DEFAULT_ARRIVAL_INTERVALS];
  }
  const start24 = to24Hour(match[1], match[3]);
  const end24 = to24Hour(match[4], match[6]);
  if (end24 <= start24) {
    return [
      `${format12Hour(start24, false)} - ${format12Hour((start24 + 1) % 24, false)}`,
    ];
  }
  const intervals: string[] = [];
  for (let h = start24; h < end24; h += 1) {
    intervals.push(
      `${format12Hour(h, false)} - ${format12Hour(h + 1, false)}`
    );
  }
  return intervals.length > 0 ? intervals : [...DEFAULT_ARRIVAL_INTERVALS];
}

export function parseScheduleAndSlots(rawSchedule?: string | null): {
  scheduleLabel: string;
  sessionWindow: string;
  availableSlots: string[];
  arrivalIntervals: string[];
} {
  const raw = String(
    rawSchedule || 'Sun, Tue, Thu: 5:00 PM - 9:00 PM'
  ).trim();
  const parts = raw.split(/\s*\|\s*Slots:\s*/i);
  const scheduleLabel =
    parts[0]?.trim() || 'Sun, Tue, Thu: 5:00 PM - 9:00 PM';
  const sessionWindow = extractSessionWindow(scheduleLabel);
  const arrivalIntervals =
    deriveArrivalIntervalsFromScheduleText(scheduleLabel);

  if (parts.length > 1 && parts[1].trim()) {
    const explicitSlots = Array.from(
      new Set(
        parts[1]
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
      )
    );
    if (explicitSlots.length > 0) {
      return {
        scheduleLabel,
        sessionWindow,
        availableSlots: explicitSlots,
        arrivalIntervals,
      };
    }
  }

  return {
    scheduleLabel,
    sessionWindow,
    availableSlots: deriveSlotsFromScheduleText(scheduleLabel),
    arrivalIntervals,
  };
}

export function formatScheduleWithSlots(
  scheduleInput?: string | null,
  availableSlots?: string[] | null
): string {
  const { scheduleLabel, availableSlots: existingSlots } =
    parseScheduleAndSlots(scheduleInput);
  const cleanedSlots = Array.isArray(availableSlots)
    ? Array.from(
        new Set(
          availableSlots
            .map((s) => String(s).trim())
            .filter(Boolean)
        )
      )
    : existingSlots;

  if (cleanedSlots.length > 0) {
    return `${scheduleLabel} | Slots: ${cleanedSlots.join(', ')}`;
  }
  return scheduleLabel;
}

export function getIndependentChamberConfig(profileVisibility?: any): {
  independentSchedule: string;
  independentSessionWindow: string;
  independentSlots: string[];
  independentArrivalIntervals: string[];
} {
  const vis =
    profileVisibility && typeof profileVisibility === 'object'
      ? profileVisibility
      : {};
  const rawSchedule =
    typeof vis.independentSchedule === 'string' &&
    vis.independentSchedule.trim()
      ? vis.independentSchedule.trim()
      : 'Sat, Mon, Wed: 5:00 PM - 9:00 PM';

  const parsed = parseScheduleAndSlots(rawSchedule);

  if (Array.isArray(vis.independentSlots) && vis.independentSlots.length > 0) {
    const clean: string[] = Array.from(
      new Set<string>(
        vis.independentSlots
          .map((s: any) => String(s).trim())
          .filter(Boolean)
      )
    );
    if (clean.length > 0) {
      return {
        independentSchedule: parsed.scheduleLabel,
        independentSessionWindow: parsed.sessionWindow,
        independentSlots: clean,
        independentArrivalIntervals: parsed.arrivalIntervals,
      };
    }
  }

  return {
    independentSchedule: parsed.scheduleLabel,
    independentSessionWindow: parsed.sessionWindow,
    independentSlots: parsed.availableSlots,
    independentArrivalIntervals: parsed.arrivalIntervals,
  };
}
