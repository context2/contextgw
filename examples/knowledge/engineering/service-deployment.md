---
title: Deploying a service
source_url: https://docs.example.com/engineering/service-deployment
last_updated: "2026-10-02T09:14:00Z"
---
# Deploying a service

Every service ships through the release pipeline; manual production deploys are not allowed.

## Prerequisites

Confirm the change is approved, the build is green, and database migrations are backward compatible.

## Deploy

1. Merge to main to trigger the pipeline.
2. Watch the canary for ten minutes and compare error rates with the baseline.
3. Promote the release once the canary is healthy.

## Rollback

If error rates rise, roll back to the previous release from the pipeline and open an incident.
