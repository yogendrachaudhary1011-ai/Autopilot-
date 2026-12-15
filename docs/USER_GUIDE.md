# User guide

## Create and run an automation

1. Sign in, then open **Automations** and create an automation.
2. Enter its target URL and approved host list. Destinations outside that host list and private network addresses are blocked.
3. Choose a mode, set an execution deadline and action limit, and save.
4. Select **Run now**. Follow the persisted status in **Execution history** or **Browser sessions**.
5. Pause, resume, or stop an active run from the session/history actions. When permitted, download its screenshot evidence from the execution record.

## Build a workflow

Open **Workflow studio** to edit supported navigation, click, fill, wait, assertion, screenshot, and text extraction steps. Save a version, then select it on a workflow-mode automation. Fill values are encrypted in storage and hidden in API responses; runs containing fill steps do not capture screenshots.

The editor supports a limited node set. Recording, loops, conditional branches, import/export, and complete workflow version management are not available yet.

## Schedule a run

Open **Schedules**, choose an enabled automation, enter a five-field cron expression and an IANA timezone, then save. For example, `0 9 * * 1-5` means 09:00 on weekdays in the selected timezone. Use the controls to pause, enable, or delete a schedule. Missed occurrences are skipped; the scheduler does not create catch-up bursts.

Only automate websites and environments where you have authorization. CAPTCHA bypass, anti-bot evasion, public proxy rotation, and artificial ad engagement are not supported.
