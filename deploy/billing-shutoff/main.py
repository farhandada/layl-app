"""Disconnects billing from the project once the month's bill passes the budget.

Google Cloud has no hard spending cap, only budgets that notify. This is the
documented way to turn a notification into a stop: the budget publishes the
month's running cost to a Pub/Sub topic several times a day, and this function
unlinks the billing account from the project when that cost is over the
budget's amount. With billing off, every paid resource stops — the VM
included — so the site goes down, which is the point.

The budget is set BELOW the real limit ($3 against the owner's $5) because
Google's cost figures lag by hours: the cut has to land with room to spare.
It is also set to count cost AFTER credits, or the free tier's own e2-micro
(about $6 a month before its discount) would trip it every month.

This is the backstop, not the cap. The only cost here that can grow quickly is
outgoing traffic, and that is bounded on the VM itself with no lag — see
deploy/egress-cap.sh.
"""

import base64
import json
import os

import functions_framework
from googleapiclient import discovery

PROJECT_ID = os.environ["TARGET_PROJECT"]
PROJECT_NAME = f"projects/{PROJECT_ID}"


# An HTTP function behind a Pub/Sub push subscription, not an Eventarc
# trigger: Eventarc refused to validate a trigger on this project ("caller
# does not have permission to use project") with every role in place, and a
# push subscription needs nothing but an invoker. The request is only ever
# Pub/Sub's — the service refuses unauthenticated calls.
@functions_framework.http
def stop_billing(request):
    envelope = request.get_json(silent=True) or {}
    data = envelope.get("message", {}).get("data")
    if not data:
        # Answer 200 so Pub/Sub doesn't redeliver something that can never parse.
        print("no message data, ignored")
        return ("ignored", 200)

    payload = json.loads(base64.b64decode(data).decode("utf-8"))
    cost = float(payload.get("costAmount", 0))
    budget = float(payload.get("budgetAmount", 0))
    print(f"month so far {cost:.2f}, budget {budget:.2f}")

    # A budget of 0 would be a malformed message, not a reason to cut.
    if budget <= 0 or cost <= budget:
        print("under budget, nothing to do")
        return ("under budget", 200)

    # Anything thrown below answers 500, and Pub/Sub tries again: a cut that
    # failed must not be quietly dropped.
    billing = discovery.build("cloudbilling", "v1", cache_discovery=False)
    projects = billing.projects()
    info = projects.getBillingInfo(name=PROJECT_NAME).execute()
    if not info.get("billingEnabled"):
        print("billing already off")
        return ("already off", 200)

    projects.updateBillingInfo(
        name=PROJECT_NAME, body={"billingAccountName": ""}
    ).execute()
    print(f"BILLING DISCONNECTED from {PROJECT_ID}: {cost:.2f} over {budget:.2f}")
    return ("disconnected", 200)
