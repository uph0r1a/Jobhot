# Scheduled maintenance (FEAT-13)

`dotnet JobHot.Api.dll maintenance run` does four things and exits. Each is safe to repeat.

| Step | Rule |
|---|---|
| Close expired postings | Active postings whose deadline is before today (Vietnam time) become closed. A posting stays open through its deadline day. |
| Password-reset rows | Deleted when more than 24 hours old and used or expired (the hourly request limit counts younger ones). |
| Sign-in sessions | Deleted when expired or signed out. |
| E-mail change codes | Deleted when expired. |

A closed posting leaves the public pages; the employer can extend the deadline and reopen it. Exit codes: 0 done, 2 wrong usage, 3 database failure.

## Install the daily timer

```bash
sudo cp deploy/systemd/jobhot-maintenance.{service,timer} /etc/systemd/system/
sudo systemctl daemon-reload && sudo systemctl enable --now jobhot-maintenance.timer
sudo systemctl start jobhot-maintenance.service && journalctl -u jobhot-maintenance -n 5
```
