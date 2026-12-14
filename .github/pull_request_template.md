## What and why

<!-- What does this change, and why? Link the issue if there is one ("Closes #123"). -->

## How it was tested

<!-- Commands you ran, pages you checked, screenshots for visible changes (mask IP addresses). -->

## Checklist

- [ ] `npm run check` passes (and `npm run test:e2e` for UI changes, `cargo test` for `pipeline/` changes)
- [ ] Ran `npm run check:assets -- --fix` after changing `public/`
- [ ] New strings are in `en.json`, `zh.json` and `es.json`
- [ ] Any new fan-out has a subrequest budget and a unit test that counts its calls
- [ ] No sample or placeholder data; anything without a real source is hidden or says there is no data
- [ ] Claims say where they were observed from; no visitor addresses are logged or stored
- [ ] Shipped migrations are untouched (new ones are added with the next number)
- [ ] Navigation colours are unchanged
- [ ] Every commit is signed off (`git commit -s`, see CONTRIBUTING.md)
