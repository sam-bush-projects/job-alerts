---
status: draft # draft | approved | implemented | superseded
phase: MVP # Foundations | MVP | v1 | Mobile and polish | Later
packages: [] # e.g. [worker, db]
evidence-date: YYYY-MM-DD # the day the sources were read
---

# <Feature name>

## Problem

One or two sentences: who needs this and why. Link the relevant row in `job-notification-app-project-plan.md`.

## Scope

**In:**

- …

**Out (and where it goes instead):**

- …

## Behaviour

A short description of how the feature works, with any data or interfaces it adds or changes. Keep it to what the acceptance criteria need.

## Acceptance criteria

Test file: `<path/to/file.test.ts>` (override per criterion if needed)

- **AC-1:** Given …, when …, then ….
- **AC-2:** …

## Slices

Group the criteria into thin end-to-end slices, one PR each. Every criterion (not struck through) is in exactly one slice. Slice 1 is the walking skeleton. Estimates include tests. Budgets: see Slice rules in `docs/specs/README.md`.

| #   | ACs  | What ships                                      | Est. core lines |
| --- | ---- | ----------------------------------------------- | --------------- |
| 1   | AC-1 | Walking skeleton: the thinnest end-to-end path. | …               |
| 2   | AC-2 | …                                               | …               |

## Open questions

Each has a default answer that applies if nobody answers, and an options table. Basis labels and sources: [docs/evidence.md](../evidence.md). No questions: write `None open.`

- **<question>** Default: A.

  | Option                 | Basis | Evidence | Source |
  | ---------------------- | ----- | -------- | ------ |
  | **A. … (recommended)** | …     | …        | …      |
  | B. …                   | …     | …        | …      |

## Dependencies

Specs this one relies on or affects.
