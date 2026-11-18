---
title: Security incident review - leaked deploy token
source_url: https://docs.example.com/engineering/security-incident-2026-11
last_updated: "2026-11-03T12:00:00Z"
acl:
  read: [group:security]
---
# Security incident review: leaked deploy token

## Summary

A deploy token was exposed in a public build log for 42 minutes before it was revoked.

## Actions

Mask secrets in build logs and shorten deploy token lifetimes to one hour.
