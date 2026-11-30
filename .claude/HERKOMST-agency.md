# Herkomst: agency-agents (selectie)

- Bron: github.com/msitarzewski/agency-agents, MIT-licentie (Copyright (c) 2025 AgentLand Contributors).
- Commit: 8ae6164602c95ca78828b148b9052460ee426885 (8-11-2026), opgehaald op 30-11-2026.
- Wat: zeven agents, gekopieerd naar `.claude/agents/agency-*.md`. Scripts en de installatie-app uit de bronrepo zijn niet overgenomen.

| Bestand | Bron |
|---|---|
| `agency-frontend-developer.md` | `engineering/engineering-frontend-developer.md` |
| `agency-ui-designer.md` | `design/design-ui-designer.md` |
| `agency-reality-checker.md` | `testing/testing-reality-checker.md` |
| `agency-ai-code-auditor.md` | `security/security-ai-generated-code-auditor.md` |
| `agency-reddit-community-builder.md` | `marketing/marketing-reddit-community-builder.md` |
| `agency-ad-creative-strategist.md` | `paid-media/paid-media-creative-strategist.md` |
| `agency-agents-orchestrator.md` | `specialized/agents-orchestrator.md` |

## Aanpassingen ten opzichte van de bron
- Frontmatter: `name` is een kleine slug met voorvoegsel `agency-`; `color`, `emoji`, `vibe` (en `author`) zijn weg; aan `description` is een herkomstzin toegevoegd.
- `tools` staat vast per agent: alleen de frontend-developer en de orchestrator mogen bewerken; de reality-checker en de code-auditor lezen en testen alleen; Reddit en advertenties schrijven concepten zonder Bash.
- Bovenaan elke agent het blok "Deze repo gaat voor": een kleine openbare Electron-demo, nooit een beveiligingsinstelling verzwakken, niets geheims in de repo, niet zelf publiceren. Daaronder een blok "Specifiek voor deze agent".
- De orchestrator verwijst naar agents die hier niet bestaan; het blok bovenaan wijst naar de juiste. Een subagent kan geen subagents starten, dus draai hem als hoofdsessie: `claude --agent agency-agents-orchestrator`.
- Verder is de tekst ongewijzigd (Engels).

## Bijwerken
De bronrepo opnieuw ophalen, `git diff` op de bronbestanden hierboven nalezen, de blokken bovenaan laten staan en deze herkomst aanpassen.
