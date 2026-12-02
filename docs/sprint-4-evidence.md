# Sprint 4 identity and community moderation

## Delivered behavior

Players can preview an attributed Liquipedia record, submit an identity claim to an independent organization reviewer, respond to a request for information and control the approved fields published on their profile. Reviewers can filter and search their organization's claims. Withdrawal removes the public identity link and requires confirmation in the interface.

Signed-in members can report public profiles, organizations, achievement claims and posts. Configured moderators can record a resolved or dismissed outcome once. Members can track their own reports without seeing private moderator notes.

Stories: SF-09 through SF-12, SF-30, SF-32, SF-33, US-01 through US-05. TF-05 supplies provider integration. TF-09 supplies the deployment package; hosted release acceptance is separate.

## Verification on 2 December 2026

- Final Node regression run: 90 tests passed, zero failures, cancellations or skips, using real local MongoDB 8.0.17.
- Production build passed.
- New identity database coverage includes request and resubmission, review authorization, concurrent decisions, filtered name search, selective visibility, fresh-login persistence, withdrawal and provider-unavailable rejection. The provider response is controlled; the database is real.
- Moderation database coverage includes public targets, duplicate protection, moderator authorization, one recorded outcome and private personal report history.
- Separate controlled Chrome walkthroughs passed reporting and identity flows, including Arabic mobile moderation, withdrawal cancellation and confirmation, and claim search and empty results. Their API responses are fixture-backed.
- The full existing browser regression attempt did not finish successfully. It encountered a missing demo image in the local text-only source copy, a post journey timeout and additional failing cases. It was interrupted; a passing complete desktop/mobile end-to-end suite is not claimed.

## Release limits

Actual Liquipedia responses with a permitted API key, production container execution, hosted MongoDB and an HTTPS release walkthrough have not been verified. The Dockerfile is a release package, not evidence of deployment. This change has not received teammate approval or been merged.

## Board

https://trello.com/b/Fx89828x/rosterlink-swe444

Eleven Sprint 4 functional/additional stories passed local acceptance. SF-30, supporting TF-05 and TF-09 retain separate provider/release acceptance work.
