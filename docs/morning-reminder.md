# The morning reminder's timer

`morningTimer` (functions/src/morning.ts) sends the morning reminders. A Cloud Scheduler job calls
it every day at 07:00 Africa/Lusaka, one job in each project:

- name `morning-reminder`, location `europe-west1` (Cloud Scheduler is not offered in africa-south1);
- it signs in as the project's default compute service account, the only caller allowed.

To pause it: Google Cloud console, Cloud Scheduler, choose the project, `morning-reminder`, Pause.
An Admin can still send the day's reminder by hand from the Admin screen.

To make it again (`$P` the project, `$N` its number, `$URL` the function's address):

```bash
gcloud scheduler jobs create http morning-reminder --project $P --location europe-west1 \
  --schedule "0 7 * * *" --time-zone Africa/Lusaka --http-method POST --uri "$URL" \
  --oidc-service-account-email "$N-compute@developer.gserviceaccount.com" --oidc-token-audience "$URL" \
  --attempt-deadline 180s --max-retry-attempts 2
```
