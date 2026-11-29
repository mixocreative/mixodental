# Request to mixo-geocore: drop the `view.models` command

**From:** mixodental, 2026-11-29 (UX sweep night, row A9). **Kind:** a request, not a change - `vendor/` is geocore's copy and
mixodental never edits it.

## What

`editing/commands.ts` still lists `view.models` ("Hide models" / "Show models") and the UI state still carries
`modelsVisible`. mixodental removed the control in f716eb4 (PD.11 S1) and, on 2026-11-29 (ee96bfed), the last of the
wiring behind it: no host offers the command any more, and the host answers it with a no-op only because the command
list still names it.

## Asked

1. Remove `view.models` from the command ids and its definition in `editing/commands.ts`.
2. Remove `modelsVisible` from the editing UI state type.

## Why it matters

A command no host can reach is a dead control in the shared vocabulary: the next host to read the list will wire a
button for it, and the next audit will flag the no-op handler. No mixodental BEHAVIOUR depends on it; its TESTS and
fixtures still name it (below), and move in the same change.

## Every place that names it (checked 2026-11-29, Fable and Codex review)

- geocore: `editing/commands.ts` (the id list, the UI state type, the definition) and geocore's own command tests and
  UI fixture, if it has them.
- mixodental, to change in the same step as the vendor update:
  - `src/App.tsx` - the `case 'view.models'` no-op and `modelsVisible: true` in the UI state it builds;
  - `src/dental/editing/commands.test.ts` - two assertions resolve `view.models` (enabled; the Hide/Show label);
  - `src/dental/editing/uiFixture.ts` - `modelsVisible: true` in the fixture state (twice).

## After it lands

mixodental vendors the new geocore, removes the four sites above in one commit, and runs its full gate (both
renderers). Until then the no-op stays: the command list still names the id.
