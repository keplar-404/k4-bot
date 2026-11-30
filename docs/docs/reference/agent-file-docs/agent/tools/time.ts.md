# apps/ai-agent/agent/tools/time.ts

Exact time zone and date math instead of model guesses.

## Input

`action`: `now` | `convert` | `between` | `add`; `time`, `zone`, `to`, `until` (IANA zones; times as `YYYY-MM-DD` or `YYYY-MM-DDTHH:mm`); `days`, `hours`, `minutes` for `add`.

## Behavior

- Default zone is the user's `tz` session attribute, else UTC.
- `now` / `convert`: returns `{time, from}` in the target zone. `between`: calendar days, hours, from and until. `add`: days move the wall clock (DST-safe); hours and minutes are elapsed time.
- An unparseable time returns `{error}`. Not hidden in Plan mode (read-only).

## Connections

- `@repo/shared/time` (`parseTime`, `localTime`, `addDays`, `daysBetween`, `validTimezone`).

## Notes

- The user's local time is already in each message's context; use this for other zones and date math.
