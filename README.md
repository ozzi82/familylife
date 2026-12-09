# familylife — NourishFamily AI (working name)

A mobile-first household nutrition manager. It plans one shared meal for the family, sets individual adult portions, and produces grocery lists and task ownership, with optional adaptive wellness support. It is **not** a calorie tracker and **not** a medical or allergy-management product.

> **Status:** Milestone 0 (documentation and design). No application code yet. Not released. No clinical, legal, security or insurance review has been completed.

## Where things are

| Area                                 | Document                                                               |
| ------------------------------------ | ---------------------------------------------------------------------- |
| Project instructions for Claude Code | [CLAUDE.md](CLAUDE.md)                                                 |
| Review of the original spec          | [docs/product/SPEC_REVIEW.md](docs/product/SPEC_REVIEW.md)             |
| Product requirements                 | [docs/product/PRD.md](docs/product/PRD.md)                             |
| Architecture                         | [docs/architecture/ARCHITECTURE.md](docs/architecture/ARCHITECTURE.md) |
| Data provenance model                | [docs/science/DATA_PROVENANCE.md](docs/science/DATA_PROVENANCE.md)     |
| Scientific rule registry             | [docs/science/RULES.md](docs/science/RULES.md)                         |
| Threat model                         | [docs/security/THREAT_MODEL.md](docs/security/THREAT_MODEL.md)         |
| Privacy data map                     | [docs/privacy/DATA_MAP.md](docs/privacy/DATA_MAP.md)                   |
| Safety hazard register               | [docs/safety/HAZARD_REGISTER.md](docs/safety/HAZARD_REGISTER.md)       |
| Safety engine design                 | [docs/safety/SAFETY_ENGINE.md](docs/safety/SAFETY_ENGINE.md)           |
| Safety test matrix                   | [docs/safety/TEST_MATRIX.md](docs/safety/TEST_MATRIX.md)               |
| Incident response                    | [docs/safety/INCIDENT_RESPONSE.md](docs/safety/INCIDENT_RESPONSE.md)   |
| Release gates                        | [docs/safety/RELEASE_GATES.md](docs/safety/RELEASE_GATES.md)           |
| Architecture decision records        | [docs/decisions/](docs/decisions/)                                     |
| Open assumptions                     | [docs/ASSUMPTIONS.md](docs/ASSUMPTIONS.md)                             |
| Implementation backlog               | [docs/BACKLOG.md](docs/BACKLOG.md)                                     |

## Ground rules

- AI proposes; deterministic engines calculate; safety rules validate; authorized people approve.
- Never fabricate nutrient values, clinical evidence, integrations or completed actions.
- Only synthetic demo data in this repository.
- No deployment, paid service or public release without explicit authorization and all release gates passed.
