# Routines in Forma

Open **Home → Routines**. Connect a light or a compatible media player with
controls enabled. You can use a read-only sensor as a trigger. A profile with
monitor-only access can inspect a routine but cannot run or enable it.

## Try a weekday schedule

1. Choose **New automation** and enter a name like *Desk light*.
2. Choose **At a scheduled time**, set **Local time** to 07:30 and press
   **Weekdays**. Toggle individual days to customise the week. At least one
   day must stay selected.
3. Select a light and **Turn on**. Leave **Only if** set to **Always** or
   choose a device and its required state. Select **Save**.
4. Choose **Preview**. Check the next local time, the condition and the
   ordered actions. **Refresh preview** uses the latest readings already in
   Forma. Neither button sends commands, connects devices or enables a rule.
5. Choose **Enable** in one tab. **Pause** stops future runs. A command
   already sent cannot be recalled.

**Run now** is a real control. It bypasses the schedule or sensor trigger
and still checks **Only if**. Use **New scene** for actions that should
only run manually. Previewing an enabled rule does not pause it.

Schedules use the computer's local time zone. If you enable a schedule
during its target minute it waits for the next selected day. Missed minutes
are skipped. A clock change that skips 02:30 skips that run too. If 02:30
happens twice, only the first occurrence is eligible.

**Schedule conflicts** in Preview flags another time-based routine that
requests the opposite action on the same device at the same local minute.
It shows the shared days and whether both routines are enabled. For example,
*Weekdays at 07:30* and *Monday at 07:30* overlap on Monday. Change one
time, day or action if needed. This is an advisory check. It never chooses
a winner or changes either routine. It compares on/off and play/pause,
excludes mutually exclusive states of the same condition device and cannot
predict sensor events, manual commands or automations outside this profile.

## Ignore short spikes

For a light that should turn off only when a meter stays above 800 W, choose
**When a device changes**, pick the meter, use **Rises above**, enter
**800** and set **Keep matching for** to **1 minute**. Add the light's
**Turn off** action, save and preview it before enabling.

- The meter must cross from 800 or below to above 800. A reading of exactly
  800 resets the timer. Enabling the routine while it already reads 900
  does not start the timer. **Falls below** is also strict. **Becomes**
  compares the entire state without regard to case.
- **Immediately** keeps the original crossing behaviour. A duration needs
  continuous observation in a visible, awake tab. A missing or unknown
  reading, disconnect, changed source, hidden tab, backward clock jump or
  gap of more than five seconds between checks cancels a pending hold.
  A new crossing is required. Forma cannot observe changes between samples.
- Polled devices need a confirming reading at or after the deadline, so the
  action can occur later than the selected duration. Forma uses the existing
  polling rate. A reading expires ten seconds after the next expected poll.
  Bluetooth reads normally occur every 30 seconds. Notification-only
  Bluetooth sensors need a fresh notification at least every 60 seconds
  for longer holds. Equal readings count as fresh observations. Sensors
  that report only on change may never complete a long hold.
- **Only if** is evaluated when a run starts. If the condition fails, the
  run is skipped. A later change to the condition cannot replay that run.

## Limits and troubleshooting

Enabled state and pending timers belong to the current tab. Saving edits or
reloading disarms the routine. A saved profile keeps the routine definition.
Guest changes last for the session. Existing daily schedules and immediate
triggers still work. Older Forma versions do not understand repeat days or
durations. Leave these routines paused in older versions.

Automatic attempts are limited to once per minute per routine. A routine
cannot run twice at once. Actions are limited to turning lights on or off
and supported play, pause and mute controls. A failed or unavailable action
stops later actions. Earlier actions may already have taken effect. An
accepted command does not confirm that the physical device changed.

If a preview reports an unavailable device, reconnect the original source,
check its latest reading and check control permissions. A different controller
with the same entity ID does not replace the original one.

## Isolated checks

Run `node --test tools/test_routines.mjs` from the repository root for
deterministic clock, mock sensor and command tests. The existing browser
workflow runs `python tools/test_home.py` with a temporary profile and a
loopback controller in Chromium and WebKit. No household credentials or
real devices are required.
