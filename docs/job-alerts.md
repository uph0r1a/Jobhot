# Job alerts (FEAT-15)

A job seeker saves a search on `/jobs` and turns its e-mail on. `job-alerts send` mails each person the matching jobs that appeared since, once, with one unsubscribe link per search. Jobs that already matched when the alert was turned on are not sent.

## Turn it on

1. Deploy (patch `012_saved_searches.sql` runs with the others). `Email__Smtp__Host` and `Email__Smtp__SiteUrl` must be set.
2. On the server, install the timer:

   ```bash
   sudo cp /opt/jobhot/deploy/systemd/jobhot-job-alerts.{service,timer} /etc/systemd/system/
   sudo systemctl daemon-reload && sudo systemctl enable --now jobhot-job-alerts.timer
   ```

3. Try it once: `sudo systemctl start jobhot-job-alerts && journalctl -u jobhot-job-alerts -n 20`. It prints how many mails were sent and failed.

## Limits

- Registration does not confirm that an address belongs to the person who typed it, so an alert can reach someone who never signed up. The unsubscribe link needs no sign-in.
- At most 20 jobs per search per mail; the rest follow in the next run.
- If the process stops between sending a mail and recording it, that mail is sent again.
