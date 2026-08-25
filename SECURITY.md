# Security Policy

- Found a vulnerability (especially SQL injection or guard bypass)? Open a [private security advisory](https://github.com/grindctrl/rls-guard/security/advisories/new) — please do not open a public issue.
- Threat model: this library runs YOUR SQL against YOUR test database with credentials YOU supply. It refuses remote hosts by default; bypassing that flag is a deliberate act.
- Known limitation (by design): JWT claims are injected without signature verification. This is a policy tester, not an auth tester.
