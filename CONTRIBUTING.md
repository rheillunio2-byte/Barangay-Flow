![Barangay-Flow animated emerald wave header](https://capsule-render.vercel.app/api?type=waving&color=0:071A16,35:064E3B,70:0D9488,100:34D399&height=250&section=header&text=Contribute%20to%20Barangay-Flow&fontSize=48&fontColor=FFFFFF&fontAlignY=38&desc=Build%20a%20better%20community%2C%20together&descAlignY=62&descSize=17&animation=twinkling)

# Contributing to Barangay-Flow

Thank you for helping. Barangay-Flow is meant to stay small, readable and safe to run for a real barangay, so contributions are judged on those three things.

## Ground rules

- **Plain and readable.** HTML, CSS and JavaScript (native modules). No framework, no build step, and no new dependency unless there is a compelling reason. Prefer clear names and short functions a student could explain.
- **Never insert user text as HTML.** Use the helpers in `js/dom.js` (`el`, text nodes). `innerHTML`, `eval` and inline scripts are forbidden; an automated check enforces it.
- **The database decides.** A permission is real only if Row Level Security or a guard trigger enforces it. Hiding a button is never enough.
- **Collect little.** Do not add personal-data fields without a clear service need.
- **Be honest.** Do not describe something as done, tested or compliant unless it is. Label anything unverified.

## Getting started

```bash
git clone https://github.com/rheillunio2-byte/Barangay-Flow.git
cd Barangay-Flow/BarangayFlow     # the website folder inside the repository
python3 -m http.server 8080        # Windows: python -m http.server 8080
# open http://localhost:8080/login.html and click "Try the demo", no database needed
```

Full Supabase setup is in [docs/SETUP.md](docs/SETUP.md). Architecture and the screen-by-screen design are in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Before you open a pull request

Run these from the repository root (the folder that contains `tests/`), not from the `BarangayFlow` website folder. If you fork the project, clone your fork in the step above.

```bash
node --test tests/validators.test.mjs tests/logic.test.mjs
node tests/static-checks.mjs
cd tests && npm install && npx playwright install chromium && npm test
```

All must pass. If you add behaviour, add a test. If you change what a screen shows to a role, add a test for the *other* roles too (what they must **not** see matters as much as what they do).

## Database changes

- **Never edit a migration that has been applied.** Add a new numbered file in `supabase/migrations/`.
- Every new table needs Row Level Security, at least one policy for `authenticated`, and no grant to `anon`.
- Every `security definer` function must `set search_path`, and a function callable from the browser must be added to the expected list in `tests/static-checks.mjs` deliberately.
- Add probes to `supabase/tests/rls_probes.sql` for new access rules.
- Migrations must not delete or drop data.
- Because the SQL cannot be run in the automated tests, say clearly in your pull request how you verified it.
- If a screen starts calling a new table, column or function, mirror the rule in `BarangayFlow/demo/demo-supabase.js` (used by demo mode and the tests) and its fictional data in `demo/demo-seed.js`.

## Style

- Two-space indentation, double quotes, semicolons. Comments explain *why*, in plain language.
- Keep one screen per file under `js/resident/` or `js/staff/`; Supabase calls live in `js/data.js` and `js/staffData.js` only.
- Reuse existing CSS classes before adding new ones; keep text at readable sizes and make tables work on phones.
- Money is handled in whole centavos (`js/finance.js`), never floating-point pesos.

## Reporting problems

Bugs and ideas: open an issue with steps to reproduce and **no real personal data**. Suspected security problems: report privately to the project owner (see [docs/SECURITY.md](docs/SECURITY.md)).

## License

By contributing you agree that your contributions are licensed under the project's MIT license.
