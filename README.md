# recipes.

A minimal, read-only recipe site for signed-in users. It's a single static page that loads recipes live from a Supabase database.

**Live:** https://recipes.luciusschaerer.space

## How it works

- `index.html` is the app: HTML, CSS and plain JavaScript, with no build step.
- `auth.js` is the login. It creates the Supabase client (`window.sb`), covers the page until someone signs in, and then fires `authready`. When the session ends it fires `authlocked`, and the page clears all recipes.
- After `authready`, the browser fetches recipes straight from Supabase using [supabase-js](https://github.com/supabase/supabase-js) (loaded from jsDelivr) and the project's publishable key.
- New or edited recipes show up on the next page load. Nothing needs to be redeployed.
- Routing uses the URL hash: `#/r/<recipe-id>` opens a recipe, `#/r/<recipe-id>/shop` opens its "Add to notes" screen, and anything else shows the overview.
- **Add to notes** lets you tick the ingredients you're missing and sends them as a plain-text shopping list to the share sheet (e.g. Apple Notes). If sharing isn't available, the list is copied to the clipboard, or shown as selectable text if copying fails. The list is built in the browser from `recipe_ingredients`; nothing is stored.

## Database

Three tables in the `public` schema:

| Table                | Contents                                                       |
| -------------------- | -------------------------------------------------------------- |
| `recipes`            | title, description, notes, SVG icon, status, owner, source     |
| `recipe_ingredients` | amount, unit, name, note, section, position                    |
| `recipe_steps`       | instruction, position                                          |

### Access

Anonymous visitors can't read any of these tables: the database refuses the request. The login overlay is only the interface; the database is what protects the recipes.

There's no sign-up form. People ask for access by email, and accounts are added in the Supabase dashboard under Authentication > Users. An invited person sets their own password after opening the link in the email.

The key in `auth.js` is the **publishable** key. It's meant to be public.

## Run locally

```bash
python3 -m http.server 5173 --bind 127.0.0.1
```

Then open http://localhost:5173.

## Deploy

GitHub Pages serves the `main` branch from the repository root, on the custom domain set in `CNAME`. Every push to `main` goes live within about a minute.
